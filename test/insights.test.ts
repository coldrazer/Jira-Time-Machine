import { describe, expect, it } from 'vitest';
import { buildTimeline, findSprint, projectOnDay, sprintStory, whatIfSummary } from '../src/engine';
import { buildSample } from '../src/engine/sample';

const sample = buildSample();
const t = buildTimeline(sample.issues, sample.events, sample.fields);
const now = Date.parse('2026-12-20T20:00:00Z');

describe('projectOnDay', () => {
  it('describes Nov 20 with the three issues waiting on the blocker', () => {
    const d = projectOnDay(t, sample.sprints, '2026-11-20');
    expect(d.sprint).toBe('Sprint 2');
    expect(d.blocked.map((b) => b.issue).sort()).toEqual(['TMDEMO-15', 'TMDEMO-16', 'TMDEMO-17']);
    expect(d.blocked[0].waitsOn).toEqual(['TMDEMO-12']);
    expect(d.changes.some((c) => c.issue === 'TMDEMO-12' && c.field === 'assignee')).toBe(false);
  });
});

describe('sprintStory', () => {
  it('finds when Sprint 2 went off track and why', () => {
    const s = sprintStory(t, sample.sprints[1], now);
    expect(s.offTrackOn).not.toBeNull();
    expect(s.reasons.join(' ')).toMatch(/added to the sprint|waiting on TMDEMO-12/);
    expect(s.addedMidSprint).toBe(14);
  });

  it('reports Sprint 1 as on track', () => {
    expect(sprintStory(t, sample.sprints[0], now).offTrackOn).toBeNull();
  });
});

describe('whatIfSummary', () => {
  it('summarises the blocker what-if in dates', () => {
    const w = whatIfSummary(t, sample.sprints, 'TMDEMO-12', '2026-11-19', now);
    expect(w.reallyFinished).toBe('2026-11-24');
    expect(w.moved.map((m) => m.issue)).toEqual(['TMDEMO-12', 'TMDEMO-15', 'TMDEMO-16']);
    expect(w.sprints.find((s) => s.sprint === 'Sprint 2')).toMatchObject({ completedBefore: 35, completedAfter: 38 });
  });

  it('refuses an issue outside the project', () => {
    expect(() => whatIfSummary(t, sample.sprints, 'OTHER-1', '2026-11-19', now)).toThrow(/not in this project/);
  });
});

describe('findSprint', () => {
  it('matches by name or falls back to the running sprint', () => {
    expect(findSprint(sample.sprints, 'sprint 3', now)?.name).toBe('Sprint 3');
    expect(findSprint(sample.sprints, undefined, now)?.name).toBe('Sprint 4');
  });
});

it('rejects invalid and postponed agent finish dates', () => {
  expect(() => whatIfSummary(t, sample.sprints, 'TMDEMO-12', '2026-11-29')).toThrow('earlier');
  expect(() => whatIfSummary(t, sample.sprints, 'TMDEMO-12', '2026-02-30')).toThrow('valid');
});
