import Resolver from '@forge/resolver';
import { ensureSchema } from './db/schema';
import { getJob, failJob, startJob } from './job';
import { issuesQueue } from './queues';
import { timelinePage } from './store';

import { canBuildHistory, requireProject } from './access';
import { randomUUID } from 'node:crypto';

const resolver = new Resolver();

// The project comes from Forge's server-side context, never from the browser payload.
function projectKeyOf(context: any): string {
  const key = context?.extension?.project?.key;
  if (!key) throw new Error('Open Time Machine from a Jira project page.');
  return String(key);
}

async function status(projectKey: string, canBuild: boolean) {
  const job = await getJob(projectKey);

  return {
    projectKey,
    canBuild,
    phase: job?.phase === 'ready' && !job.published_id ? 'idle' : job?.phase ?? 'idle',
    published: job?.published_id ?? null,
    startedAt: job ? Number(job.started_at) : null,
    updatedAt: job ? Number(job.updated_at) : null,
    error: job?.error ? 'Build failed. Ask a project administrator to retry.' : null,
    source: 'jira',
  };
}

resolver.define('getStatus', async ({ context }) => {
  await ensureSchema();
  const projectKey = projectKeyOf(context);
  const current = await status(projectKey, await canBuildHistory(projectKey));
  if (current.phase !== 'discovering' && current.phase !== 'changelogs') {
    console.info('Time Machine: project page status', current.phase, { canBuild: current.canBuild });
  }
  return current;
});

resolver.define('startBuild', async ({ context }) => {
  await ensureSchema();
  const projectKey = projectKeyOf(context);
  if (!(await canBuildHistory(projectKey))) throw new Error('A project or Jira administrator must start this build.');
  const jobId = randomUUID();
  await startJob(projectKey, jobId);
  try {
    await issuesQueue.push({ body: { projectKey, jobId, step: 'start', cursor: null } });
    console.info('Time Machine: build queued');
  } catch {
    await failJob(projectKey, jobId, 'Queue unavailable');
  }
  return status(projectKey, true);
});

// Each page rechecks both project access and the visible issues for this viewer.
resolver.define('getTimeline', async ({ context, payload }) => {
  await ensureSchema();
  const projectKey = projectKeyOf(context);
  await requireProject(projectKey);
  const page = await timelinePage(projectKey, payload?.cursor);
  console.info('Time Machine: timeline page served', {
    issues: page.issues.length, changes: page.changes.changes.length, more: !!page.next,
  });
  return page;
});

export const resolverHandler = resolver.getDefinitions();
