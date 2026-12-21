import Resolver from '@forge/resolver';
import { ensureSchema } from './db/schema';
import { getJob, failJob, startJob } from './job';
import { issuesQueue } from './queues';
import { loadTimeline } from './store';
import { packTimeline } from './engine/pack';

import { requireProject } from './access';
import { randomUUID } from 'node:crypto';

const resolver = new Resolver();

// The project comes from Forge's server-side context, never from the browser payload.
function projectKeyOf(context: any): string {
  const key = context?.extension?.project?.key;
  if (!key) throw new Error('Open Time Machine from a Jira project page.');
  return String(key);
}

async function status(projectKey: string) {
  const job = await getJob(projectKey);

  return {
    projectKey,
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
  await requireProject(projectKey);
  return status(projectKey);
});

resolver.define('startBuild', async ({ context }) => {
  await ensureSchema();
  const projectKey = projectKeyOf(context);
  await requireProject(projectKey, 'ADMINISTER_PROJECTS');
  const jobId = randomUUID();
  await startJob(projectKey, jobId);
  try {
    await issuesQueue.push({ body: { projectKey, jobId, step: 'start', cursor: null } });
  } catch {
    await failJob(projectKey, jobId, 'Queue unavailable');
  }
  return status(projectKey);
});

/**
 * Everything the page needs to replay history in the browser: issue facts, each issue's starting state,
 * and the ordered changes. Scrubbing then never waits on the server.
 */
resolver.define('getTimeline', async ({ context }) => {
  await ensureSchema();
  const projectKey = projectKeyOf(context);
  await requireProject(projectKey);
  const { timeline, sprints, source } = await loadTimeline(projectKey);
  return { projectKey, source, sprints, timeline: packTimeline(timeline) };
});

export const resolverHandler = resolver.getDefinitions();
