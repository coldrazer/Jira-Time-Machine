import { exec, num, query } from './db/sql';

export type Phase = 'idle' | 'discovering' | 'changelogs' | 'ready' | 'failed';

export interface JobRow {
  project_key: string;
  job_id: string;
  phase: Phase;
  discovery_done: number;
  fields_json: string | null;
  started_at: number;
  updated_at: number;
  error: string | null;
  source?: string;
}

export async function getJob(projectKey: string): Promise<JobRow | null> {
  const rows = await query<JobRow>('SELECT * FROM tm_job WHERE project_key = ?', projectKey);
  return rows[0] ?? null;
}

/** A newer "Build history" click replaces the job id; work queued for an older job stops quietly. */
export async function isCurrent(projectKey: string, jobId: string): Promise<boolean> {
  const job = await getJob(projectKey);
  return !!job && job.job_id === jobId && job.phase !== 'failed';
}

export async function startJob(
  projectKey: string,
  jobId: string,
  opts: { phase?: Phase; source?: 'jira' | 'sample'; fieldsJson?: string | null } = {},
): Promise<void> {
  const now = Date.now();
  const phase = opts.phase ?? 'discovering';
  const source = opts.source ?? 'jira';
  const fields = opts.fieldsJson ?? null;
  await exec(
    `INSERT INTO tm_job (project_key, job_id, phase, discovery_done, fields_json, started_at, updated_at, error, source)
     VALUES (?, ?, ?, 0, ?, ?, ?, NULL, ?)
     ON DUPLICATE KEY UPDATE job_id = VALUES(job_id), phase = VALUES(phase), discovery_done = 0,
       fields_json = VALUES(fields_json), started_at = VALUES(started_at), updated_at = VALUES(updated_at),
       error = NULL, source = VALUES(source)`,
    projectKey, jobId, phase, fields, now, now, source,
  );
}

export async function markReady(projectKey: string, jobId: string): Promise<void> {
  await exec(`UPDATE tm_job SET phase = 'ready', discovery_done = 1, updated_at = ? WHERE project_key = ? AND job_id = ?`,
    Date.now(), projectKey, jobId);
}

export async function setFields(projectKey: string, jobId: string, fieldsJson: string): Promise<void> {
  await exec('UPDATE tm_job SET fields_json = ?, updated_at = ? WHERE project_key = ? AND job_id = ?',
    fieldsJson, Date.now(), projectKey, jobId);
}

export async function markDiscoveryDone(projectKey: string, jobId: string): Promise<void> {
  await exec(
    `UPDATE tm_job SET discovery_done = 1, phase = 'changelogs', updated_at = ?
     WHERE project_key = ? AND job_id = ? AND phase = 'discovering'`,
    Date.now(), projectKey, jobId,
  );
}

export async function failJob(projectKey: string, jobId: string, error: string): Promise<void> {
  await exec(`UPDATE tm_job SET phase = 'failed', error = ?, updated_at = ? WHERE project_key = ? AND job_id = ?`,
    error.slice(0, 2000), Date.now(), projectKey, jobId);
}

export interface Progress {
  issues: number;
  changelogsDone: number;
  events: number;
  sprints: number;
}

export async function getProgress(projectKey: string): Promise<Progress> {
  const [issues] = await query<{ total: unknown; done: unknown }>(
    'SELECT COUNT(*) AS total, SUM(log_done) AS done FROM tm_issue WHERE project_key = ?', projectKey);
  const [events] = await query<{ n: unknown }>('SELECT COUNT(*) AS n FROM tm_event WHERE project_key = ?', projectKey);
  const [sprints] = await query<{ n: unknown }>('SELECT COUNT(*) AS n FROM tm_sprint WHERE project_key = ?', projectKey);
  return {
    issues: num(issues?.total),
    changelogsDone: num(issues?.done),
    events: num(events?.n),
    sprints: num(sprints?.n),
  };
}

/** Called after discovery and after every changelog batch; whichever finishes last flips the job to ready. */
export async function completeIfDone(projectKey: string, jobId: string): Promise<boolean> {
  const job = await getJob(projectKey);
  if (!job || job.job_id !== jobId || !num(job.discovery_done)) return false;
  const p = await getProgress(projectKey);
  if (p.changelogsDone < p.issues) return false;
  const res = await exec(
    `UPDATE tm_job SET phase = 'ready', updated_at = ? WHERE project_key = ? AND job_id = ? AND phase = 'changelogs'`,
    Date.now(), projectKey, jobId,
  );
  return (res.affectedRows ?? 0) > 0;
}
