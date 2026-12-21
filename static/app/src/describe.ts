import type { Change, LinkChange } from '../../../src/engine';

const list = (v: unknown) => (Array.isArray(v) ? v : []);

/** One plain sentence per change, for the day's feed. */
export function describeChange(c: Change, sprintName: (id: number) => string): string {
  switch (c.kind) {
    case 'status':
      return `moved to ${c.to ?? 'no status'}`;
    case 'assignee':
      return c.to ? `assigned to ${c.to}` : 'unassigned';
    case 'priority':
      return `priority set to ${c.to}`;
    case 'resolution':
      return c.to ? `resolved as ${c.to}` : 'reopened';
    case 'points':
      return c.to === null ? 'estimate cleared' : `re-estimated from ${c.from ?? 'none'} to ${c.to} points`;
    case 'sprint': {
      const added = list(c.to).filter((id) => !list(c.from).includes(id));
      const removed = list(c.from).filter((id) => !list(c.to).includes(id));
      if (added.length && removed.length) return `moved to ${added.map(sprintName).join(', ')}`;
      if (added.length) return `added to ${added.map(sprintName).join(', ')}`;
      if (removed.length) return `removed from ${removed.map(sprintName).join(', ')}`;
      return 'sprint changed';
    }
    case 'link': {
      const to = c.to as LinkChange;
      const from = c.from as LinkChange;
      if (to) return to.rel === 'blocks' ? `now blocks ${to.other}` : `now blocked by ${to.other}`;
      if (from) return from.rel === 'blocks' ? `no longer blocks ${from.other}` : `no longer blocked by ${from.other}`;
      return 'link changed';
    }
  }
}

export function initials(name: string | null): string {
  if (!name) return '?';
  const parts = name.split(/\s+/).filter(Boolean);
  return (parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '');
}

const fmtDay = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const fmtShort = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Day keys are calendar dates, so format them as UTC to avoid shifting by the viewer's zone. */
export const longDay = (day: string) => fmtDay.format(new Date(`${day}T12:00:00Z`));
export const shortDay = (day: string) => fmtShort.format(new Date(`${day}T12:00:00Z`));
