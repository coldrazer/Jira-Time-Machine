import api, { route } from '@forge/api';
import { chunk } from './ingest/normalize';
import { kindOf, type FieldIds, type IssueMeta, type RawEvent } from './engine';

async function projectPermissions(projectKey: string, permissions: string) {
  const res = await api.asUser().requestJira(
    route`/rest/api/3/mypermissions?projectKey=${projectKey}&permissions=${permissions}`,
  );
  if (!res.ok) throw new Error(`Could not verify Jira permissions (HTTP ${res.status}).`);
  const data = await res.json() as { permissions?: Record<string, { havePermission?: boolean }> };
  return (key: string) => data.permissions?.[key]?.havePermission === true;
}

export async function requireProject(projectKey: string, permission = 'BROWSE_PROJECTS') {
  const has = await projectPermissions(projectKey, permission);
  if (!has(permission))
    throw new Error(`Jira permission required: ${permission}.`);
}

/** Administrative permissions never substitute for visibility in this project. */
export async function canBuildHistory(projectKey: string) {
  const has = await projectPermissions(projectKey, 'BROWSE_PROJECTS,ADMINISTER_PROJECTS,ADMINISTER');
  if (!has('BROWSE_PROJECTS')) throw new Error('Jira permission required: BROWSE_PROJECTS.');
  return has('ADMINISTER_PROJECTS') || has('ADMINISTER');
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
