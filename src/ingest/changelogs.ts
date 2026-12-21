import type { AsyncEvent } from '@forge/events';
import { exec, insertIgnoringDuplicates } from '../db/sql';
import { ensureSchema } from '../db/schema';
import { bulkFetchChangelogs, getIssueChangelog, JiraError, RateLimited } from '../jira';
import { completeIfDone, failJob, getJob, isCurrent } from '../job';
import { ChangelogsEvent, changelogsQueue, MAX_DELAY_S, WORK_BUDGET_MS } from '../queues';
import { EVENT_COLUMNS, historiesToRows } from './normalize';

async function markDone(projectKey: string, jobId: string, keys: string[]): Promise<void> {
  if (!keys.length) return;
  await exec(`UPDATE tm_build_issue SET log_done = 1 WHERE project_key = ? AND build_id = ? AND issue_key IN (${keys.map(() => '?').join(', ')})`, projectKey, jobId, ...keys);
}

/**
 * Stores every changelog entry for a batch of up to 50 issues.
 * Inserts are idempotent, so a retry or a re-queued batch never duplicates events.
 */
export async function ingestChangelogs(event: AsyncEvent<ChangelogsEvent>): Promise<void> {
  const body = { ...event.body };
  const { projectKey, jobId, keys, ids } = body;
  const started = Date.now();
  const overBudget = () => Date.now() - started > WORK_BUDGET_MS;
  try {
    await ensureSchema();
    if (!(await isCurrent(projectKey, jobId))) return;

    const job = await getJob(projectKey);
    if (job?.job_id !== jobId || !job.fields_json) return;
    const fields = JSON.parse(job.fields_json);
    if ((body.mode ?? 'bulk') === 'bulk') {
      const keyById = new Map(ids.map((id, i) => [id, keys[i]]));
      let token = body.token ?? undefined;
      try {
        for (;;) {
          if (overBudget()) {
            await changelogsQueue.push({ body: { ...body, token: token ?? null } });
            return;
          }
          const page = await bulkFetchChangelogs(ids, token);
          const rows = page.issueChangeLogs.flatMap((log) => {
            const key = keyById.get(String(log.issueId));
            return key ? historiesToRows(projectKey, key, log.changeHistories, fields) : [];
          });
          await insertIgnoringDuplicates('tm_build_event', EVENT_COLUMNS, rows, jobId);
          token = page.nextPageToken;
          body.token = token ?? null;
          if (!token) break;
        }
        await markDone(projectKey, jobId, keys);
        await completeIfDone(projectKey, jobId);
        return;
      } catch (err) {
        if (!(err instanceof JiraError)) throw err;
        // The bulk endpoint is experimental; any refusal drops this batch to per-issue paging.
        console.warn(`bulkfetch refused (${err.status}); falling back to per-issue changelogs`);
      }
    }

    body.mode = 'single';
    body.ids = [];
    body.token = null;
    while (body.keys.length) {
      if (overBudget()) {
        await changelogsQueue.push({ body });
        return;
      }
      const key = body.keys[0];
      const startAt: number = body.startAt ?? 0;
      const page = await getIssueChangelog(key, startAt);
      const rows = historiesToRows(projectKey, key, page.values, fields);
      await insertIgnoringDuplicates('tm_build_event', EVENT_COLUMNS, rows, jobId);
      // Count histories, including those filtered out of the event log.
      const next = startAt + page.values.length;
      if (page.isLast === false || (page.isLast == null && next < (page.total ?? next))) {
        if (!page.values.length) throw new Error('Jira returned an empty non-final changelog page.');
        body.startAt = next;
        continue;
      }
      await markDone(projectKey, jobId, [key]);
      body.keys = body.keys.slice(1);
      body.startAt = 0;
    }
    await completeIfDone(projectKey, jobId);
  } catch (err) {
    if (err instanceof RateLimited) {
      await changelogsQueue.push({ body, delayInSeconds: Math.min(err.retryAfterSeconds, MAX_DELAY_S) });
      return;
    }
    await failJob(projectKey, jobId, `Changelog ingest failed: ${(err as Error).message}`);
  }
}
