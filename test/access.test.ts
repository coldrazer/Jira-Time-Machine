import { it, expect, vi } from 'vitest';
import { visibleHistory, requireProject, canBuildHistory } from '../src/access';
import { buildSample } from '../src/engine/sample';
import { buildTimeline, packTimeline } from '../src/engine';

const request = vi.hoisted(() => vi.fn());
vi.mock('@forge/api', () => ({
  default: { asUser: () => ({ requestJira: request }) },
  route: String.raw,
}));

const sample = buildSample();
const issues = sample.issues.map((i, n) => ({ ...i, id: String(n) }));
const reply = (data: unknown) => ({ ok: true, json: async () => data });

it.each([
  [true, false, true],
  [false, true, true],
  [false, false, false],
])('checks project admin %s and Jira admin %s with browse access', async (project, global, allowed) => {
  request.mockResolvedValueOnce(reply({ permissions: {
    BROWSE_PROJECTS: { havePermission: true },
    ADMINISTER_PROJECTS: { havePermission: project },
    ADMINISTER: { havePermission: global },
  }}));
  expect(await canBuildHistory('SHOP')).toBe(allowed);
});

it('denies even global administrators without browse access and fails closed on API errors', async () => {
  request.mockResolvedValueOnce(reply({ permissions: { ADMINISTER: { havePermission: true } } }))
    .mockResolvedValueOnce({ ok: false, status: 403 });
  await expect(canBuildHistory('SHOP')).rejects.toThrow('BROWSE_PROJECTS');
  await expect(canBuildHistory('SHOP')).rejects.toThrow('HTTP 403');
});

it('removes inaccessible and moved issues, including inbound and historical links', async () => {
  const allowed = issues.filter(i => i.key !== 'TMDEMO-12');
  request.mockResolvedValueOnce(reply({ issues: allowed }))
    .mockResolvedValueOnce(reply({ issues: issues.map(i => ({ ...i, key: 'OTHER-1' })) }));
  const first = await visibleHistory(issues, sample.events, sample.fields);
  const t = buildTimeline(first.issues, first.events, sample.fields);
  expect(first.issues.length).toBe(issues.length - 1);
  expect(JSON.stringify(packTimeline(t))).not.toContain('TMDEMO-12');
  const next = await visibleHistory(issues, sample.events, sample.fields);
  expect(next).toEqual({ issues: [], events: [] });
});

it('fails closed when Jira cannot verify visibility or admin access', async () => {
  request.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce(reply({
    permissions: { BROWSE_PROJECTS: { havePermission: true } },
  }));
  await expect(visibleHistory(issues, sample.events, sample.fields)).rejects.toThrow('visibility');
  await expect(requireProject('TEST', 'ADMINISTER_PROJECTS')).rejects.toThrow('ADMINISTER_PROJECTS');
});
