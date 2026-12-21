import Resolver from '@forge/resolver';
import { ensureSchema } from './db/schema';
import { getJob, getProgress, startJob } from './job';
import { issuesQueue } from './queues';
import { loadSampleInto, loadTimeline } from './store';
import { packTimeline } from './engine/pack';

const resolver = new Resolver();

// The project comes from Forge's server-side context, never from the browser payload.
function projectKeyOf(context: any): string {
  const key = context?.extension?.project?.key;
  if (!key) throw new Error('Open Time Machine from a Jira project page.');
  return String(key);
}

async function status(projectKey: string) {
  const job = await getJob(projectKey);
  const progress = await getProgress(projectKey);
  return {
    projectKey,
    phase: job?.phase ?? 'idle',
    startedAt: job ? Number(job.started_at) : null,
    updatedAt: job ? Number(job.updated_at) : null,
    error: job?.error ?? null,
    source: job?.source ?? 'jira',
    ...progress,
  };
}

resolver.define('getStatus', async ({ context }) => {
  await ensureSchema();
  return status(projectKeyOf(context));
});

resolver.define('startBuild', async ({ context }) => {
  await ensureSchema();
  const projectKey = projectKeyOf(context);
  const jobId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await startJob(projectKey, jobId);
  await issuesQueue.push({ body: { projectKey, jobId, step: 'start', cursor: null } });
  return status(projectKey);
});

resolver.define('loadSample', async ({ context }) => {
  await ensureSchema();
  const projectKey = projectKeyOf(context);
  await loadSampleInto(projectKey);
  return status(projectKey);
});

/**
 * Everything the page needs to replay history in the browser: issue facts, each issue's starting state,
 * and the ordered changes. Scrubbing then never waits on the server.
 */
resolver.define('getTimeline', async ({ context }) => {
  await ensureSchema();
  const projectKey = projectKeyOf(context);
  const job = await getJob(projectKey);
  if (job?.phase !== 'ready') throw new Error('History is not built yet. Press Build history first.');
  const { timeline, sprints, source } = await loadTimeline(projectKey);
  return { projectKey, source, sprints, timeline: packTimeline(timeline) };
});

export const resolverHandler = resolver.getDefinitions();
