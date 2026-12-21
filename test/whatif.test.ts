import { describe, expect, it } from 'vitest';
import { blockerCandidates, buildTimeline, compareSprints, finishedAt, startedAt, stateAt, whatIf } from '../src/engine';
import { buildSample, SAMPLE_FIELDS } from '../src/engine/sample';

const sample = buildSample();
const t = buildTimeline(sample.issues, sample.events, SAMPLE_FIELDS);
const DAY0 = Date.parse('2026-11-02T16:00:00Z');
const day = (d: number) => DAY0 + Math.round(d * 86_400_000);
const asDay = (ms: number | null) => (ms === null ? null : Math.round(((ms - DAY0) / 86_400_000) * 10) / 10);

describe('whatIf: the token blocker closes on day 17 instead of day 22.1', () => {
  const r = whatIf(t, { issue: 'TMDEMO-12', at: day(17) }, sample.sprints);

  it('finishes the blocker on the new day and keeps its earlier history', () => {
    expect(asDay(finishedAt(r.timeline, 'TMDEMO-12'))).toBe(17);
    expect(startedAt(r.timeline, 'TMDEMO-12')).toBe(day(14.5));
    expect(stateAt(r.timeline, day(17.01)).issues['TMDEMO-12'].status).toBe('Done');
  });

  it('pulls the two issues that were waiting on it forward by the same 5.1 days', () => {
    const m = Object.fromEntries(r.moved.map((x) => [x.key, x]));
    expect(asDay(m['TMDEMO-15'].after)).toBe(19.1);
    expect(asDay(m['TMDEMO-16'].after)).toBe(23.2);
    expect(m['TMDEMO-15'].reason).toBe('waited on TMDEMO-12');
  });

  it('leaves the issue that only started after the next sprint began', () => {
    expect(r.moved.map((x) => x.key)).not.toContain('TMDEMO-17');
    expect(finishedAt(r.timeline, 'TMDEMO-17')).toBe(finishedAt(t, 'TMDEMO-17'));
  });

  it('stops carrying TMDEMO-16 into sprint 3 and credits sprint 2', () => {
    expect(r.noLongerCarried).toEqual(['TMDEMO-16']);
    const [, s2] = compareSprints(t, r.timeline, sample.sprints, day(48));
    expect(s2.after.completed - s2.before.completed).toBe(3);
    expect(s2.after.carriedOver).toBe(s2.before.carriedOver - 3);
  });

  it('does not change the original timeline', () => {
    expect(asDay(finishedAt(t, 'TMDEMO-12'))).toBe(22.1);
    expect(t.changes.every((c, i) => c.seq === i)).toBe(true);
  });
});

describe('whatIf: an issue that never finished', () => {
  it('adds a done move on the chosen day', () => {
    const r = whatIf(t, { issue: 'TMDEMO-31', at: day(46) }, sample.sprints);
    expect(asDay(finishedAt(r.timeline, 'TMDEMO-31'))).toBe(46);
    expect(stateAt(r.timeline, day(47)).issues['TMDEMO-31']).toMatchObject({ status: 'Done', resolution: 'Done' });
  });
});

describe('blockerCandidates', () => {
  it('finds the issue that blocked others', () => {
    expect(blockerCandidates(t)).toEqual(['TMDEMO-12']);
  });
});

it('rejects postponement instead of shifting dependents without the blocker', () => {
  expect(() => whatIf(t, { issue: 'TMDEMO-12', at: day(27) }, sample.sprints)).toThrow('earlier');
});
