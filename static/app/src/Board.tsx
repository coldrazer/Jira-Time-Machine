import { BoardState, categoryOf, Timeline } from '../../../src/engine';
import { initials } from './describe';

interface Props {
  timeline: Timeline;
  state: BoardState;
  keys: string[];
  changedToday: Set<string>;
  blocked: Map<string, string[]>;
  moved?: Set<string>;
}

const RANK: Record<string, number> = { new: 0, indeterminate: 1, done: 2 };

export default function Board({ timeline, state, keys, changedToday, blocked, moved }: Props) {
  // Columns are the statuses the project has used, in workflow order: to do, in progress, done.
  // Within a category, a status first used earlier comes first (In Progress before In Review).
  const firstSeen = new Map<string, number>();
  for (const b of Object.values(timeline.baseline)) if (b.status && !firstSeen.has(b.status)) firstSeen.set(b.status, -1);
  for (const c of timeline.changes) {
    if (c.kind === 'status' && typeof c.to === 'string' && !firstSeen.has(c.to)) firstSeen.set(c.to, c.at);
  }
  for (const i of Object.values(timeline.issues)) if (i.current.status && !firstSeen.has(i.current.status)) firstSeen.set(i.current.status, Infinity);
  const columns = [...firstSeen.keys()].sort(
    (a, b) => RANK[categoryOf(timeline, a)] - RANK[categoryOf(timeline, b)] || firstSeen.get(a)! - firstSeen.get(b)!,
  );

  return (
    <div className="board" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(160px, 1fr))` }}>
      {columns.map((col) => {
        const cards = keys.filter((k) => state.issues[k]?.status === col);
        const points = cards.reduce((n, k) => n + (state.issues[k].points ?? 0), 0);
        return (
          <section key={col} className={`column ${categoryOf(timeline, col)}`} aria-label={`${col}, ${cards.length} issues`}>
            <h3>
              {col}
              <span className="count">
                {cards.length} · {points} pts
              </span>
            </h3>
            {cards.map((k) => {
              const s = state.issues[k];
              const meta = timeline.issues[k];
              const waits = blocked.get(k);
              return (
                <article key={k} className={`issue ${changedToday.has(k) ? 'changed' : ''} ${waits ? 'blocked' : ''} ${moved?.has(k) ? 'moved' : ''}`}>
                  <div className="issue-top">
                    <span className="key">{k}</span>
                    {s.points !== null && <span className="pts">{s.points}</span>}
                  </div>
                  <p className="summary">{meta?.summary}</p>
                  <div className="issue-foot">
                    {waits ? <span className="waits">Waiting on {waits.join(', ')}</span> : <span />}
                    <span className="avatar" title={s.assignee ?? 'Unassigned'}>
                      {initials(s.assignee)}
                    </span>
                  </div>
                </article>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
