import api, { route } from '@forge/api';
import { chunk } from './ingest/normalize';
import { kindOf, type FieldIds, type IssueMeta, type RawEvent } from './engine';

export async function requireProject(projectKey: string, permission = 'BROWSE_PROJECTS') {
  const res = await api.asUser().requestJira(
    route`/rest/api/3/mypermissions?projectKey=${projectKey}&permissions=${permission}`,
  );
  if (!res.ok || !(await res.json() as any).permissions?.[permission]?.havePermission)
    throw new Error(`Jira permission required: ${permission}.`);
}

// Check immutable IDs as well as keys, since issues can move between projects.
export async function visibleHistory(
  issues: Array<IssueMeta & { id: string }>, events: RawEvent[], fields: FieldIds,
) {
  const visible = new Set<string>();
  for (const batch of chunk(issues, 100)) {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/bulkfetch`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ issueIdsOrKeys: batch.map(i => i.id), fields: ['project'] }),
    });
    if (!res.ok) throw new Error('Could not verify issue visibility. Try again later.');
    const data = await res.json() as { issues: Array<{ id: string; key: string }> };
    const allowed = new Map(data.issues.map(i => [String(i.id), i.key]));
    for (const i of batch) if (allowed.get(i.id) === i.key) visible.add(i.key);
  }
  const allowedIssues = issues.filter(i => visible.has(i.key)).map(({ id, ...i }) => ({
    ...i, current: {
      ...i.current,
      blocks: i.current.blocks.filter(k => visible.has(k)),
      blockedBy: i.current.blockedBy.filter(k => visible.has(k)),
    },
  }));
  const allowedEvents = events.filter(e => visible.has(e.issueKey) &&
    (kindOf(e, fields) !== 'link' || [e.fromVal, e.toVal].every(k => !k || visible.has(k))));
  return { issues: allowedIssues, events: allowedEvents };
}
