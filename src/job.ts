import { deleteProjectRows, exec, num, query } from './db/sql';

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
  published_id: string | null;
  published_fields: string | null;
  source?: string;
}

export async function getJob(projectKey: string): Promise<JobRow | null> {
  const rows = await query<JobRow>('SELECT * FROM tm_job WHERE project_key = ?', projectKey);
  return rows[0] ?? null;
}

/** A newer "Build history" click replaces the job id; work queued for an older job stops quietly. */
export async function isCurrent(projectKey: string, jobId: string): Promise<boolean> {
  const job = await getJob(projectKey);
  return !!job && job.job_id === jobId && ['discovering', 'changelogs'].includes(job.phase);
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
  // Jira error bodies can contain private data. Log only the operation and HTTP code.
  const stage = error.startsWith('Issue discovery') ? 'discovery' :
    error.startsWith('Changelog ingest') ? 'changelogs' : 'queue';
  console.error('Time Machine: build failed', { stage, status: /Jira returned (\d{3})/.exec(error)?.[1] });
  await exec(`UPDATE tm_job SET phase = 'failed', error = ?, updated_at = ? WHERE project_key = ? AND job_id = ? AND phase IN ('discovering','changelogs')`,
    error.slice(0, 2000), Date.now(), projectKey, jobId);
}

/** Called after discovery and after every changelog batch; whichever finishes last flips the job to ready. */
export async function completeIfDone(projectKey: string, jobId: string): Promise<boolean> {
  const job = await getJob(projectKey);
  if (!job || job.job_id !== jobId || !num(job.discovery_done)) return false;
  const pending = await query(
    'SELECT issue_key FROM tm_build_issue WHERE project_key = ? AND build_id = ? AND log_done = 0 LIMIT 1',
    projectKey, jobId,
  );
  if (pending.length) return false;
  const res = await exec(
    `UPDATE tm_job SET phase = 'ready', published_id = job_id, published_fields = fields_json, updated_at = ? WHERE project_key = ? AND job_id = ? AND phase = 'changelogs'`,
    Date.now(), projectKey, jobId,
  );
  if (!res.affectedRows) return false;
  console.info('Time Machine: build published');
  // Publication already succeeded. Cleanup failures must not invalidate it.
  try {
    await pruneBuilds(projectKey);
  } catch {
    console.warn('Old history cleanup deferred until the next successful build.');
  }
  return true;
}

// Enumerate candidates before reading the pointers. New builds use fresh UUIDs,
// so an unreferenced candidate can never become active again.
async function pruneBuilds(projectKey: string) {
  for (const name of ['event', 'issue', 'sprint']) {
    const table = `tm_build_${name}`;
    const candidates = await query<{ build_id: string }>(
      `SELECT DISTINCT build_id FROM ${table} WHERE project_key = ?`, projectKey);
    const job = await getJob(projectKey);
    if (!job?.published_id) return;
    for (const { build_id } of candidates) {
      if (build_id === job.job_id || build_id === job.published_id) continue;
      await deleteProjectRows(table, projectKey, build_id);
    }
    // Remove the pre-generation cache only after the first successful rebuild.
    await deleteProjectRows(`tm_${name}`, projectKey);
  }
}
