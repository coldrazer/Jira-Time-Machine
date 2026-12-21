import { it, expect, vi } from 'vitest';
import { ingestIssues } from '../src/ingest/issues';
import { RateLimited, searchIssues, getSprints } from '../src/jira';
import { issuesQueue } from '../src/queues';
import { insertIgnoringDuplicates } from '../src/db/sql';

vi.mock('../src/db/schema', () => ({ ensureSchema: vi.fn() }));
vi.mock('../src/job', () => ({ isCurrent: () => true, setFields: vi.fn() }));
vi.mock('../src/db/sql', () => ({ insertIgnoringDuplicates: vi.fn() }));
vi.mock('../src/queues', () => ({
  issuesQueue: { push: vi.fn() }, changelogsQueue: { push: vi.fn() },
  WORK_BUDGET_MS: 600000, MAX_DELAY_S: 900,
}));
vi.mock('../src/jira', () => ({
  getFields: () => [], statusCategories: () => ({}),
  getBoards: () => ({ values: [{ id: 42, type: 'scrum' }] }),
  getSprints: vi.fn(), searchIssues: vi.fn(), JiraError: class extends Error {},
  RateLimited: class extends Error { retryAfterSeconds = 10; },
}));

const start = () => ingestIssues({ body: { projectKey: 'P', jobId: 'new', step: 'start' } } as Parameters<typeof ingestIssues>[0]);

it('resumes discovery at the last confirmed search cursor', async () => {
  vi.mocked(getSprints).mockResolvedValueOnce({ values: [] });
  vi.mocked(searchIssues).mockResolvedValueOnce({ issues: [], nextPageToken: 'page2' })
    .mockRejectedValueOnce(new RateLimited(10));
  await start();
  expect(issuesQueue.push).toHaveBeenLastCalledWith({
    body: { projectKey: 'P', jobId: 'new', step: 'search', cursor: 'page2' }, delayInSeconds: 10,
  });
});

it('saves the sprint page before retrying and writes only to the current build', async () => {
  vi.mocked(getSprints).mockResolvedValueOnce({ values: [{ id: 3, name: 'One', state: 'active' }], isLast: false })
    .mockRejectedValueOnce(new RateLimited(10));
  await start();
  expect(insertIgnoringDuplicates).toHaveBeenLastCalledWith('tm_build_sprint', expect.any(Array),
    [[3, 'P', 42, 'One', 'active', null, null, null]], 'new');
  expect(issuesQueue.push).toHaveBeenLastCalledWith({
    body: { projectKey: 'P', jobId: 'new', step: 'boards', board: 0, sprint: 1 }, delayInSeconds: 10,
  });
});
