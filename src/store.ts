import { insertIgnoringDuplicates, num, query } from './db/sql';
import { buildTimeline, FieldIds, IssueMeta, RawEvent, Timeline } from './engine';
import { buildSample } from './engine/sample';
import { EVENT_COLUMNS, SPRINT_COLUMNS } from './ingest/normalize';
import { getJob, markReady, startJob } from './job';
import { deleteProjectRows } from './db/sql';

export interface SprintInfo {
  id: number;
  name: string;
  state: string;
  startAt: number | null;
  endAt: number | null;
  completeAt: number | null;
}

const PAGE = 5000;

// Only the fields the replay understands leave the database.
const TRACKED_FIELDS = ['status', 'assignee', 'priority', 'resolution', 'Sprint', 'Link', 'Story Points', 'Story point estimate'];

async function loadEvents(projectKey: string, fields: FieldIds): Promise<RawEvent[]> {
  const ids = ['status', 'assignee', 'priority', 'resolution', 'issuelinks', ...(fields.sprint ? [fields.sprint] : []), ...fields.points];
  const out: RawEvent[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const rows = await query<any>(
      `SELECT id, issue_key, at, history_id, item_idx, field, field_id, from_val, from_str, to_val, to_str, author
       FROM tm_event
       WHERE project_key = ? AND (field IN (${TRACKED_FIELDS.map(() => '?').join(', ')}) OR field_id IN (${ids.map(() => '?').join(', ')}))
       ORDER BY at, history_id, item_idx LIMIT ${PAGE} OFFSET ${offset}`,
      projectKey, ...TRACKED_FIELDS, ...ids,
    );
    for (const r of rows) {
      out.push({
        id: r.id, issueKey: r.issue_key, at: num(r.at), historyId: num(r.history_id), itemIdx: num(r.item_idx),
        field: r.field, fieldId: r.field_id, fromVal: r.from_val, fromStr: r.from_str, toVal: r.to_val, toStr: r.to_str, author: r.author,
      });
    }
    if (rows.length < PAGE) return out;
  }
}

async function loadIssues(projectKey: string): Promise<IssueMeta[]> {
  const out: IssueMeta[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const rows = await query<any>(
      `SELECT issue_key, created_at, issue_type, summary, cur_json FROM tm_issue
       WHERE project_key = ? ORDER BY created_at LIMIT ${PAGE} OFFSET ${offset}`,
      projectKey,
    );
    for (const r of rows) {
      out.push({ key: r.issue_key, createdAt: num(r.created_at), type: r.issue_type, summary: r.summary, current: JSON.parse(r.cur_json) });
    }
    if (rows.length < PAGE) return out;
  }
}

export async function loadSprints(projectKey: string): Promise<SprintInfo[]> {
  const rows = await query<any>(
    'SELECT sprint_id, name, state, start_at, end_at, complete_at FROM tm_sprint WHERE project_key = ? ORDER BY start_at',
    projectKey,
  );
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return rows.map((r) => ({ id: num(r.sprint_id), name: r.name, state: r.state, startAt: n(r.start_at), endAt: n(r.end_at), completeAt: n(r.complete_at) }));
}

export async function loadTimeline(projectKey: string): Promise<{ timeline: Timeline; sprints: SprintInfo[]; source: string }> {
  const job = await getJob(projectKey);
  const fields: FieldIds = JSON.parse(job?.fields_json ?? '{"sprint":null,"points":[]}');
  const [issues, events, sprints] = await Promise.all([loadIssues(projectKey), loadEvents(projectKey, fields), loadSprints(projectKey)]);
  return { timeline: buildTimeline(issues, events, fields), sprints, source: job?.source ?? 'jira' };
}

/** Replaces this project's stored history with the generated sample, keyed like "KANDEMO-12". */
export async function loadSampleInto(projectKey: string): Promise<void> {
  const prefix = `${projectKey}DEMO`.slice(0, 40);
  const sample = buildSample(prefix);
  const jobId = `sample-${Date.now()}`;
  await startJob(projectKey, jobId, { phase: 'discovering', source: 'sample', fieldsJson: JSON.stringify(sample.fields) });
  for (const table of ['tm_event', 'tm_issue', 'tm_sprint', 'tm_snapshot']) await deleteProjectRows(table, projectKey);
  await insertIgnoringDuplicates(
    'tm_issue',
    ['issue_key', 'project_key', 'issue_id', 'created_at', 'issue_type', 'summary', 'cur_json', 'log_done'],
    sample.issues.map((i, n) => [i.key, projectKey, `sample-${n + 1}`, i.createdAt, i.type, i.summary, JSON.stringify(i.current), 1]),
  );
  await insertIgnoringDuplicates(
    'tm_event',
    EVENT_COLUMNS,
    sample.events.map((e) => [e.id, projectKey, e.issueKey, e.at, e.historyId, e.itemIdx, e.field, e.fieldId, e.fromVal, e.fromStr, e.toVal, e.toStr, e.author]),
  );
  await insertIgnoringDuplicates(
    'tm_sprint',
    SPRINT_COLUMNS,
    sample.sprints.map((s) => [s.id, projectKey, 0, s.name, s.state, s.startAt, s.endAt, s.completeAt]),
  );
  await markReady(projectKey, jobId);
}
