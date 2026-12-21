import { sprintReport, SprintLike, SprintReport } from './metrics';
import { categoryOf, DAY_MS } from './replay';
import type { Change, LinkChange, Timeline } from './types';

/** A blocked issue counts as waiting on its blocker if it started within this long after the blocker finished. */
export const GATE_WINDOW_MS = 1.5 * DAY_MS;

const isDoneStatus = (t: Timeline, s: unknown) => typeof s === 'string' && categoryOf(t, s) === 'done';
const workflow = (c: Change) => c.kind === 'status' || c.kind === 'resolution';

/** When the issue last moved into a done status and stayed there, or null if it is open at the end. */
export function finishedAt(t: Timeline, key: string, changes: Change[] = t.changes): number | null {
  let done: number | null = isDoneStatus(t, t.baseline[key]?.status) ? t.issues[key]?.createdAt ?? null : null;
  for (const c of changes) {
    if (c.key !== key || c.kind !== 'status') continue;
    done = isDoneStatus(t, c.to) ? c.at : null;
  }
  return done;
}

/** When the issue first moved into an in-progress status. */
export function startedAt(t: Timeline, key: string, changes: Change[] = t.changes): number | null {
  for (const c of changes) if (c.key === key && c.kind === 'status' && categoryOf(t, c.to as string) === 'indeterminate') return c.at;
  return null;
}

/** Resolve links at the original start, accepting either side of Jira's link history. */
function dependenciesAtStart(t: Timeline, starts: Map<string, number>) {
  const incoming = new Map<string, Map<string, number>>();
  const add = (from: string, to: string, at: number) => {
    if (!incoming.has(to)) incoming.set(to, new Map());
    incoming.get(to)!.set(from, at);
  };
  for (const [key, snap] of Object.entries(t.baseline)) {
    for (const to of snap.blocks) add(key, to, -Infinity);
    for (const from of snap.blockedBy) add(from, key, -Infinity);
  }
  const update = (key: string, link: LinkChange, at: number, present: boolean) => {
    if (!link) return;
    const [from, to] = link.rel === 'blocks' ? [key, link.other] : [link.other, key];
    if (at > (starts.get(to) ?? -Infinity)) return;
    if (present) add(from, to, at);
    else incoming.get(to)?.delete(from);
  };
  for (const c of t.changes) {
    if (c.kind !== 'link') continue;
    update(c.key, c.from as LinkChange, c.at, false);
    update(c.key, c.to as LinkChange, c.at, true);
  }
  return incoming;
}

export interface WhatIfEdit {
  /** The issue to finish at a different time. */
  issue: string;
  /** When it would have moved to done. */
  at: number;
}

export interface MovedIssue {
  key: string;
  before: number | null;
  after: number | null;
  /** Why it moved: the edited issue itself, or the issue it was waiting on. */
  reason: string;
}

export interface WhatIfResult {
  timeline: Timeline;
  moved: MovedIssue[];
  /** Issues that no longer carry over into a later sprint, because they now finish in time. */
  noLongerCarried: string[];
}

/**
 * Forks the history at one decision: "what if this issue had been done at `at`?"
 * Dependent work retains its duration and the lag after its last prerequisite.
 * Only work that started soon after unblocking can move.
 * Carry-over into a later sprint is dropped for any issue that now finishes before its sprint ended.
 */
export function whatIf(t: Timeline, edit: WhatIfEdit, sprints: SprintLike[] = []): WhatIfResult {
  const changes = t.changes.map((c) => ({ ...c }));
  const grouped = new Map<string, Change[]>();
  for (const c of changes) {
    if (!grouped.has(c.key)) grouped.set(c.key, []);
    grouped.get(c.key)!.push(c);
  }
  const byKey = (key: string) => grouped.get(key) ?? [];
  const moved: MovedIssue[] = [];
  const finishes = new Map<string, number | null>();
  const visited = new Set<string>();

  const origDone = finishedAt(t, edit.issue);
  if (!t.issues[edit.issue] || !Number.isFinite(edit.at) || edit.at < t.issues[edit.issue].createdAt)
    throw new Error('Choose a valid finish date on or after issue creation.');
  if (origDone !== null && edit.at > origDone) throw new Error('Choose an earlier finish date.');
  if (origDone === null) {
    // Never finished: add a move to the first done status the project uses.
    const doneName = Object.keys(t.categories).find((s) => t.categories[s] === 'done') ?? 'Done';
    const seqBase = changes.length;
    changes.push(
      { seq: seqBase, id: `whatif:${edit.issue}:status`, at: edit.at, key: edit.issue, kind: 'status', from: null, to: doneName, author: 'What-if' },
      { seq: seqBase + 1, id: `whatif:${edit.issue}:resolution`, at: edit.at, key: edit.issue, kind: 'resolution', from: null, to: 'Done', author: 'What-if' },
    );
    // A later change would otherwise undo the new done status.
    for (const c of byKey(edit.issue)) if (workflow(c) && c.at > edit.at && !c.id.startsWith('whatif:')) c.at = edit.at;
  } else {
    // Collapse every workflow change between the new and old finish onto the new finish, in order.
    for (const c of byKey(edit.issue)) {
      if (!workflow(c)) continue;
      if (c.at > edit.at && c.at <= origDone) c.at = edit.at;
      else if (c.at > origDone) c.at += edit.at - origDone;
    }
  }
  finishes.set(edit.issue, origDone);
  visited.add(edit.issue);
  moved.push({ key: edit.issue, before: origDone, after: edit.at, reason: 'edited' });

  // The original start order puts completed prerequisites before their dependents.
  // Consult every predecessor, including projected finishes from converging branches.
  const starts = new Map<string, number>();
  for (const key of Object.keys(t.issues)) {
    if (key === edit.issue) continue;
    const start = startedAt(t, key, byKey(key));
    if (start !== null) starts.set(key, start);
    finishes.set(key, finishedAt(t, key, byKey(key)));
  }
  const incoming = dependenciesAtStart(t, starts);
  const projected = new Map([[edit.issue, edit.at]]);
  for (const [key, start] of [...starts].sort((a, b) => a[1] - b[1])) {
    const deps = incoming.get(key);
    if (!deps?.size) continue;
    let previous = -Infinity;
    let earliest = -Infinity;
    let reason = '';
    for (const [parent, linkedAt] of deps) {
      const done = finishes.get(parent);
      // Incomplete, overlapping or cyclic work is not evidence of a movable wait.
      if (done == null || done > start || linkedAt > done) {
        earliest = Infinity;
        break;
      }
      if (done > previous) {
        previous = done;
        reason = parent;
      }
      earliest = Math.max(earliest, projected.get(parent) ?? done, linkedAt);
    }
    if (start - previous > GATE_WINDOW_MS || earliest >= previous) continue;
    const delta = Math.min(previous - earliest, start - t.issues[key].createdAt);
    if (delta <= 0) continue;
    for (const c of byKey(key)) {
      if (workflow(c) && c.at >= start) c.at -= delta;
    }
    const before = finishes.get(key) ?? null;
    const after = before === null ? null : before - delta;
    if (after !== null) projected.set(key, after);
    visited.add(key);
    moved.push({ key, before, after, reason: `waited on ${reason}` });
  }

  changes.sort((a, b) => a.at - b.at || a.seq - b.seq);

  // Drop carry-over for issues that now finish before the sprint they were leaving ended.
  const sprintEnd = new Map(sprints.map((s) => [s.id, s.completeAt ?? s.endAt]));
  const noLongerCarried: string[] = [];
  const kept = changes.filter((c) => {
    if (c.kind !== 'sprint' || !visited.has(c.key)) return true;
    const from = (c.from as number[]) ?? [];
    const to = (c.to as number[]) ?? [];
    const added = to.filter((id) => !from.includes(id));
    if (!added.length || !from.length) return true;
    const leaving = from.at(-1)!;
    const end = sprintEnd.get(leaving) ?? c.at;
    const done = finishedAt(t, c.key, changes.filter((x) => x.at <= end));
    if (done !== null && done <= end) {
      noLongerCarried.push(c.key);
      return false;
    }
    return true;
  });
  kept.forEach((c, i) => (c.seq = i));

  const timeline: Timeline = {
    ...t,
    changes: kept,
    start: Math.min(t.start, kept[0]?.at ?? t.start),
    end: Math.max(t.end, kept.at(-1)?.at ?? t.end),
  };
  return { timeline, moved, noLongerCarried };
}

export interface SprintDiff {
  id: number;
  name: string;
  before: SprintReport;
  after: SprintReport;
}

/** Sprint figures under the real history and the what-if, side by side. */
export function compareSprints(before: Timeline, after: Timeline, sprints: SprintLike[], now: number): SprintDiff[] {
  return sprints
    .filter((s) => s.startAt !== null)
    .map((s) => ({ id: s.id, name: s.name, before: sprintReport(before, s, now), after: sprintReport(after, s, now) }));
}

/** Issues that block at least one other issue at some point: the natural candidates for a what-if. */
export function blockerCandidates(t: Timeline): string[] {
  const out = new Set<string>();
  for (const c of t.changes) {
    const to = c.to as { rel?: string } | null;
    if (c.kind === 'link' && to && to.rel === 'blocks') out.add(c.key);
  }
  for (const [k, b] of Object.entries(t.baseline)) if (b.blocks.length) out.add(k);
  return [...out];
}
