import { beforeEach, expect, it, vi } from 'vitest';
import { ingestChangelogs } from '../src/ingest/changelogs';
import { bulkFetchChangelogs, getIssueChangelog, JiraError, RateLimited } from '../src/jira';
import { changelogsQueue, type ChangelogsEvent } from '../src/queues';
import { exec, insertIgnoringDuplicates } from '../src/db/sql';
import { completeIfDone } from '../src/job';

vi.mock('../src/db/schema', () => ({ ensureSchema: vi.fn() }));
vi.mock('../src/job', () => ({
  isCurrent: () => true, getJob: () => ({ job_id: 'job', fields_json: '{"points":[]}' }),
  completeIfDone: vi.fn(), failJob: vi.fn(),
}));
vi.mock('../src/db/sql', () => ({ insertIgnoringDuplicates: vi.fn(), exec: vi.fn() }));
vi.mock('../src/queues', () => ({ changelogsQueue: { push: vi.fn() }, WORK_BUDGET_MS: 600000, MAX_DELAY_S: 900 }));
vi.mock('../src/jira', () => ({
  bulkFetchChangelogs: vi.fn(), getIssueChangelog: vi.fn(),
  JiraError: class extends Error { status = 404; },
  RateLimited: class extends Error { retryAfterSeconds = 10; },
}));

const initial = { projectKey: 'P', jobId: 'job', keys: ['P-1', 'P-2'], ids: ['1', '2'] };
const run = (body: ChangelogsEvent) => ingestChangelogs({ body } as Parameters<typeof ingestChangelogs>[0]);
const page = (id: string, isLast: boolean) => ({
  isLast, values: [{ id, created: '2026-11-03T10:00:00Z', items: [{ field: 'status', toString: 'Done' }] }],
});
beforeEach(() => vi.clearAllMocks());

it('stores each page before retrying the same issue, then resets the offset for the next issue', async () => {
  vi.mocked(bulkFetchChangelogs).mockRejectedValueOnce(new JiraError(404, 'unsupported'));
  vi.mocked(getIssueChangelog).mockResolvedValueOnce(page('1', false)).mockRejectedValueOnce(new RateLimited(10))
    .mockResolvedValueOnce(page('2', true)).mockResolvedValueOnce(page('3', true));
  await run(initial);
  expect(insertIgnoringDuplicates).toHaveBeenCalledTimes(1);
  expect(exec).not.toHaveBeenCalled();
  expect(completeIfDone).not.toHaveBeenCalled();
  const resume = { ...initial, ids: [], mode: 'single' as const, token: null, startAt: 1 };
  expect(changelogsQueue.push).toHaveBeenCalledWith({ body: resume, delayInSeconds: 10 });
  await run(resume);
  expect(vi.mocked(getIssueChangelog).mock.calls).toEqual([['P-1', 0], ['P-1', 1], ['P-1', 1], ['P-2', 0]]);
  expect(insertIgnoringDuplicates).toHaveBeenCalledTimes(3);
  expect(exec).toHaveBeenCalledTimes(2);
  expect(completeIfDone).toHaveBeenCalledOnce();
});

it('yields mid-issue at the worker budget without marking the issue finished', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(0);
  try {
    vi.mocked(getIssueChangelog).mockImplementationOnce(async () => {
      clock.mockReturnValue(600001);
      return page('1', false);
    }).mockResolvedValueOnce(page('2', true));
    await run({ ...initial, mode: 'single', keys: ['P-1'], ids: [] });
    expect(changelogsQueue.push).toHaveBeenCalledWith({ body: expect.objectContaining({ startAt: 1, keys: ['P-1'] }) });
    expect(exec).not.toHaveBeenCalled();
  } finally {
    clock.mockRestore();
  }
});
