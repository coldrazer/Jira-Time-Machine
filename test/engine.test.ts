import { describe, expect, it } from 'vitest';
import {
  advance, buildTimeline, categoryOf, changesOn, dailySnapshots, dayKey, emptyState, parseChanges, stateAt,
} from '../src/engine';
import type { RawEvent } from '../src/engine';
import { buildSample, SAMPLE_FIELDS, sampleSprintBase } from '../src/engine/sample';

const sample = buildSample();
const S = (n: number) => sampleSprintBase('TMDEMO') + n;
const t = buildTimeline(sample.issues, sample.events, SAMPLE_FIELDS);
const DAY0 = Date.parse('2026-11-02T16:00:00Z');
const day = (d: number) => DAY0 + Math.round(d * 86_400_000);
const strip = (c: any) => {
  const { statusCategory, ...rest } = c;
  return rest;
};

describe('sample project', () => {
  it('has four sprints of history and 36 issues', () => {
    expect(sample.issues).toHaveLength(36);
    expect(sample.sprints.map((s) => s.name)).toEqual(['Sprint 1', 'Sprint 2', 'Sprint 3', 'Sprint 4']);
    expect(t.changes.length).toBeGreaterThan(100);
  });
});

describe('baseline', () => {
  it('works back to each issue as it was created', () => {
    for (const key of Object.keys(t.baseline)) {
      const b = t.baseline[key];
      expect(b.status).toBe('To Do');
      expect(b.resolution).toBeNull();
      expect(b.sprints).toEqual([]);
      expect(b.blocks).toEqual([]);
      expect(b.blockedBy).toEqual([]);
      expect(b.priority).toBe('Medium');
    }
    expect(t.baseline['TMDEMO-13'].points).toBe(3);
    expect(t.baseline['TMDEMO-12'].assignee).toBe('Ben Okafor');
  });

  it('replays forward to exactly the current state of every issue', () => {
    const end = stateAt(t, t.end);
    for (const issue of sample.issues) expect(end.issues[issue.key]).toEqual(strip(issue.current));
  });
});

describe('stateAt', () => {
  it('only includes issues that exist yet', () => {
    const s = stateAt(t, day(17.9));
    expect(s.issues['TMDEMO-18']).toBeDefined();
    expect(s.issues['TMDEMO-19']).toBeUndefined();
    expect(stateAt(t, day(18.05)).issues['TMDEMO-19']).toBeDefined();
  });

  it('tracks the blocker through priority change, reassignment and done', () => {
    const before = stateAt(t, day(18)).issues['TMDEMO-12'];
    expect(before).toMatchObject({ status: 'In Progress', assignee: 'Ben Okafor', priority: 'Medium' });
    expect(before.blocks).toEqual(['TMDEMO-15', 'TMDEMO-16', 'TMDEMO-17']);
    expect(stateAt(t, day(18.2)).issues['TMDEMO-12'].priority).toBe('High');
    expect(stateAt(t, day(19.5)).issues['TMDEMO-12'].assignee).toBe('Chloe Park');
    expect(stateAt(t, day(22.2)).issues['TMDEMO-12']).toMatchObject({ status: 'Done', resolution: 'Done' });
  });

  it('shows carry-over and a reopened issue', () => {
    expect(stateAt(t, day(28.1)).issues['TMDEMO-21'].sprints).toEqual([S(2), S(3)]);
    expect(stateAt(t, day(32)).issues['TMDEMO-25'].status).toBe('Done');
    expect(stateAt(t, day(34)).issues['TMDEMO-25']).toMatchObject({ status: 'In Progress', resolution: null });
  });

  it('gives the same answer replaying from a snapshot as from scratch', () => {
    for (const [a, b] of [[5, 19.3], [14, 14], [20.1, 44.7], [0, 50]]) {
      const stepped = advance(t, stateAt(t, day(a)), day(b));
      expect(stepped).toEqual(stateAt(t, day(b)));
    }
  });
});

describe('daily snapshots', () => {
  it('covers every day once and ends on the current state', () => {
    const snaps = dailySnapshots(t);
    const days = snaps.map((s) => s.day);
    expect(new Set(days).size).toBe(days.length);
    expect(days[0]).toBe(dayKey(t.start));
    expect(snaps.at(-1)!.state.issues).toEqual(stateAt(t, t.end).issues);
  });

  it('lists a day\'s changes for the event feed', () => {
    const feed = changesOn(t, dayKey(day(22.1)));
    expect(feed.some((c) => c.key === 'TMDEMO-12' && c.kind === 'status' && c.to === 'Done')).toBe(true);
  });
});

describe('parseChanges', () => {
  const base = { fieldId: null, fromVal: null, fromStr: null, toVal: null, toStr: null, author: null };
  const ev = (o: Partial<RawEvent>): RawEvent => ({ id: 'x', issueKey: 'A-1', at: 1, historyId: 1, itemIdx: 0, field: 'status', ...base, ...o });

  it('orders same-instant changes by history id then item', () => {
    const out = parseChanges(
      [ev({ id: 'b', historyId: 2, toStr: 'Done' }), ev({ id: 'a', historyId: 1, itemIdx: 1, toStr: 'In Progress' }), ev({ id: 'c', historyId: 1, itemIdx: 0, toStr: 'To Do' })],
      SAMPLE_FIELDS,
      new Set(['A-1']),
    );
    expect(out.map((c) => c.id)).toEqual(['c', 'a', 'b']);
  });

  it('reads link removals and ignores untracked fields and unknown issues', () => {
    const out = parseChanges(
      [
        ev({ field: 'Link', fieldId: 'issuelinks', fromVal: 'A-2', fromStr: 'This issue blocks A-2' }),
        ev({ field: 'Link', fieldId: 'issuelinks', toVal: 'A-3', toStr: 'This issue relates to A-3' }),
        ev({ field: 'description', toStr: 'hello' }),
        ev({ issueKey: 'B-9' }),
      ],
      SAMPLE_FIELDS,
      new Set(['A-1']),
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ kind: 'link', from: { rel: 'blocks', other: 'A-2' }, to: null });
  });

  it('parses sprint id lists and numeric points', () => {
    const [s, p] = parseChanges(
      [
        ev({ field: 'Sprint', fieldId: 'customfield_10020', fromVal: '101', toVal: '101, 102' }),
        ev({ field: 'Story point estimate', fieldId: 'customfield_10016', historyId: 2, fromStr: '3', toStr: '' }),
      ],
      SAMPLE_FIELDS,
      new Set(['A-1']),
    );
    expect(s).toMatchObject({ kind: 'sprint', from: [101], to: [101, 102] });
    expect(p).toMatchObject({ kind: 'points', from: 3, to: null });
  });
});

describe('categoryOf', () => {
  it('uses known categories and guesses the rest', () => {
    expect(categoryOf(t, 'In Review')).toBe('indeterminate');
    expect(categoryOf(t, 'Closed')).toBe('done');
    expect(categoryOf(t, 'Backlog')).toBe('new');
    expect(emptyState().cursor).toBe(0);
  });
});
