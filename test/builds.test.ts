import { expect, it, vi } from 'vitest';
import { completeIfDone, isCurrent } from '../src/job';
import { exec, query, deleteProjectRows } from '../src/db/sql';

vi.mock('../src/db/sql', () => ({
  query: vi.fn(), exec: vi.fn(), deleteProjectRows: vi.fn(), num: Number,
}));

it('ignores obsolete workers and does not publish a superseded generation', async () => {
  const job = { job_id: 'new', published_id: 'previous', phase: 'changelogs', discovery_done: 1 };
  vi.mocked(query).mockResolvedValueOnce([job]).mockResolvedValueOnce([job]);
  expect(await isCurrent('P', 'old')).toBe(false);
  expect(await completeIfDone('P', 'old')).toBe(false);
  expect(exec).not.toHaveBeenCalled();

  vi.mocked(query).mockResolvedValueOnce([job]).mockResolvedValueOnce([]);
  // Another rebuild wins between the progress query and the conditional update.
  vi.mocked(exec).mockResolvedValueOnce({ affectedRows: 0 } as Awaited<ReturnType<typeof exec>>);
  expect(await completeIfDone('P', 'new')).toBe(false);
  expect(exec).toHaveBeenCalledWith(expect.stringContaining("WHERE project_key = ? AND job_id = ? AND phase = 'changelogs'"),
    expect.any(Number), 'P', 'new');
  expect(deleteProjectRows).not.toHaveBeenCalled();
});
