import type { AsyncEvent } from '@forge/events';
import { deleteProjectRows, insertIgnoringDuplicates } from '../db/sql';
import { ensureSchema } from '../db/schema';
import { getBoards, getFields, getSprints, JiraError, RateLimited, searchIssues } from '../jira';
import { completeIfDone, failJob, getJob, isCurrent, markDiscoveryDone, setFields } from '../job';
import { changelogsQueue, issuesQueue, IssuesEvent, MAX_DELAY_S, WORK_BUDGET_MS } from '../queues';
import { chunk, currentState, FieldMap, findFieldIds, searchFieldList, SPRINT_COLUMNS, sprintRow } from './normalize';

const ISSUE_COLUMNS = ['issue_key', 'project_key', 'issue_id', 'created_at', 'issue_type', 'summary', 'cur_json', 'log_done'];

async function resetProject(projectKey: string): Promise<void> {
  for (const table of ['tm_event', 'tm_issue', 'tm_sprint', 'tm_snapshot']) await deleteProjectRows(table, projectKey);
}

async function loadSprints(projectKey: string): Promise<void> {
  const rows: unknown[][] = [];
  for (let startAt = 0; ; startAt += 50) {
    const boards = await getBoards(projectKey, startAt);
    for (const board of boards.values) {
      if (board.type !== 'scrum') continue; // kanban boards have no sprints
      for (let s = 0; ; s += 50) {
        try {
          const page = await getSprints(board.id, s);
          for (const sprint of page.values) rows.push(sprintRow(projectKey, board.id, sprint));
          if (page.isLast !== false || page.values.length === 0) break;
        } catch (err) {
          if (err instanceof JiraError && err.status === 400) break;
          throw err;
        }
      }
    }
    if (boards.isLast !== false || boards.values.length === 0) break;
  }
  await insertIgnoringDuplicates('tm_sprint', SPRINT_COLUMNS, rows);
}

/** Pages every issue in the project, stores its current state, and fans changelog work out in 50-issue batches. */
export async function ingestIssues(event: AsyncEvent<IssuesEvent>): Promise<void> {
  const { projectKey, jobId } = event.body;
  const started = Date.now();
  try {
    await ensureSchema();
    if (!(await isCurrent(projectKey, jobId))) return;

    let fieldMap: FieldMap;
    if (event.body.step === 'start') {
      await resetProject(projectKey);
      fieldMap = findFieldIds(await getFields());
      await setFields(projectKey, jobId, JSON.stringify(fieldMap));
      await loadSprints(projectKey);
    } else {
      const job = await getJob(projectKey);
      fieldMap = JSON.parse(job?.fields_json ?? '{"sprint":null,"points":[]}');
    }

    const jql = `project = "${projectKey}" ORDER BY created ASC`;
    const fields = searchFieldList(fieldMap);
    let cursor = event.body.step === 'start' ? null : event.body.cursor ?? null;

    for (;;) {
      if (Date.now() - started > WORK_BUDGET_MS) {
        await issuesQueue.push({ body: { projectKey, jobId, step: 'search', cursor } });
        return;
      }
      const page = await searchIssues(jql, fields, cursor ?? undefined);
      const rows = page.issues.map((issue) => [
        issue.key,
        projectKey,
        String(issue.id),
        Date.parse(issue.fields.created),
        issue.fields.issuetype?.name ?? null,
        String(issue.fields.summary ?? '').slice(0, 512),
        JSON.stringify(currentState(issue.fields, fieldMap)),
        0,
      ]);
      await insertIgnoringDuplicates('tm_issue', ISSUE_COLUMNS, rows);

      const batches = chunk(page.issues, 50).map((b) => ({
        body: { projectKey, jobId, keys: b.map((i) => i.key), ids: b.map((i) => String(i.id)) },
      }));
      if (batches.length) await changelogsQueue.push(batches);

      cursor = page.nextPageToken ?? null;
      if (!cursor || page.isLast) break;
    }

    await markDiscoveryDone(projectKey, jobId);
    await completeIfDone(projectKey, jobId);
  } catch (err) {
    if (err instanceof RateLimited) {
      await issuesQueue.push({ body: event.body, delayInSeconds: Math.min(err.retryAfterSeconds, MAX_DELAY_S) });
      return;
    }
    await failJob(projectKey, jobId, `Issue discovery failed: ${(err as Error).message}`);
  }
}
