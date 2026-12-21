// Plain-language answers for the Rovo agent. Pure functions over a timeline, so they are unit tested.
import { openBlocks, sprintAt, sprintReport, SprintLike } from './metrics';
import { categoryOf, changesOn, dayKey, endOfDay, stateAt } from './replay';
import type { Timeline } from './types';
import { compareSprints, finishedAt, whatIf } from './whatif';

const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export interface DaySummary {
  date: string;
  sprint: string | null;
  issues: number;
  byStatus: Record<string, number>;
  blocked: Array<{ issue: string; waitsOn: string[] }>;
  changes: Array<{ issue: string; field: string; to: unknown; by: string | null }>;
}

/** The project as it stood at the end of one day. */
export function projectOnDay(t: Timeline, sprints: SprintLike[], day: string, offsetMinutes = 0): DaySummary {
  const at = endOfDay(day, offsetMinutes);
  const state = stateAt(t, at);
  const byStatus: Record<string, number> = {};
  for (const s of Object.values(state.issues)) byStatus[s.status ?? 'No status'] = (byStatus[s.status ?? 'No status'] ?? 0) + 1;
  return {
    date: day,
    sprint: sprintAt(sprints, at)?.name ?? null,
    issues: Object.keys(state.issues).length,
    byStatus,
    blocked: openBlocks(t, state).map((b) => ({ issue: b.key, waitsOn: b.blockedBy })),
    changes: changesOn(t, day, offsetMinutes).map((c) => ({ issue: c.key, field: c.kind, to: c.to, by: c.author })),
  };
}

export interface SprintStory {
  sprint: string;
  committed: number;
  addedMidSprint: number;
  completed: number;
  carriedOver: number;
  /** First day the remaining work rose above the ideal line by more than 15% of the commitment and stayed above it. */
  offTrackOn: string | null;
  /** What happened on that day and the day before: scope added, and issues waiting on a blocker. */
  reasons: string[];
}

export function sprintStory(t: Timeline, sprint: SprintLike, now = t.end): SprintStory {
  const r = sprintReport(t, sprint, now);
  const pts = r.burndown;
  const t0 = pts[0]?.at ?? 0;
  const t1 = pts.at(-1)?.at ?? t0;
  const ideal = (at: number) => r.committed * (1 - (at - t0) / Math.max(1, t1 - t0));
  const margin = Math.max(1, r.committed * 0.15);
  let offIdx = -1;
  for (let i = 0; i < pts.length; i++) {
    const over = pts[i].remaining > ideal(pts[i].at) + margin;
    if (over && offIdx < 0) offIdx = i;
    if (!over) offIdx = -1;
  }
  const reasons: string[] = [];
  if (offIdx >= 0) {
    const from = offIdx > 0 ? pts[offIdx - 1] : pts[offIdx];
    const to = pts[offIdx];
    if (to.scope > from.scope) reasons.push(`${to.scope - from.scope} points were added to the sprint`);
    const blocked = openBlocks(t, stateAt(t, to.at));
    if (blocked.length) {
      const blockers = [...new Set(blocked.flatMap((b) => b.blockedBy))];
      const keys = blocked.map((b) => b.key);
      const list = keys.length > 1 ? `${keys.slice(0, -1).join(', ')} and ${keys.at(-1)}` : keys[0];
      reasons.push(`${list} ${keys.length > 1 ? 'were' : 'was'} waiting on ${blockers.join(', ')}`);
    }
    if (!reasons.length) reasons.push('work finished more slowly than the ideal line');
  }
  return {
    sprint: r.name,
    committed: r.committed,
    addedMidSprint: r.added,
    completed: r.completed,
    carriedOver: r.carriedOver,
    offTrackOn: offIdx >= 0 ? fmt(pts[offIdx].at) : null,
    reasons,
  };
}

export interface WhatIfSummary {
  issue: string;
  reallyFinished: string | null;
  whatIfFinished: string;
  moved: Array<{ issue: string; before: string | null; after: string | null; reason: string }>;
  noLongerCarried: string[];
  sprints: Array<{ sprint: string; completedBefore: number; completedAfter: number; carriedBefore: number; carriedAfter: number }>;
}

export function whatIfSummary(t: Timeline, sprints: SprintLike[], issue: string, day: string, now = t.end, offsetMinutes = 0): WhatIfSummary {
  if (!t.issues[issue]) throw new Error(`${issue} is not in this project's history`);
  // Finish at mid-afternoon of the chosen day.
  const end = endOfDay(day, offsetMinutes);
  if (!Number.isFinite(end) || dayKey(end, offsetMinutes) !== day || end < t.issues[issue].createdAt)
    throw new Error('Choose a valid day on or after issue creation.');
  const at = Math.max(t.issues[issue].createdAt, end - 8 * 3_600_000);
  const r = whatIf(t, { issue, at }, sprints);
  const done = finishedAt(t, issue);
  const simulated = finishedAt(r.timeline, issue);
  if (simulated === null) throw new Error('Unable to calculate a finish date for this issue.');
  return {
    issue,
    reallyFinished: done === null ? null : dayKey(done, offsetMinutes),
    whatIfFinished: dayKey(simulated, offsetMinutes),
    moved: r.moved.map((m) => ({
      issue: m.key,
      before: m.before === null ? null : dayKey(m.before, offsetMinutes),
      after: m.after === null ? null : dayKey(m.after, offsetMinutes),
      reason: m.reason,
    })),
    noLongerCarried: r.noLongerCarried,
    sprints: compareSprints(t, r.timeline, sprints, now)
      .filter((d) => d.before.completed !== d.after.completed || d.before.carriedOver !== d.after.carriedOver)
      .map((d) => ({
        sprint: d.name,
        completedBefore: d.before.completed,
        completedAfter: d.after.completed,
        carriedBefore: d.before.carriedOver,
        carriedAfter: d.after.carriedOver,
      })),
  };
}

/** Sprints by name, case-insensitive, or the one running at `now`. */
export function findSprint<S extends SprintLike>(sprints: S[], name: string | undefined, now: number): S | null {
  if (name) {
    const n = name.trim().toLowerCase();
    return sprints.find((s) => s.name.toLowerCase() === n) ?? sprints.find((s) => s.name.toLowerCase().includes(n)) ?? null;
  }
  return sprintAt(sprints, now);
}

export const isDoneIn = (t: Timeline, status: string | null) => categoryOf(t, status) === 'done';
