import { parseChanges } from './parse';
import type { BoardState, Change, FieldIds, IssueMeta, IssueSnap, LinkChange, RawEvent, Timeline } from './types';

export const clone = (s: IssueSnap): IssueSnap => ({
  ...s,
  sprints: [...s.sprints],
  blocks: [...s.blocks],
  blockedBy: [...s.blockedBy],
});

function setLink(s: IssueSnap, l: LinkChange, present: boolean): void {
  if (!l) return;
  const list = l.rel === 'blocks' ? s.blocks : s.blockedBy;
  const i = list.indexOf(l.other);
  if (present && i < 0) list.push(l.other);
  if (!present && i >= 0) list.splice(i, 1);
}

/** Moves one issue across a change. `forward` sets the new value; backward restores the old one. */
export function applyChange(s: IssueSnap, c: Change, forward = true): void {
  const value = forward ? c.to : c.from;
  switch (c.kind) {
    case 'status':
    case 'assignee':
    case 'priority':
    case 'resolution':
      s[c.kind] = (value as string | null) ?? null;
      break;
    case 'sprint':
      s.sprints = [...((value as number[]) ?? [])];
      break;
    case 'points':
      s.points = (value as number | null) ?? null;
      break;
    case 'link': {
      // A link change adds `to` and removes `from`; undoing it does the opposite.
      setLink(s, (forward ? c.from : c.to) as LinkChange, false);
      setLink(s, (forward ? c.to : c.from) as LinkChange, true);
      break;
    }
  }
}

function categoryGuess(name: string): string {
  if (/done|closed|resolved|complete|released|cancel/i.test(name)) return 'done';
  if (/progress|review|test|qa|doing|develop|block/i.test(name)) return 'indeterminate';
  return 'new';
}

export function categoryOf(t: Timeline, status: string | null): string {
  if (!status) return 'new';
  return t.categories[status] ?? categoryGuess(status);
}

/**
 * Builds the replayable timeline. Jira's changelog never records an issue's starting values,
 * so each baseline is worked out by undoing that issue's changes, newest first, from its current state.
 */
export function buildTimeline(issueList: IssueMeta[], raw: RawEvent[], fields: FieldIds): Timeline {
  const issues: Record<string, IssueMeta> = {};
  const categories: Record<string, string> = {};
  for (const i of issueList) {
    issues[i.key] = i;
    if (i.current.status && i.current.statusCategory) categories[i.current.status] = i.current.statusCategory;
  }
  // Jira changelogs retain status IDs even when a workflow label changes.
  if (fields.statusCategories) {
    for (const e of raw) {
      if (e.fieldId !== 'status' && e.field.toLowerCase() !== 'status') continue;
      for (const [id, label] of [[e.fromVal, e.fromStr], [e.toVal, e.toStr]]) {
        if (id && label) categories[label] = fields.statusCategories[id] ?? categories[label] ?? 'unknown';
      }
    }
  }
  const changes = parseChanges(raw, fields, new Set(Object.keys(issues)));

  return assembleTimeline(issues, changes, categories);
}

/** Derive one baseline only after all ordered changes have arrived. */
export function assembleTimeline(issues: Timeline['issues'], changes: Change[], categories: Timeline['categories']): Timeline {
  const issueList = Object.values(issues);
  const baseline: Record<string, IssueSnap> = {};
  for (const i of issueList) {
    const { statusCategory: _ignored, ...snap } = i.current;
    baseline[i.key] = clone(snap);
  }
  for (let k = changes.length - 1; k >= 0; k--) applyChange(baseline[changes[k].key], changes[k], false);

  let start = changes[0]?.at ?? Infinity;
  let end = changes.at(-1)?.at ?? -Infinity;
  for (const issue of issueList) {
    start = Math.min(start, issue.createdAt);
    end = Math.max(end, issue.createdAt);
  }
  return { issues, baseline, changes, categories, start: Number.isFinite(start) ? start : 0, end: Number.isFinite(end) ? end : 0 };
}

export function emptyState(): BoardState {
  return { at: -Infinity, issues: {}, cursor: 0 };
}

/**
 * Replays forward from `from` (a snapshot or the empty state) to time `at`, inclusive.
 * Issues appear at their creation time with their baseline values.
 */
export function advance(t: Timeline, from: BoardState, at: number): BoardState {
  const issues: Record<string, IssueSnap> = {};
  for (const [k, s] of Object.entries(from.issues)) issues[k] = clone(s);
  for (const meta of Object.values(t.issues)) {
    if (!issues[meta.key] && meta.createdAt <= at && !(meta.createdAt <= from.at)) {
      issues[meta.key] = clone(t.baseline[meta.key]);
    }
  }
  let cursor = from.cursor;
  while (cursor < t.changes.length && t.changes[cursor].at <= at) {
    const c = t.changes[cursor++];
    if (!issues[c.key]) issues[c.key] = clone(t.baseline[c.key]); // change logged before created time: clock skew
    applyChange(issues[c.key], c, true);
  }
  return { at, issues, cursor };
}

export const stateAt = (t: Timeline, at: number): BoardState => advance(t, emptyState(), at);

export const DAY_MS = 86_400_000;

/** Calendar day for a timestamp, shifted by the site's UTC offset in minutes. */
export function dayKey(at: number, offsetMinutes = 0): string {
  return new Date(at + offsetMinutes * 60_000).toISOString().slice(0, 10);
}

/** End-of-day timestamp (inclusive) for a day key, in the same offset. */
export function endOfDay(day: string, offsetMinutes = 0): number {
  return Date.parse(`${day}T00:00:00Z`) - offsetMinutes * 60_000 + DAY_MS - 1;
}

export function daysBetween(t: Timeline, offsetMinutes = 0): string[] {
  if (!t.end) return [];
  const days: string[] = [];
  for (let d = dayKey(t.start, offsetMinutes); ; ) {
    days.push(d);
    if (d >= dayKey(t.end, offsetMinutes)) break;
    d = dayKey(endOfDay(d, offsetMinutes) + 1, offsetMinutes);
  }
  return days;
}

/** One state per calendar day, each built from the previous day's so the whole run is a single pass. */
export function dailySnapshots(t: Timeline, offsetMinutes = 0): Array<{ day: string; state: BoardState }> {
  const out: Array<{ day: string; state: BoardState }> = [];
  let state = emptyState();
  for (const day of daysBetween(t, offsetMinutes)) {
    state = advance(t, state, endOfDay(day, offsetMinutes));
    out.push({ day, state });
  }
  return out;
}

/** Changes that happened on one day, for the event feed. */
export function changesOn(t: Timeline, day: string, offsetMinutes = 0): Change[] {
  return t.changes.filter((c) => dayKey(c.at, offsetMinutes) === day);
}
