import { Queue } from '@forge/events';

export interface IssuesEvent extends Record<string, unknown> {
  projectKey: string;
  jobId: string;
  step: 'start' | 'boards' | 'search';
  board?: number;
  sprint?: number;
  cursor?: string | null;
}

export interface ChangelogsEvent extends Record<string, unknown> {
  projectKey: string;
  jobId: string;
  keys: string[];
  ids: string[];
  mode?: 'bulk' | 'single';
  token?: string | null;
  /** Next unread offset for keys[0] in single-issue mode. */
  startAt?: number;
}

export const issuesQueue = new Queue<IssuesEvent>({ key: 'ingest-issues' });
export const changelogsQueue = new Queue<ChangelogsEvent>({ key: 'ingest-changelogs' });

/** Each consumer stops starting new pages after this, leaving room to save and re-queue inside 900 s. */
export const WORK_BUDGET_MS = 600_000;
export const MAX_DELAY_S = 900;
