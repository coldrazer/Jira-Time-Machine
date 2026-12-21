import { describe, expect, it } from 'vitest';
import { buildTimeline, packTimeline, stateAt, unpackTimeline } from '../src/engine';
import type { IssueMeta, RawEvent } from '../src/engine';
import { buildSample, SAMPLE_FIELDS } from '../src/engine/sample';

const raw = (o: Partial<RawEvent>): RawEvent => ({
  id: `${o.historyId ?? 1}:${o.itemIdx ?? 0}`, issueKey: 'A-1', at: 1000, historyId: 1, itemIdx: 0, field: 'status', fieldId: 'status',
  fromVal: null, fromStr: null, toVal: null, toStr: null, author: null, ...o,
});
const issue = (key: string, createdAt: number, current: Partial<IssueMeta['current']>): IssueMeta => ({
  key, createdAt, type: 'Story', summary: key,
  current: { status: 'To Do', assignee: null, priority: 'Medium', resolution: null, sprints: [], points: null, blocks: [], blockedBy: [], statusCategory: 'new', ...current },
});

describe('packTimeline', () => {
  it('round-trips the sample timeline exactly and is much smaller', () => {
    const s = buildSample();
    const t = buildTimeline(s.issues, s.events, SAMPLE_FIELDS);
    const packed = packTimeline(t);
    const back = unpackTimeline(JSON.parse(JSON.stringify(packed)));
    expect(back).toEqual(JSON.parse(JSON.stringify(t)));
    expect(JSON.stringify(packed).length).toBeLessThan(JSON.stringify(t).length * 0.8);
  });
});

describe('replay edge cases', () => {
  it('undoes a removed blocker link to find the baseline, then removes it again on replay', () => {
    const t = buildTimeline(
      [issue('A-1', 0, { blocks: [] }), issue('A-2', 0, { blockedBy: [] })],
      [
        raw({ issueKey: 'A-1', field: 'Link', fieldId: 'issuelinks', at: 100, historyId: 1, toVal: 'A-2', toStr: 'This issue blocks A-2' }),
        raw({ issueKey: 'A-1', field: 'Link', fieldId: 'issuelinks', at: 200, historyId: 2, fromVal: 'A-2', fromStr: 'This issue blocks A-2' }),
      ],
      SAMPLE_FIELDS,
    );
    expect(t.baseline['A-1'].blocks).toEqual([]);
    expect(stateAt(t, 150).issues['A-1'].blocks).toEqual(['A-2']);
    expect(stateAt(t, 250).issues['A-1'].blocks).toEqual([]);
  });

  it('applies changes logged a moment before the issue says it was created', () => {
    const t = buildTimeline(
      [issue('A-1', 500, { status: 'In Progress', statusCategory: 'indeterminate' })],
      [raw({ at: 499, fromStr: 'To Do', toStr: 'In Progress' })],
      SAMPLE_FIELDS,
    );
    expect(stateAt(t, 499).issues['A-1'].status).toBe('In Progress');
  });

  it('handles a cleared estimate and an unassigned issue', () => {
    const t = buildTimeline(
      [issue('A-1', 0, { points: null, assignee: null })],
      [
        raw({ field: 'Story point estimate', fieldId: 'customfield_10016', at: 10, fromStr: '5', toStr: '' }),
        raw({ field: 'assignee', fieldId: 'assignee', at: 20, historyId: 2, fromStr: 'Ana Ruiz', toStr: null }),
      ],
      SAMPLE_FIELDS,
    );
    expect(t.baseline['A-1']).toMatchObject({ points: 5, assignee: 'Ana Ruiz' });
    expect(stateAt(t, 30).issues['A-1']).toMatchObject({ points: null, assignee: null });
  });

  it('copes with a project that has no changes at all', () => {
    const t = buildTimeline([issue('A-1', 50, {})], [], SAMPLE_FIELDS);
    expect(t.start).toBe(50);
    expect(Object.keys(stateAt(t, 60).issues)).toEqual(['A-1']);
  });

  it('copes with an empty project', () => {
    const t = buildTimeline([], [], SAMPLE_FIELDS);
    expect(t.changes).toEqual([]);
    expect(stateAt(t, 0).issues).toEqual({});
  });
});

it('bounds a large history without spreading arguments', () => {
  const events = Array.from({ length: 150_000 }, (_, n) => raw({ at: n + 10, historyId: n }));
  const t = buildTimeline([issue('A-1', 1, {})], events, SAMPLE_FIELDS);
  expect([t.start, t.end, t.changes.length]).toEqual([1, 150009, 150000]);
});

it('uses Jira status IDs for historical labels and avoids guessing retired categories', () => {
  const t = buildTimeline([issue('A-1', 1, {})], [
    raw({ fromVal: '21', fromStr: 'Terminé', toVal: '33', toStr: 'Incomplete' }),
  ], { ...SAMPLE_FIELDS, statusCategories: { '21': 'done' } });
  expect(t.categories['Terminé']).toBe('done');
  expect(t.categories.Incomplete).toBe('unknown');
});
