import type { Change, FieldIds, Kind, LinkChange, RawEvent } from './types';

const ids = (v: string | null): number[] =>
  (v ?? '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);

const numOrNull = (v: string | null): number | null => {
  if (v === null || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** "This issue blocks TM-2" / "This issue is blocked by TM-1" with the other key in from/to. */
function link(str: string | null, key: string | null): LinkChange {
  if (!str || !key) return null;
  if (/is blocked by/i.test(str)) return { rel: 'blockedBy', other: key };
  if (/\bblocks\b/i.test(str)) return { rel: 'blocks', other: key };
  return null; // other link types are not tracked
}

export function kindOf(e: Pick<RawEvent, 'field' | 'fieldId'>, fields: FieldIds): Kind | null {
  const id = e.fieldId ?? '';
  const name = e.field.toLowerCase();
  if (id === 'status' || name === 'status') return 'status';
  if (id === 'assignee' || name === 'assignee') return 'assignee';
  if (id === 'priority' || name === 'priority') return 'priority';
  if (id === 'resolution' || name === 'resolution') return 'resolution';
  if ((fields.sprint && id === fields.sprint) || name === 'sprint') return 'sprint';
  if (fields.points.includes(id) || name === 'story points' || name === 'story point estimate') return 'points';
  if (id === 'issuelinks' || name === 'link') return 'link';
  return null;
}

/** Sorts raw rows into replay order and keeps the ones the replay understands. */
export function parseChanges(raw: RawEvent[], fields: FieldIds, known: Set<string>): Change[] {
  const sorted = [...raw].sort((a, b) => a.at - b.at || a.historyId - b.historyId || a.itemIdx - b.itemIdx);
  const out: Change[] = [];
  for (const e of sorted) {
    if (!known.has(e.issueKey)) continue;
    const kind = kindOf(e, fields);
    if (!kind) continue;
    let from: Change['from'];
    let to: Change['to'];
    switch (kind) {
      case 'sprint':
        from = ids(e.fromVal);
        to = ids(e.toVal);
        break;
      case 'points':
        from = numOrNull(e.fromStr ?? e.fromVal);
        to = numOrNull(e.toStr ?? e.toVal);
        break;
      case 'link':
        from = link(e.fromStr, e.fromVal);
        to = link(e.toStr, e.toVal);
        if (!from && !to) continue;
        break;
      default:
        from = e.fromStr;
        to = e.toStr;
    }
    out.push({ seq: out.length, id: e.id, at: e.at, key: e.issueKey, kind, from, to, author: e.author });
  }
  return out;
}
