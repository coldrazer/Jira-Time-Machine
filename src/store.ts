import { createHash } from 'node:crypto';
import type { Cursor, TimelinePage } from './engine/download';
import { num, query } from './db/sql';
import { buildTimeline, packChanges, FieldIds, IssueMeta, RawEvent } from './engine';
import { getJob } from './job';
import { visibleHistory } from './access';

export interface SprintInfo {
  id: number;
  name: string;
  state: string;
  startAt: number | null;
  endAt: number | null;
  completeAt: number | null;
}

const PAGE = 500;

// Only the fields the replay understands leave the database.
const TRACKED_FIELDS = ['status', 'assignee', 'priority', 'resolution', 'Sprint', 'Link', 'Story Points', 'Story point estimate'];

async function loadEvents(projectKey: string, build: string, fields: FieldIds, start: number, limit: number): Promise<RawEvent[]> {
  const ids = ['status', 'assignee', 'priority', 'resolution', 'issuelinks', ...(fields.sprint ? [fields.sprint] : []), ...fields.points];
  const out: RawEvent[] = [];
  for (let offset = start; out.length < limit; offset += PAGE) {
    const rows = await query<any>(
      `SELECT id, issue_key, at, history_id, item_idx, field, field_id, from_val, from_str, to_val, to_str, author
       FROM tm_build_event
       WHERE project_key = ? AND build_id = ? AND (field IN (${TRACKED_FIELDS.map(() => '?').join(', ')}) OR field_id IN (${ids.map(() => '?').join(', ')}))
       ORDER BY at, history_id, item_idx, id LIMIT ${PAGE} OFFSET ${offset}`,
      projectKey, build, ...TRACKED_FIELDS, ...ids,
    );
    for (const r of rows) {
      out.push({
        id: r.id, issueKey: r.issue_key, at: num(r.at), historyId: num(r.history_id), itemIdx: num(r.item_idx),
        field: r.field, fieldId: r.field_id, fromVal: r.from_val, fromStr: r.from_str, toVal: r.to_val, toStr: r.to_str, author: r.author,
      });
    }
    if (rows.length < PAGE) break;
  }
  return out;
}

async function loadIssues(projectKey: string, build: string): Promise<Array<IssueMeta & { id: string }>> {
  const out: Array<IssueMeta & { id: string }> = [];
  for (let offset = 0; ; offset += PAGE) {
    const rows = await query<any>(
      `SELECT issue_id, issue_key, created_at, issue_type, summary, cur_json FROM tm_build_issue
       WHERE project_key = ? AND build_id = ? ORDER BY created_at, issue_key LIMIT ${PAGE} OFFSET ${offset}`,
      projectKey, build,
    );
    for (const r of rows) {
      out.push({ id: String(r.issue_id), key: r.issue_key, createdAt: num(r.created_at), type: r.issue_type, summary: r.summary, current: JSON.parse(r.cur_json) });
    }
    if (rows.length < PAGE) return out;
  }
}

export async function loadSprints(projectKey: string, build: string): Promise<SprintInfo[]> {
  const rows = await query<any>(
    'SELECT sprint_id, name, state, start_at, end_at, complete_at FROM tm_build_sprint WHERE project_key = ? AND build_id = ? ORDER BY start_at',
    projectKey, build,
  );
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return rows.map((r) => ({ id: num(r.sprint_id), name: r.name, state: r.state, startAt: n(r.start_at), endAt: n(r.end_at), completeAt: n(r.complete_at) }));
}

async function readHistory(projectKey: string, offset = 0, limit = Infinity) {
  const job = await getJob(projectKey);
  const build = job?.published_id;
  if (!build || !job.published_fields) throw new Error('Ask a project administrator to build history first.');
  const fields: FieldIds = JSON.parse(job.published_fields);
  const [cached, raw, sprints] = await Promise.all([
    loadIssues(projectKey, build), loadEvents(projectKey, build, fields, offset, limit), loadSprints(projectKey, build),
  ]);
  const { issues, events } = await visibleHistory(cached, raw, fields);
  if ((await getJob(projectKey))?.published_id !== build) throw new Error('History changed. Reload the page.');
  return { issues, events, fields, sprints, build, raw };
}

type History = Awaited<ReturnType<typeof readHistory>>;

function replay({ issues, events, fields, sprints }: History) {
  const timeline = buildTimeline(issues, events, fields);
  const used = new Set(issues.flatMap(i => i.current.sprints));
  for (const c of timeline.changes) {
    if (c.kind !== 'sprint') continue;
    for (const ids of [c.from, c.to]) if (Array.isArray(ids)) ids.forEach(id => used.add(id));
  }
  return { timeline, sprints: sprints.filter(s => used.has(s.id)), source: 'jira' };
}

export async function loadTimeline(projectKey: string) {
  return replay(await readHistory(projectKey));
}

// Leave space for the Forge response envelope. SQL rows are fetched in bounded
// windows even when the entire project's history is much larger than one call.
const MAX_BYTES = 4_000_000;
const WINDOW = 10_000;

export async function timelinePage(projectKey: string, cursor?: Cursor): Promise<TimelinePage> {
  const offset = cursor?.offset ?? 0;
  const issueOffset = cursor?.issueOffset ?? 0;
  if (cursor !== undefined && (!cursor || typeof cursor.revision !== 'string' ||
      ![cursor.offset, cursor.issueOffset].every(n => Number.isSafeInteger(n) && n >= 0))) {
    throw new Error('Invalid timeline cursor.');
  }
  const history = await readHistory(projectKey, offset, WINDOW);
  const { issues, raw, events } = history;
  const revision = createHash('sha256').update(JSON.stringify([history.build, issues.map(i => i.key)])).digest('hex');
  if (cursor && cursor.revision !== revision) throw new Error('History or visibility changed. Reload the page.');
  let issueCount = issues.length - issueOffset;
  if (issueCount < 0) throw new Error('Invalid timeline cursor.');
  let count = raw.length;
  // Count source rows, including hidden and untracked items, so a filtered page
  // never skips visible records or terminates the download prematurely.
  for (;;) {
    const ids = count < raw.length ? new Set(raw.slice(0, count).map(e => e.id)) : null;
    const selected = ids ? events.filter(e => ids.has(e.id)) : events;
    const { timeline, sprints } = replay({ ...history, events: selected });
    const nextIssue = issueOffset + issueCount;
    const page: TimelinePage = {
      projectKey, issues: issues.slice(issueOffset, nextIssue),
      changes: packChanges(timeline.changes, [...new Set(timeline.changes.map(c => c.key))]),
      categories: timeline.categories, sprints,
      next: nextIssue < issues.length || count < raw.length || raw.length === WINDOW
        ? { revision, offset: offset + count, issueOffset: nextIssue } : null,
    };
    if (Buffer.byteLength(JSON.stringify(page)) <= MAX_BYTES) return page;
    if (issueCount > 1 && issueCount >= count) issueCount = Math.floor(issueCount / 2);
    else if (count > 1) count = Math.floor(count / 2);
    else if (count && issueCount) count = 0;
    else throw new Error('One timeline record exceeds the response limit.');
  }
}
