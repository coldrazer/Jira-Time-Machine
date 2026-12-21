import type { AsyncEvent } from '@forge/events';
import { insertIgnoringDuplicates } from '../db/sql';
import { ensureSchema } from '../db/schema';
import { getBoards, getFields, getSprints, JiraError, RateLimited, searchIssues, statusCategories } from '../jira';
import { completeIfDone, failJob, getJob, isCurrent, markDiscoveryDone, setFields } from '../job';
import { changelogsQueue, issuesQueue, IssuesEvent, MAX_DELAY_S, WORK_BUDGET_MS } from '../queues';
import { chunk, currentState, FieldMap, findFieldIds, searchFieldList, SPRINT_COLUMNS, sprintRow } from './normalize';

const ISSUE_COLUMNS = ['issue_key', 'project_key', 'issue_id', 'created_at', 'issue_type', 'summary', 'cur_json', 'log_done'];

async function loadSprints(
  projectKey: string, jobId: string, resume: IssuesEvent,
  checkpoint: (board: number, sprint: number) => void,
): Promise<void> {
  let board = resume.board ?? 0;
  let sprint = resume.sprint ?? 0;
  for (;;) {
    checkpoint(board, sprint);
    const boards = await getBoards(projectKey, board);
    for (const b of boards.values) {
      if (b.type === 'scrum') {
        for (;;) {
          checkpoint(board, sprint);
          try {
            const page = await getSprints(b.id, sprint);
            const rows = page.values.map(s => sprintRow(projectKey, b.id, s));
            await insertIgnoringDuplicates('tm_build_sprint', SPRINT_COLUMNS, rows, jobId);
            if (page.isLast !== false || !rows.length) break;
            sprint += rows.length;
          } catch (err) {
            if (err instanceof JiraError && err.status === 400) break;
            throw err;
          }
        }
      }
      board++;
      sprint = 0;
    }
    if (boards.isLast !== false || !boards.values.length) return;
  }
}

/** Pages every issue in the project, stores its current state, and fans changelog work out in 50-issue batches. */
export async function ingestIssues(event: AsyncEvent<IssuesEvent>): Promise<void> {
  const { projectKey, jobId } = event.body;
  const started = Date.now();
  let resume = event.body;
  try {
    await ensureSchema();
    if (!(await isCurrent(projectKey, jobId))) return;

    let fieldMap: FieldMap;
    if (event.body.step === 'start') {
      fieldMap = findFieldIds(await getFields());
      const categories = await statusCategories(projectKey);
      await setFields(projectKey, jobId, JSON.stringify({ ...fieldMap, statusCategories: categories }));
      resume = { projectKey, jobId, step: 'boards' };
    } else {
      const job = await getJob(projectKey);
      fieldMap = JSON.parse(job?.fields_json ?? '{"sprint":null,"points":[]}');
    }

    if (resume.step === 'boards') {
      await loadSprints(projectKey, jobId, resume, (board, sprint) => {
        resume = { projectKey, jobId, step: 'boards', board, sprint };
        if (Date.now() - started > WORK_BUDGET_MS) throw new RateLimited(1);
      });
    }
    const jql = `project = "${projectKey}" ORDER BY created ASC`;
    const fields = searchFieldList(fieldMap);
    let cursor = event.body.step === 'start' ? null : event.body.cursor ?? null;

    for (;;) {
      resume = { projectKey, jobId, step: 'search', cursor };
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
      await insertIgnoringDuplicates('tm_build_issue', ISSUE_COLUMNS, rows, jobId);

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
      await issuesQueue.push({ body: resume, delayInSeconds: Math.min(err.retryAfterSeconds, MAX_DELAY_S) });
      return;
    }
    await failJob(projectKey, jobId, `Issue discovery failed: ${(err as Error).message}`);
  }
}
