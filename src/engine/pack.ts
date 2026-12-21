// Compact wire format for the timeline the page downloads. Forge caps a front-end response at 5 MB;
// repeating issue keys, field names and authors on every change would hit that around 30,000 changes.
import type { Change, IssueMeta, IssueSnap, Kind, Timeline } from './types';

const KINDS: Kind[] = ['status', 'assignee', 'priority', 'resolution', 'sprint', 'points', 'link'];

export interface PackedTimeline {
  v: 1;
  keys: string[];
  strings: string[];
  /** Per issue, aligned with keys: [createdAt, type, summary, statusCategory] */
  meta: Array<[number, string | null, string | null, string | null]>;
  current: IssueSnap[];
  baseline: IssueSnap[];
  /** Per change: [at, keyIndex, kindIndex, from, to, authorIndex, id] */
  changes: Array<[number, number, number, Change['from'], Change['to'], number, string]>;
  categories: Record<string, string>;
  start: number;
  end: number;
}

export type PackedChanges = Pick<PackedTimeline, 'keys' | 'strings' | 'changes'>;

export function packChanges(changes: Change[], keys: string[]): PackedChanges {
  const keyIdx = new Map(keys.map((k, i) => [k, i]));
  const strings: string[] = [];
  const strIdx = new Map<string, number>();
  const intern = (s: string | null) => {
    if (s === null) return -1;
    let i = strIdx.get(s);
    if (i === undefined) {
      i = strings.length;
      strings.push(s);
      strIdx.set(s, i);
    }
    return i;
  };
  return {
    keys, strings,
    changes: changes.map((c) => [c.at, keyIdx.get(c.key)!, KINDS.indexOf(c.kind), c.from, c.to, intern(c.author), c.id]),
  };
}

export function unpackChanges(p: PackedChanges, offset = 0): Change[] {
  return p.changes.map(([at, k, kind, from, to, author, id], i) => ({
    seq: offset + i, id, at, key: p.keys[k], kind: KINDS[kind], from, to,
    author: author < 0 ? null : p.strings[author],
  }));
}

export function packTimeline(t: Timeline): PackedTimeline {
  const keys = Object.keys(t.issues);
  return {
    v: 1,
    ...packChanges(t.changes, keys),
    meta: keys.map((k) => {
      const m = t.issues[k];
      return [m.createdAt, m.type, m.summary, m.current.statusCategory ?? null];
    }),
    current: keys.map((k) => {
      const { statusCategory: _c, ...snap } = t.issues[k].current;
      return snap;
    }),
    baseline: keys.map((k) => t.baseline[k]),
    categories: t.categories,
    start: t.start,
    end: t.end,
  };
}

export function unpackTimeline(p: PackedTimeline): Timeline {
  const issues: Record<string, IssueMeta> = {};
  const baseline: Record<string, IssueSnap> = {};
  p.keys.forEach((key, i) => {
    const [createdAt, type, summary, statusCategory] = p.meta[i];
    issues[key] = { key, createdAt, type, summary, current: { ...p.current[i], statusCategory } };
    baseline[key] = p.baseline[i];
  });
  const changes = unpackChanges(p);
  return { issues, baseline, changes, categories: p.categories, start: p.start, end: p.end };
}
