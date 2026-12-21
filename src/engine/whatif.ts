import { sprintReport, SprintLike, SprintReport } from './metrics';
import { applyChange, categoryOf, clone, DAY_MS } from './replay';
import type { Change, IssueSnap, Timeline } from './types';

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

function blocksAt(t: Timeline, key: string, at: number): string[] {
  const s: IssueSnap = clone(t.baseline[key]);
  for (const c of t.changes) {
    if (c.at > at) break;
    if (c.key === key && c.kind === 'link') applyChange(s, c, true);
  }
  return s.blocks;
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
 * Its own workflow changes after `at` collapse onto `at`. Issues it blocked, that started right after it
 * finished, move by the same gap, keeping their own historic pace; that repeats down the chain.
 * Carry-over into a later sprint is dropped for any issue that now finishes before its sprint ended.
 */
export function whatIf(t: Timeline, edit: WhatIfEdit, sprints: SprintLike[] = []): WhatIfResult {
  const changes = t.changes.map((c) => ({ ...c }));
  const byKey = (key: string) => changes.filter((c) => c.key === key);
  const moved: MovedIssue[] = [];
  const before = new Map<string, number | null>();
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
  before.set(edit.issue, origDone);
  visited.add(edit.issue);
  moved.push({ key: edit.issue, before: origDone, after: edit.at, reason: 'edited' });

  // Walk the blocking chain breadth first.
  const queue: Array<{ key: string; oldDone: number; newDone: number }> = origDone === null ? [] : [{ key: edit.issue, oldDone: origDone, newDone: edit.at }];
  while (queue.length) {
    const { key, oldDone, newDone } = queue.shift()!;
    const delta = oldDone - newDone;
    if (delta === 0) continue;
    for (const b of blocksAt(t, key, oldDone)) {
      if (visited.has(b)) continue;
      const start = startedAt(t, b);
      if (start === null || start < oldDone || start - oldDone > GATE_WINDOW_MS) continue; // not actually waiting
      visited.add(b);
      const bDone = finishedAt(t, b);
      for (const c of byKey(b)) {
        if (workflow(c) && c.at >= start) c.at = Math.max(c.at - delta, newDone + 1, t.issues[b].createdAt);
      }
      const bNew = finishedAt(t, b, [...changes].sort((x, y) => x.at - y.at || x.seq - y.seq));
      before.set(b, bDone);
      moved.push({ key: b, before: bDone, after: bNew, reason: `waited on ${key}` });
      if (bDone !== null && bNew !== null) queue.push({ key: b, oldDone: bDone, newDone: bNew });
    }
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
