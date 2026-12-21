import { expect, it, vi } from 'vitest';
import { buildSample } from '../src/engine/sample';
import { buildTimeline } from '../src/engine';
import { downloadTimeline } from '../src/engine/download';
import { timelinePage } from '../src/store';

const mocks = vi.hoisted(() => ({ query: vi.fn(), job: vi.fn(), visible: vi.fn() }));
vi.mock('../src/db/sql', () => ({ query: mocks.query, num: Number }));
vi.mock('../src/job', () => ({ getJob: mocks.job }));
vi.mock('../src/access', () => ({ visibleHistory: mocks.visible }));

const s = buildSample();
function setup(count: number) {
  const raw = Array.from({ length: count }, (_, i) => ({
    ...s.events[i % s.events.length], id: String(i), historyId: i, author: '世界'.repeat(90) + i,
  })).sort((a, b) => a.at - b.at || a.historyId - b.historyId);
  mocks.job.mockResolvedValue({ published_id: 'build', published_fields: JSON.stringify(s.fields) });
  mocks.visible.mockImplementation((_, events) => ({ issues: s.issues, events }));
  mocks.query.mockImplementation((sql: string) => {
    if (!sql.includes('tm_build_event')) return [];
    const offset = Number(sql.match(/OFFSET (\d+)/)?.[1]);
    return raw.slice(offset, offset + 500).map(e => ({
      id: e.id, issue_key: e.issueKey, at: e.at, history_id: e.historyId, item_idx: e.itemIdx, field: e.field,
      field_id: e.fieldId, from_val: e.fromVal, from_str: e.fromStr, to_val: e.toVal, to_str: e.toStr, author: e.author,
    }));
  });
  return raw;
}

it('reassembles large UTF-8 histories across bounded responses without losing order or baseline', async () => {
  const raw = setup(12001);
  let pages = 0;
  const result = await downloadTimeline(async cursor => {
    const page = await timelinePage('P', cursor);
    expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThanOrEqual(4_000_000);
    pages++;
    return JSON.parse(JSON.stringify(page));
  });
  expect(pages).toBeGreaterThan(2);
  expect(result.timeline).toEqual(buildTimeline(s.issues, raw, s.fields));
});

it('refuses to join pages across rebuilds or a visibility change', async () => {
  setup(12001);
  const first = await timelinePage('P');
  expect(first.next).toBeTruthy();
  mocks.visible.mockImplementationOnce((_, events) => ({ issues: s.issues.slice(1), events }));
  await expect(timelinePage('P', first.next!)).rejects.toThrow(/changed/i);
  mocks.job.mockResolvedValue({ published_id: 'other', published_fields: JSON.stringify(s.fields) });
  await expect(timelinePage('P', first.next!)).rejects.toThrow(/changed/i);
});

it('rejects malformed cursors before querying SQL', async () => {
  setup(0);
  mocks.query.mockClear();
  await expect(timelinePage('P', { offset: -1, issueOffset: 0, revision: 'bad' })).rejects.toThrow(/cursor/i);
  expect(mocks.query).not.toHaveBeenCalled();
});

it('continues beyond an entirely filtered window and keeps only visible changes', async () => {
  const raw = setup(10002);
  mocks.visible.mockImplementationOnce(() => ({ issues: s.issues, events: [] }));
  const result = await downloadTimeline(cursor => timelinePage('P', cursor));
  expect(result.timeline).toEqual(buildTimeline(s.issues, raw.slice(10000), s.fields));
});

it('splits oversized issue metadata even with no changelog events', async () => {
  setup(0);
  const issues = Array.from({ length: 3000 }, (_, i) => ({
    ...s.issues[0], key: 'P-' + i, summary: '界'.repeat(512),
  }));
  mocks.visible.mockImplementation(() => ({ issues, events: [] }));
  const result = await downloadTimeline(async cursor => {
    const page = await timelinePage('P', cursor);
    expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThanOrEqual(4_000_000);
    return page;
  });
  expect(Object.keys(result.timeline.issues)).toEqual(issues.map(i => i.key));
});
