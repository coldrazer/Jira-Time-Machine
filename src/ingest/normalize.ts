// Pure helpers: no Forge imports, so they are unit-tested locally.
import { kindOf } from '../engine/parse';
import type { ChangeHistory, JiraField, JiraSprint } from '../jira';

export interface FieldMap {
  sprint: string | null;
  points: string[];
}

export function findFieldIds(fields: JiraField[]): FieldMap {
  const sprint = fields.find((f) => f.schema?.custom === 'com.pyxis.greenhopper.jira:gh-sprint')?.id ?? null;
  const pointNames = ['story points', 'story point estimate'];
  const points = fields.filter((f) => pointNames.includes(f.name.trim().toLowerCase())).map((f) => f.id);
  return { sprint, points };
}

/** The tracked fields' current values, used later to work back to each issue's state at creation. */
export interface IssueState {
  status: string | null;
  statusCategory: string | null;
  assignee: string | null;
  priority: string | null;
  resolution: string | null;
  sprints: number[];
  points: number | null;
  blocks: string[];
  blockedBy: string[];
}

export function searchFieldList(map: FieldMap): string {
  const base = ['summary', 'issuetype', 'created', 'status', 'assignee', 'priority', 'resolution', 'issuelinks'];
  return [...base, ...(map.sprint ? [map.sprint] : []), ...map.points].join(',');
}

export function currentState(fields: Record<string, any>, map: FieldMap): IssueState {
  const sprintsRaw = map.sprint ? fields[map.sprint] : null;
  const sprints: number[] = Array.isArray(sprintsRaw)
    ? sprintsRaw.map((s: any) => Number(s?.id)).filter((n: number) => Number.isFinite(n))
    : [];
  let points: number | null = null;
  for (const id of map.points) {
    const v = fields[id];
    if (typeof v === 'number') {
      points = v;
      break;
    }
  }
  const blocks: string[] = [];
  const blockedBy: string[] = [];
  for (const link of (fields.issuelinks as any[]) ?? []) {
    if (link?.type?.name !== 'Blocks') continue;
    if (link.outwardIssue?.key) blocks.push(link.outwardIssue.key);
    if (link.inwardIssue?.key) blockedBy.push(link.inwardIssue.key);
  }
  return {
    status: fields.status?.name ?? null,
    statusCategory: fields.status?.statusCategory?.key ?? null,
    assignee: fields.assignee?.displayName ?? null,
    priority: fields.priority?.name ?? null,
    resolution: fields.resolution?.name ?? null,
    sprints,
    points,
    blocks,
    blockedBy,
  };
}

const clip = (s: string | null | undefined, n = 500): string | null =>
  s === null || s === undefined ? null : s.length > n ? s.slice(0, n) : s;

export const EVENT_COLUMNS = [
  'id', 'project_key', 'issue_key', 'at', 'history_id', 'item_idx',
  'field', 'field_id', 'from_val', 'from_str', 'to_val', 'to_str', 'author',
];

// Bulk histories can use Unix seconds or milliseconds. Single-issue results usually use ISO dates.
function historyTime(created: ChangeHistory['created']): number {
  if (typeof created === 'string' && !/^\d+(?:\.\d+)?$/.test(created.trim())) return Date.parse(created);
  const n = Number(created);
  return new Date(n < 1e11 ? n * 1000 : n).getTime();
}

/** One row per changed field. Items inside one history entry share its timestamp and apply together. */
export function historiesToRows(projectKey: string, issueKey: string, histories: ChangeHistory[], fields: FieldMap = { sprint: null, points: [] }): unknown[][] {
  const rows: unknown[][] = [];
  for (const h of histories) {
    const at = historyTime(h.created);
    if (!Number.isFinite(at)) continue;
    h.items.forEach((item, idx) => {
      if (item.fieldId?.startsWith('customfield_') && item.fieldId !== fields.sprint &&
          !fields.points.includes(item.fieldId)) return;
      if (!kindOf({ field: item.field, fieldId: item.fieldId ?? null }, fields)) return;
      rows.push([
        `${h.id}:${idx}`,
        projectKey,
        issueKey,
        at,
        Number(h.id),
        idx,
        clip(item.field, 128),
        clip(item.fieldId ?? null, 128),
        clip(item.from ?? null),
        clip(item.fromString ?? null),
        clip(item.to ?? null),
        clip(typeof item.toString === 'string' ? item.toString : null),
        clip(h.author?.displayName ?? null, 255),
      ]);
    });
  }
  return rows;
}

export const SPRINT_COLUMNS = ['sprint_id', 'project_key', 'board_id', 'name', 'state', 'start_at', 'end_at', 'complete_at'];

export function sprintRow(projectKey: string, boardId: number, s: JiraSprint): unknown[] {
  const t = (d?: string) => (d ? Date.parse(d) : null);
  return [s.id, projectKey, s.originBoardId ?? boardId, s.name.slice(0, 255), s.state, t(s.startDate), t(s.endDate), t(s.completeDate)];
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
