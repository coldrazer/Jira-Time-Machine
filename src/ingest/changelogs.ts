import type { AsyncEvent } from '@forge/events';
import { exec, insertIgnoringDuplicates } from '../db/sql';
import { ensureSchema } from '../db/schema';
import { bulkFetchChangelogs, ChangeHistory, getIssueChangelog, JiraError, RateLimited } from '../jira';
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

    const remaining = [...keys];
    while (remaining.length) {
      if (overBudget()) {
        await changelogsQueue.push({ body: { ...body, mode: 'single', keys: remaining, ids: [], token: null } });
        return;
      }
      const key = remaining[0];
      const histories: ChangeHistory[] = [];
      for (let startAt = 0; ; ) {
        const page = await getIssueChangelog(key, startAt);
        histories.push(...page.values);
        startAt += page.values.length;
        if (page.isLast !== false || page.values.length === 0) break;
      }
      await insertIgnoringDuplicates('tm_build_event', EVENT_COLUMNS, historiesToRows(projectKey, key, histories, fields), jobId);
      await markDone(projectKey, jobId, [key]);
      remaining.shift();
      body.mode = 'single';
      body.keys = remaining;
      body.ids = [];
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
