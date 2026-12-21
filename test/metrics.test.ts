import { describe, expect, it } from 'vitest';
import { buildTimeline, cycleTimes, openBlocks, sprintAt, sprintReport, stateAt } from '../src/engine';
import { buildSample, SAMPLE_FIELDS } from '../src/engine/sample';

const sample = buildSample();
const t = buildTimeline(sample.issues, sample.events, SAMPLE_FIELDS);
const [s1, s2, s3, s4] = sample.sprints;
const DAY0 = Date.parse('2026-11-02T16:00:00Z');
const day = (d: number) => DAY0 + Math.round(d * 86_400_000);

describe('sprintReport', () => {
  it('sprint 1 finishes everything it committed', () => {
    const r = sprintReport(t, s1);
    expect(r.committed).toBe(24);
    expect(r.completed).toBe(24);
    expect(r.added).toBe(0);
    expect(r.carriedOver).toBe(0);
    expect(r.burndown[0].remaining).toBe(24);
    expect(r.burndown.at(-1)!.remaining).toBe(0);
  });

  it('sprint 2 shows the mid-sprint scope creep and carry-over', () => {
    const r = sprintReport(t, s2);
    expect(r.committed).toBe(36); // ten issues at the start, before TMDEMO-13 was re-estimated from 3 to 5
    expect(r.added).toBe(14); // 3+2+8+1 added on day 18
    expect(r.carriedOver).toBe(17); // TMDEMO-16, 17, 21, 22
    expect(r.completed).toBe(r.committed + 2 + r.added - r.carriedOver); // +2 from the re-estimate
    const scopes = r.burndown.map((p) => p.scope);
    expect(Math.max(...scopes)).toBeGreaterThan(scopes[0]);
  });

  it('the active sprint stops at now', () => {
    const now = day(48);
    const r = sprintReport(t, s4, now);
    expect(r.burndown.at(-1)!.at).toBe(now);
    expect(r.burndown.at(-1)!.remaining).toBeGreaterThan(0);
  });
});

describe('sprintAt', () => {
  it('finds the sprint running at a time, else the latest before it', () => {
    expect(sprintAt(sample.sprints, day(20))?.name).toBe('Sprint 2');
    expect(sprintAt(sample.sprints, day(26.5))?.name).toBe('Sprint 2');
    expect(sprintAt(sample.sprints, day(30))?.name).toBe(s3.name);
    expect(sprintAt(sample.sprints, day(-1))).toBeNull();
  });
});

describe('openBlocks', () => {
  it('lists the three issues waiting on the token blocker until it is done', () => {
    expect(openBlocks(t, stateAt(t, day(20))).map((b) => b.key).sort()).toEqual(['TMDEMO-15', 'TMDEMO-16', 'TMDEMO-17']);
    expect(openBlocks(t, stateAt(t, day(22.2)))).toEqual([]);
  });
});

describe('cycleTimes', () => {
  it('measures the blocker at about 7.6 days', () => {
    expect(cycleTimes(t)['TMDEMO-12'] / 24).toBeCloseTo(7.6, 1);
  });
});
