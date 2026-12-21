// Pure engine types: no Forge imports, so everything under src/engine runs and tests locally.

export interface RawEvent {
  id: string;
  issueKey: string;
  at: number;
  historyId: number;
  itemIdx: number;
  field: string;
  fieldId: string | null;
  fromVal: string | null;
  fromStr: string | null;
  toVal: string | null;
  toStr: string | null;
  author: string | null;
}

export interface IssueSnap {
  status: string | null;
  assignee: string | null;
  priority: string | null;
  resolution: string | null;
  sprints: number[];
  points: number | null;
  blocks: string[];
  blockedBy: string[];
}

export interface IssueMeta {
  key: string;
  createdAt: number;
  type: string | null;
  summary: string | null;
  current: IssueSnap & { statusCategory?: string | null };
}

export type Kind = 'status' | 'assignee' | 'priority' | 'resolution' | 'sprint' | 'points' | 'link';

export type LinkChange = { rel: 'blocks' | 'blockedBy'; other: string } | null;

/** A change the replay understands, already parsed into typed values. */
export interface Change {
  seq: number;
  id: string;
  at: number;
  key: string;
  kind: Kind;
  from: string | number | number[] | LinkChange | null;
  to: string | number | number[] | LinkChange | null;
  author: string | null;
}

export interface FieldIds {
  statusCategories?: Record<string, string>;
  sprint: string | null;
  points: string[];
}

export interface Timeline {
  issues: Record<string, IssueMeta>;
  /** Each issue's tracked fields at the moment it was created. */
  baseline: Record<string, IssueSnap>;
  /** Every understood change, in replay order. */
  changes: Change[];
  /** Status name to category ('new' | 'indeterminate' | 'done'). */
  categories: Record<string, string>;
  start: number;
  end: number;
}

export interface BoardState {
  at: number;
  /** Only issues that exist at `at`. */
  issues: Record<string, IssueSnap>;
  /** Index into Timeline.changes of the next change not yet applied. */
  cursor: number;
}
