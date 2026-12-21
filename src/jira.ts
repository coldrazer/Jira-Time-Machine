import api, { route } from '@forge/api';

/** Jira asked us to slow down; the caller re-queues the work after `retryAfterSeconds`. */
export class RateLimited extends Error {
  constructor(public readonly retryAfterSeconds: number) {
    super(`Jira rate limit, retry after ${retryAfterSeconds}s`);
  }
}

export class JiraError extends Error {
  constructor(public readonly status: number, body: string) {
    super(`Jira returned ${status}: ${body.slice(0, 300)}`);
  }
}

type Route = ReturnType<typeof route>;

async function call<T>(path: Route, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await api.asApp().requestJira(path, {
    method: init.method ?? 'GET',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (res.status === 429 || res.status === 503) {
    const retry = Number(res.headers.get('Retry-After'));
    throw new RateLimited(Number.isFinite(retry) && retry > 0 ? retry : 10);
  }
  if (!res.ok) throw new JiraError(res.status, await res.text());
  return (await res.json()) as T;
}

export interface JiraField {
  id: string;
  name: string;
  schema?: { custom?: string };
}

export async function statusCategories(projectKey: string) {
  const types = await call<Array<{ statuses: Array<{ id: string; statusCategory: { key: string } }> }>>(
    route`/rest/api/3/project/${projectKey}/statuses`,
  );
  return Object.fromEntries(types.flatMap(type => type.statuses.map(s => [s.id, s.statusCategory.key])));
}

export const getFields = () => call<JiraField[]>(route`/rest/api/3/field`);

export interface SearchPage {
  issues: Array<{ id: string; key: string; fields: Record<string, any> }>;
  nextPageToken?: string;
  isLast?: boolean;
}

export function searchIssues(jql: string, fields: string, nextPageToken?: string): Promise<SearchPage> {
  return nextPageToken
    ? call<SearchPage>(
        route`/rest/api/3/search/jql?jql=${jql}&fields=${fields}&maxResults=100&nextPageToken=${nextPageToken}`,
      )
    : call<SearchPage>(route`/rest/api/3/search/jql?jql=${jql}&fields=${fields}&maxResults=100`);
}

interface Paged<T> {
  values: T[];
  isLast?: boolean;
  startAt?: number;
  maxResults?: number;
  total?: number;
}

export interface JiraBoard {
  id: number;
  type: string;
}

export const getBoards = (projectKey: string, startAt: number) =>
  call<Paged<JiraBoard>>(route`/rest/agile/1.0/board?projectKeyOrId=${projectKey}&startAt=${startAt}&maxResults=50`);

export interface JiraSprint {
  id: number;
  name: string;
  state: string;
  startDate?: string;
  endDate?: string;
  completeDate?: string;
  originBoardId?: number;
}

export const getSprints = (boardId: number, startAt: number) =>
  call<Paged<JiraSprint>>(route`/rest/agile/1.0/board/${boardId}/sprint?startAt=${startAt}&maxResults=50`);

export interface ChangeHistory {
  id: string;
  created: string | number;
  author?: { displayName?: string; accountId?: string };
  items: Array<{
    field: string;
    fieldId?: string;
    from?: string | null;
    fromString?: string | null;
    to?: string | null;
    toString?: string | null;
  }>;
}

export interface BulkChangelogPage {
  issueChangeLogs: Array<{ issueId: string; changeHistories: ChangeHistory[] }>;
  nextPageToken?: string;
}

/** Experimental endpoint: many issues' changelogs per call. Callers fall back to `getIssueChangelog` on any error. */
export const bulkFetchChangelogs = (issueIds: string[], nextPageToken?: string) =>
  call<BulkChangelogPage>(route`/rest/api/3/changelog/bulkfetch`, {
    method: 'POST',
    body: { issueIdsOrKeys: issueIds, maxResults: 1000, ...(nextPageToken ? { nextPageToken } : {}) },
  });

export const getIssueChangelog = (issueKey: string, startAt: number) =>
  call<Paged<ChangeHistory>>(route`/rest/api/3/issue/${issueKey}/changelog?startAt=${startAt}&maxResults=100`);
