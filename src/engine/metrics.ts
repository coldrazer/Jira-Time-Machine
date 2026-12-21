import { advance, categoryOf, DAY_MS, emptyState, stateAt } from './replay';
import type { BoardState, Timeline } from './types';

export interface SprintLike {
  id: number;
  name: string;
  startAt: number | null;
  endAt: number | null;
  completeAt: number | null;
}

export interface SprintReport {
  id: number;
  name: string;
  committed: number;
  added: number;
  removed: number;
  completed: number;
  carriedOver: number;
  /** Planned finish for the ideal line, independent of the last observed data point. */
  idealEnd: number;
  /** Remaining points at the end of each day, from the sprint's start to its end (or `now`). */
  burndown: Array<{ at: number; remaining: number; scope: number }>;
}

const pts = (p: number | null) => p ?? 0;
const isDone = (t: Timeline, status: string | null) => categoryOf(t, status) === 'done';

function inSprint(state: BoardState, id: number): string[] {
  return Object.entries(state.issues)
    .filter(([, s]) => s.sprints.includes(id))
    .map(([k]) => k);
}

/** Committed vs completed points, scope churn and the burndown line for one sprint. */
export function sprintReport(t: Timeline, sprint: SprintLike, now = t.end): SprintReport {
  const start = sprint.startAt ?? t.start;
  const end = Math.min(sprint.completeAt ?? sprint.endAt ?? now, Math.max(now, start));
  const atStart = stateAt(t, start + 60_000); // the sprint-start bulk move lands within the same minute
  const atEnd = advance(t, atStart, end);
  const startKeys = new Set(inSprint(atStart, sprint.id));
  const endKeys = new Set(inSprint(atEnd, sprint.id));
  const sum = (state: BoardState, keys: Iterable<string>) => [...keys].reduce((n, k) => n + pts(state.issues[k]?.points ?? null), 0);

  const committed = sum(atStart, startKeys);
  const added = sum(atEnd, [...endKeys].filter((k) => !startKeys.has(k)));
  const removed = sum(atStart, [...startKeys].filter((k) => !endKeys.has(k)));
  const doneKeys = [...endKeys].filter((k) => isDone(t, atEnd.issues[k].status));
  const completed = sum(atEnd, doneKeys);
  const carriedOver = sum(atEnd, [...endKeys].filter((k) => !doneKeys.includes(k)));

  const burndown: SprintReport['burndown'] = [];
  let state = atStart;
  for (let at = start; ; at = Math.min(at + DAY_MS, end)) {
    state = advance(t, state, at);
    const keys = inSprint(state, sprint.id);
    burndown.push({
      at,
      scope: sum(state, keys),
      remaining: sum(state, keys.filter((k) => !isDone(t, state.issues[k].status))),
    });
    if (at >= end) break;
  }
  const idealEnd = sprint.endAt ?? sprint.completeAt ?? end;
  return { id: sprint.id, name: sprint.name, committed, added, removed, completed, carriedOver, idealEnd, burndown };
}

/** The sprint whose window contains `at`, else the most recent one that started before it. */
export function sprintAt<S extends SprintLike>(sprints: S[], at: number): S | null {
  const started = sprints.filter((s) => s.startAt !== null && s.startAt <= at);
  const open = started.find((s) => at <= (s.completeAt ?? s.endAt ?? Infinity));
  return open ?? started.sort((a, b) => (b.startAt ?? 0) - (a.startAt ?? 0))[0] ?? null;
}

export interface BlockedIssue {
  key: string;
  blockedBy: string[];
}

/** Issues that are still open and wait on at least one open blocker. */
export function openBlocks(t: Timeline, state: BoardState): BlockedIssue[] {
  const out: BlockedIssue[] = [];
  for (const [key, s] of Object.entries(state.issues)) {
    if (isDone(t, s.status)) continue;
    const open = s.blockedBy.filter((b) => state.issues[b] && !isDone(t, state.issues[b].status));
    if (open.length) out.push({ key, blockedBy: open });
  }
  return out;
}

/** Hours from first move to In Progress (or equivalent) until done, for every issue finished by `at`. */
export function cycleTimes(t: Timeline, at = t.end): Record<string, number> {
  const started: Record<string, number> = {};
  const out: Record<string, number> = {};
  for (const c of t.changes) {
    if (c.at > at || c.kind !== 'status') continue;
    const cat = categoryOf(t, c.to as string | null);
    if (cat === 'indeterminate' && started[c.key] === undefined) started[c.key] = c.at;
    if (cat === 'done' && started[c.key] !== undefined) out[c.key] = (c.at - started[c.key]) / 3_600_000;
  }
  return out;
}

export { emptyState };
