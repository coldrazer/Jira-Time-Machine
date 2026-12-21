import { expect, it } from 'vitest';
import { DAY_MS, finishedAt, sprintReport, sprintStory, startedAt, whatIf } from '../src/engine';
import type { IssueSnap, Timeline } from '../src/engine';

const day = (d: number) => Date.UTC(2026, 10, 1) + d * DAY_MS;
function timeline(deps: Record<string, string[]>, dates: Array<[string, number, number | null]>) {
  const t: Timeline = { start: day(0), end: day(20), changes: [], baseline: {}, issues: {},
    categories: { 'To Do': 'new', Doing: 'indeterminate', Done: 'done' } };
  for (const [key, start, finish] of dates) {
    const snap: IssueSnap = {
      status: 'To Do', assignee: null, priority: null, resolution: null, sprints: [1], points: 1,
      blockedBy: deps[key] ?? [], blocks: Object.keys(deps).filter(k => deps[k].includes(key)),
    };
    t.baseline[key] = snap;
    t.issues[key] = { key, createdAt: day(0), summary: key, type: 'Task', current: { ...snap, status: finish === null ? 'Doing' : 'Done' } };
    const move = (at: number, from: string, to: string) => t.changes.push({
      at: day(at), key, from, to, seq: 0, id: key + to, author: null, kind: 'status',
    });
    move(start, 'To Do', 'Doing');
    if (finish !== null) move(finish, 'Doing', 'Done');
  }
  t.changes.sort((a, b) => a.at - b.at).forEach((c, i) => c.seq = i);
  return t;
}

it('waits for the last prerequisite and shifts the whole duration downstream', () => {
  const t = timeline({ C: ['A', 'B'], D: ['C'] }, [['A', 1, 10], ['B', 1, 9], ['C', 11, 13], ['D', 14, 16]]);
  const { timeline: after } = whatIf(t, { issue: 'A', at: day(3) });
  expect(startedAt(after, 'C')).toBe(day(10));
  expect(finishedAt(after, 'C')! - startedAt(after, 'C')!).toBe(2 * DAY_MS);
  expect(startedAt(after, 'D')! - finishedAt(after, 'C')!).toBe(DAY_MS);
});

it('does not accelerate an issue with an unresolved prerequisite', () => {
  const t = timeline({ C: ['A', 'B'] }, [['A', 1, 10], ['B', 1, null], ['C', 11, 13]]);
  expect(whatIf(t, { issue: 'A', at: day(3) }).moved.map(m => m.key)).toEqual(['A']);
});

it('uses both projected finishes when two branches rejoin, independent of link order', () => {
  const t = timeline({ D: ['B', 'C'], B: ['A'], C: ['A'] }, [['A', 1, 5], ['B', 6, 9], ['C', 6, 10], ['D', 10.5, 12]]);
  t.issues.C.createdAt = day(5);
  const run = () => whatIf(t, { issue: 'A', at: day(2) }).timeline;
  const first = run();
  t.baseline.A.blocks.reverse();
  const second = run();
  expect(startedAt(first, 'D')).toBe(startedAt(second, 'D'));
  expect(finishedAt(first, 'C')).toBe(day(9));
  expect(startedAt(first, 'D')!).toBeGreaterThanOrEqual(day(9));
  expect(startedAt(first, 'D')!).toBeLessThan(day(10.5));
});

it('does not classify an on-pace active sprint as late or extend actuals into the future', () => {
  const t = timeline({}, [['A', 1, 3], ['B', 1, 6], ['C', 1, 9]]);
  const sprint = { id: 1, name: 'Current', startAt: day(0), endAt: day(9), completeAt: null };
  expect(sprintStory(t, sprint, day(3)).offTrackOn).toBeNull();
  const r = sprintReport(t, sprint, day(3));
  expect(r.idealEnd).toBe(day(9));
  expect(r.burndown.at(-1)?.at).toBe(day(3));
  expect(sprintStory(t, { ...sprint, endAt: day(3) }, day(3)).offTrackOn).not.toBeNull();
});

it('ignores a removed prerequisite and a link added after work started', () => {
  const t = timeline({ C: ['A', 'B'] }, [['A', 1, 10], ['B', 1, null], ['C', 11, 13]]);
  const link = { rel: 'blocks' as const, other: 'C' };
  t.changes.push(
    { key: 'B', kind: 'link', from: link, to: null, at: day(2), id: 'remove', seq: 1, author: null },
    { key: 'B', kind: 'link', from: null, to: link, at: day(12), id: 'add', seq: 2, author: null },
  );
  t.changes.sort((a, b) => a.at - b.at);
  const after = whatIf(t, { issue: 'A', at: day(3) }).timeline;
  expect(startedAt(after, 'C')).toBe(day(4));
});
