/**
 * A generated sample project for demos and tests. Jira's API can't backdate changelog entries,
 * so a project seeded today has no history; this builds four sprints of realistic history instead.
 * The app labels it as sample data wherever it is shown.
 *
 * Story: sprint 1 runs clean; in sprint 2 an API blocker stalls three issues and scope is added mid-sprint;
 * sprint 3 absorbs the carry-over and one issue is reopened; sprint 4 is in progress.
 */
import type { FieldIds, IssueMeta, IssueSnap, RawEvent } from './types';

export const SAMPLE_PREFIX = 'TMDEMO';
export const SAMPLE_FIELDS: FieldIds = { sprint: 'customfield_10020', points: ['customfield_10016'] };
const DAY0 = Date.parse('2026-11-02T16:00:00Z'); // Monday 8 AM Pacific
const at = (day: number) => DAY0 + Math.round(day * 86_400_000);

export interface SampleSprint {
  id: number;
  name: string;
  state: 'closed' | 'active';
  startAt: number;
  endAt: number;
  completeAt: number | null;
}

function sampleSprints(base: number): SampleSprint[] {
  return [
    { id: base + 1, name: 'Sprint 1', state: 'closed', startAt: at(0), endAt: at(11.4), completeAt: at(11.4) },
    { id: base + 2, name: 'Sprint 2', state: 'closed', startAt: at(14), endAt: at(25.4), completeAt: at(25.4) },
    { id: base + 3, name: 'Sprint 3', state: 'closed', startAt: at(28), endAt: at(39.4), completeAt: at(39.4) },
    { id: base + 4, name: 'Sprint 4', state: 'active', startAt: at(42), endAt: at(53.4), completeAt: null },
  ];
}

/** Sample sprint ids live far above real Jira sprint ids, offset per project so two samples never collide. */
export function sampleSprintBase(prefix: string): number {
  let h = 0;
  for (const ch of prefix) h = (h * 31 + ch.charCodeAt(0)) % 100_000;
  return 900_000_000 + h * 10;
}

const STATUS_CATEGORY: Record<string, string> = {
  'To Do': 'new',
  'In Progress': 'indeterminate',
  'In Review': 'indeterminate',
  Done: 'done',
};

type Item = Omit<RawEvent, 'id' | 'issueKey' | 'at' | 'historyId' | 'itemIdx' | 'author'>;

class Sim {
  constructor(private readonly ns: string, private readonly sprintBase: number) {}
  issues = new Map<string, { meta: Omit<IssueMeta, 'current'>; s: IssueSnap }>();
  events: RawEvent[] = [];
  private historyId = 20000;

  create(key: string, day: number, summary: string, type: string, points: number, assignee: string | null) {
    this.issues.set(key, {
      meta: { key, createdAt: at(day), type, summary },
      s: { status: 'To Do', assignee, priority: 'Medium', resolution: null, sprints: [], points, blocks: [], blockedBy: [] },
    });
  }

  private emit(key: string, day: number, author: string, items: Item[]) {
    const historyId = this.historyId++;
    items.forEach((it, itemIdx) =>
      this.events.push({ id: `sample:${this.ns}:${historyId}:${itemIdx}`, issueKey: key, at: at(day), historyId, itemIdx, author, ...it }),
    );
  }

  private get(key: string) {
    const i = this.issues.get(key);
    if (!i) throw new Error(`unknown sample issue ${key}`);
    return i.s;
  }

  move(key: string, day: number, to: string, who = 'Ana Ruiz') {
    const s = this.get(key);
    const items: Item[] = [{ field: 'status', fieldId: 'status', fromVal: null, fromStr: s.status, toVal: null, toStr: to }];
    const resolution = to === 'Done' ? 'Done' : null;
    if (resolution !== s.resolution) {
      items.push({ field: 'resolution', fieldId: 'resolution', fromVal: null, fromStr: s.resolution, toVal: null, toStr: resolution });
      s.resolution = resolution;
    }
    s.status = to;
    this.emit(key, day, who, items);
  }

  assign(key: string, day: number, to: string) {
    const s = this.get(key);
    this.emit(key, day, 'Ana Ruiz', [
      { field: 'assignee', fieldId: 'assignee', fromVal: null, fromStr: s.assignee, toVal: null, toStr: to },
    ]);
    s.assignee = to;
  }

  sprint(key: string, day: number, sprints: number[]) {
    const s = this.get(key);
    this.emit(key, day, 'Ana Ruiz', [
      {
        field: 'Sprint',
        fieldId: SAMPLE_FIELDS.sprint,
        fromVal: s.sprints.join(', ') || null,
        fromStr: s.sprints.map((id) => `Sprint ${id - this.sprintBase}`).join(', ') || null,
        toVal: sprints.join(', '),
        toStr: sprints.map((id) => `Sprint ${id - this.sprintBase}`).join(', '),
      },
    ]);
    s.sprints = [...sprints];
  }

  points(key: string, day: number, to: number) {
    const s = this.get(key);
    this.emit(key, day, 'Ben Okafor', [
      { field: 'Story point estimate', fieldId: SAMPLE_FIELDS.points[0], fromVal: null, fromStr: String(s.points), toVal: null, toStr: String(to) },
    ]);
    s.points = to;
  }

  priority(key: string, day: number, to: string) {
    const s = this.get(key);
    this.emit(key, day, 'Ana Ruiz', [{ field: 'priority', fieldId: 'priority', fromVal: null, fromStr: s.priority, toVal: null, toStr: to }]);
    s.priority = to;
  }

  block(blocker: string, blocked: string, day: number) {
    this.emit(blocker, day, 'Chloe Park', [
      { field: 'Link', fieldId: 'issuelinks', fromVal: null, fromStr: null, toVal: blocked, toStr: `This issue blocks ${blocked}` },
    ]);
    this.emit(blocked, day, 'Chloe Park', [
      { field: 'Link', fieldId: 'issuelinks', fromVal: null, fromStr: null, toVal: blocker, toStr: `This issue is blocked by ${blocker}` },
    ]);
    this.get(blocker).blocks.push(blocked);
    this.get(blocked).blockedBy.push(blocker);
  }

  /** In Progress, then In Review, then Done, each on its own day. */
  flow(key: string, start: number, review: number | null, done: number | null) {
    const who = this.get(key).assignee ?? 'Ana Ruiz';
    this.move(key, start, 'In Progress', who);
    if (review !== null) this.move(key, review, 'In Review', who);
    if (done !== null) this.move(key, done, 'Done', who);
  }
}

export interface SampleProject {
  projectKey: string;
  fields: FieldIds;
  issues: IssueMeta[];
  events: RawEvent[];
  sprints: SampleSprint[];
}

/** `prefix` becomes the sample's issue key prefix (for example "KANDEMO"), so samples never collide with real keys. */
export function buildSample(prefix = SAMPLE_PREFIX): SampleProject {
  const base = sampleSprintBase(prefix);
  const sim = new Sim(prefix, base);
  const k = (n: number) => `${prefix}-${n}`;
  const S = (n: number) => base + n;
  const A = 'Ana Ruiz', B = 'Ben Okafor', C = 'Chloe Park', D = 'Dev Patel';

  // Sprint 1: a clean sprint.
  const s1: Array<[string, string, number, string, number, number, number]> = [
    ['Set up project skeleton', 'Task', 2, A, 0.2, 0.8, 1.1],
    ['Login page layout', 'Story', 3, B, 0.3, 2.2, 2.6],
    ['Session storage', 'Story', 3, C, 1.2, 3.4, 4.1],
    ['Dashboard shell', 'Story', 5, D, 1.3, 5.2, 6.0],
    ['Settings page', 'Story', 3, A, 2.8, 4.9, 7.2],
    ['Error toasts', 'Task', 1, B, 3.1, 3.6, 4.0],
    ['Audit log table', 'Story', 5, C, 4.4, 8.1, 9.0],
    ['Fix flaky login test', 'Bug', 2, D, 7.2, 8.4, 10.1],
  ];
  s1.forEach(([summary, type, pts, who], i) => sim.create(k(i + 1), -3 + i * 0.3, summary, type, pts, who));
  s1.forEach((_, i) => sim.sprint(k(i + 1), 0, [S(1)]));
  s1.forEach(([, , , , st, rv, dn], i) => sim.flow(k(i + 1), st, rv, dn));

  // Sprint 2: the API token blocker stalls three issues; scope is added on day 18.
  const s2: Array<[string, string, number, string]> = [
    ['Jira API client', 'Story', 5, A], // 9
    ['Webhook receiver', 'Story', 3, B], // 10
    ['Rate limit handling', 'Story', 3, D], // 11
    ['Token refresh for API client', 'Story', 5, B], // 12: the blocker
    ['Changelog importer', 'Story', 3, C], // 13
    ['Retry queue', 'Task', 2, D], // 14
    ['Board sync', 'Story', 5, A], // 15: blocked by 12
    ['Sprint sync', 'Story', 3, C], // 16: blocked by 12
    ['Nightly backfill', 'Story', 5, D], // 17: blocked by 12
    ['Usage metrics', 'Task', 2, A], // 18
  ];
  s2.forEach(([summary, type, pts, who], i) => sim.create(k(9 + i), 11 + i * 0.2, summary, type, pts, who));
  s2.forEach((_, i) => sim.sprint(k(9 + i), 14, [S(2)]));
  sim.block(k(12), k(15), 13.5);
  sim.block(k(12), k(16), 13.5);
  sim.block(k(12), k(17), 13.5);
  sim.flow(k(9), 14.2, 16.1, 16.8);
  sim.flow(k(10), 14.3, 17.0, 17.4);
  sim.flow(k(11), 15.1, 18.2, 19.0);
  sim.move(k(12), 14.5, 'In Progress', B);
  sim.points(k(13), 15.9, 5);
  sim.flow(k(13), 15.2, 19.3, 20.1);
  sim.priority(k(12), 18.1, 'High');
  sim.assign(k(12), 19.0, C);
  sim.move(k(12), 21.1, 'In Review', C);
  sim.move(k(12), 22.1, 'Done', C);
  sim.flow(k(14), 16.4, 17.2, 18.0);
  sim.flow(k(15), 22.3, 23.6, 24.2);
  sim.flow(k(16), 22.5, 25.1, null); // still in review at sprint end
  sim.flow(k(18), 20.2, 21.0, 21.3);
  // Mid-sprint scope creep.
  const creep: Array<[string, string, number, string]> = [
    ['Export to CSV', 'Story', 3, A], // 19
    ['Customer logo upload', 'Story', 2, B], // 20
    ['SSO for enterprise pilot', 'Story', 8, D], // 21
    ['Billing page copy', 'Task', 1, A], // 22
  ];
  creep.forEach(([summary, type, pts, who], i) => sim.create(k(19 + i), 18 + i * 0.1, summary, type, pts, who));
  creep.forEach((_, i) => sim.sprint(k(19 + i), 18.3, [S(2)]));
  sim.flow(k(19), 18.5, 20.4, 21.8);
  sim.flow(k(20), 19.2, 22.0, 23.1);
  sim.move(k(21), 23.4, 'In Progress', D);

  // Sprint 3: carry-over from sprint 2, and one issue reopened.
  for (const n of [16, 17, 21, 22]) sim.sprint(k(n), 28, [S(2), S(3)]);
  const s3: Array<[string, string, number, string]> = [
    ['Timeline API', 'Story', 5, A], // 23
    ['Snapshot cache', 'Story', 3, C], // 24
    ['Permissions check', 'Bug', 2, B], // 25: reopened
    ['Activity feed', 'Story', 3, D], // 26
    ['Empty states', 'Task', 1, B], // 27
    ['Release notes page', 'Task', 1, A], // 28
    ['Search filters', 'Story', 5, C], // 29: carries to sprint 4
    ['Bulk edit', 'Story', 5, D], // 30: carries to sprint 4
  ];
  s3.forEach(([summary, type, pts, who], i) => sim.create(k(23 + i), 25 + i * 0.25, summary, type, pts, who));
  s3.forEach((_, i) => sim.sprint(k(23 + i), 28, [S(3)]));
  sim.move(k(16), 28.3, 'Done', C);
  sim.flow(k(17), 28.4, 31.2, 32.0);
  sim.move(k(21), 34.0, 'In Review', D);
  sim.move(k(21), 35.1, 'Done', D);
  sim.flow(k(22), 29.0, 29.3, 29.5);
  sim.flow(k(23), 28.2, 31.0, 32.4);
  sim.flow(k(24), 29.1, 32.2, 33.0);
  sim.flow(k(25), 28.5, 30.1, 31.0);
  sim.move(k(25), 33.2, 'In Progress', B); // reopened after a regression
  sim.move(k(25), 35.0, 'Done', B);
  sim.flow(k(26), 31.4, 34.3, 36.0);
  sim.flow(k(27), 33.1, 33.4, 34.0);
  sim.flow(k(28), 36.2, 37.0, 37.3);
  sim.flow(k(29), 35.2, null, null);

  // Sprint 4: active, as of Sunday Dec 20.
  for (const n of [29, 30]) sim.sprint(k(n), 42, [S(3), S(4)]);
  const s4: Array<[string, string, number, string]> = [
    ['What-if editor', 'Story', 5, A], // 31
    ['Rovo agent actions', 'Story', 3, C], // 32
    ['Demo video script', 'Task', 1, B], // 33
    ['Marketplace listing', 'Task', 2, D], // 34
    ['Dark mode polish', 'Task', 1, B], // 35
    ['Load test 5k issues', 'Story', 3, D], // 36
  ];
  s4.forEach(([summary, type, pts, who], i) => sim.create(k(31 + i), 39.5 + i * 0.2, summary, type, pts, who));
  s4.forEach((_, i) => sim.sprint(k(31 + i), 42, [S(4)]));
  sim.move(k(29), 43.0, 'In Review', C);
  sim.move(k(29), 43.6, 'Done', C);
  sim.flow(k(30), 42.3, 45.1, null);
  sim.flow(k(31), 42.2, null, null);
  sim.flow(k(33), 43.1, 43.5, 44.0);
  sim.flow(k(35), 44.2, 45.0, 45.2);
  sim.flow(k(32), 45.4, null, null);

  const issues: IssueMeta[] = [...sim.issues.values()].map(({ meta, s }) => ({
    ...meta,
    current: { ...s, sprints: [...s.sprints], blocks: [...s.blocks], blockedBy: [...s.blockedBy], statusCategory: STATUS_CATEGORY[s.status ?? 'To Do'] },
  }));
  return { projectKey: prefix, fields: SAMPLE_FIELDS, issues, events: sim.events, sprints: sampleSprints(base) };
}
