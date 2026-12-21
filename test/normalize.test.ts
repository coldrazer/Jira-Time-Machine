import { describe, expect, it } from 'vitest';
import { chunk, currentState, findFieldIds, historiesToRows, searchFieldList, sprintRow } from '../src/ingest/normalize';

describe('findFieldIds', () => {
  it('finds the sprint field by schema and story points by name', () => {
    const map = findFieldIds([
      { id: 'customfield_10020', name: 'Sprint', schema: { custom: 'com.pyxis.greenhopper.jira:gh-sprint' } },
      { id: 'customfield_10016', name: 'Story point estimate' },
      { id: 'customfield_10028', name: 'Story Points' },
      { id: 'summary', name: 'Summary' },
    ]);
    expect(map).toEqual({ sprint: 'customfield_10020', points: ['customfield_10016', 'customfield_10028'] });
    expect(searchFieldList(map)).toContain('customfield_10020');
  });

  it('copes with a site that has no sprint or points field', () => {
    expect(findFieldIds([{ id: 'summary', name: 'Summary' }])).toEqual({ sprint: null, points: [] });
  });
});

describe('currentState', () => {
  const map = { sprint: 'cf_sprint', points: ['cf_a', 'cf_b'] };

  it('reads tracked fields and blocker links in both directions', () => {
    const state = currentState(
      {
        status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
        assignee: { displayName: 'Ana' },
        priority: { name: 'High' },
        resolution: null,
        cf_sprint: [{ id: 3 }, { id: 4 }],
        cf_a: null,
        cf_b: 5,
        issuelinks: [
          { type: { name: 'Blocks' }, outwardIssue: { key: 'TM-9' } },
          { type: { name: 'Blocks' }, inwardIssue: { key: 'TM-2' } },
          { type: { name: 'Relates' }, outwardIssue: { key: 'TM-7' } },
        ],
      },
      map,
    );
    expect(state).toEqual({
      status: 'In Progress',
      statusCategory: 'indeterminate',
      assignee: 'Ana',
      priority: 'High',
      resolution: null,
      sprints: [3, 4],
      points: 5,
      blocks: ['TM-9'],
      blockedBy: ['TM-2'],
    });
  });

  it('treats missing fields as empty', () => {
    expect(currentState({}, map)).toMatchObject({ status: null, sprints: [], points: null, blocks: [], blockedBy: [] });
  });
});

describe('historiesToRows', () => {
  it('emits one row per item with a stable id and shared timestamp', () => {
    const rows = historiesToRows('TM', 'TM-1', [
      {
        id: '10500',
        created: '2026-11-03T09:15:00.000+0000',
        author: { displayName: 'Ana' },
        items: [
          { field: 'status', fieldId: 'status', from: '1', fromString: 'To Do', to: '3', toString: 'In Progress' },
          { field: 'assignee', fieldId: 'assignee', from: null, fromString: null, to: 'abc', toString: 'Ana' },
        ],
      },
      { id: '10501', created: 'not a date', items: [{ field: 'status', toString: null }] },
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0].slice(0, 7)).toEqual(['10500:0', 'TM', 'TM-1', Date.parse('2026-11-03T09:15:00Z'), 10500, 0, 'status']);
    expect(rows[1][0]).toBe('10500:1');
    expect(rows[1][3]).toBe(rows[0][3]);
  });

  it('clips long text so a batch stays under the SQL request limit', () => {
    const long = 'x'.repeat(5000);
    const [row] = historiesToRows('TM', 'TM-1', [
      { id: '1', created: '2026-11-03T09:15:00Z', items: [{ field: 'status', fromString: long, toString: long }] },
    ]);
    expect((row[9] as string).length).toBe(500);
  });
});

describe('sprintRow and chunk', () => {
  it('maps sprint dates to epoch ms and keeps open dates null', () => {
    expect(sprintRow('TM', 7, { id: 3, name: 'Sprint 3', state: 'active', startDate: '2026-11-02T00:00:00Z' })).toEqual([
      3, 'TM', 7, 'Sprint 3', 'active', Date.parse('2026-11-02T00:00:00Z'), null, null,
    ]);
  });

  it('splits into fixed-size batches', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});

it('discards unrelated fields before storage and keeps original change indices', () => {
  const rows = historiesToRows('A', 'A-1', [{
    id: '3', created: '2026-01-01T00:00:00Z', items: [
      { field: 'description', toString: 'private' },
      { field: 'Status', fieldId: 'customfield_99', fromString: 'private', toString: null },
      { field: 'Points', fieldId: 'customfield_1', toString: '5' },
    ],
  }], { sprint: null, points: ['customfield_1'] });
  expect(rows.map(row => row[0])).toEqual(['3:2']);
  expect(JSON.stringify(rows)).not.toContain('private');
});

it.each([1492070429, 1492070429000, '1492070429', '1492070429000', '2017-04-13T08:00:29Z'])(
  'normalizes Jira timestamp %s to milliseconds', (created) => {
    const rows = historiesToRows('TM', 'TM-1', [{
      id: '1', created, items: [{ field: 'status', toString: 'Done' }],
    }]);
    expect(rows.map(row => row[3])).toEqual([1492070429000]);
  },
);
