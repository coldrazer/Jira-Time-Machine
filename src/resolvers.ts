import Resolver from '@forge/resolver';
import { ensureSchema } from './db/schema';
import { getJob, getProgress, startJob } from './job';
import { issuesQueue } from './queues';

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

export const resolverHandler = resolver.getDefinitions();
