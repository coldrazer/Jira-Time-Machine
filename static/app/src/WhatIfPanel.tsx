import { useMemo, useState } from 'react';
import { blockerCandidates, compareSprints, dayKey, endOfDay, finishedAt, Timeline, whatIf, WhatIfResult } from '../../../src/engine';
import type { SprintInfo } from './api';
import { longDay, shortDay } from './describe';
import { OFFSET } from './useReplay';

interface Props {
  timeline: Timeline;
  sprints: SprintInfo[];
  days: string[];
  now: number;
  result: WhatIfResult | null;
  showing: boolean;
  onResult: (r: WhatIfResult | null, label: string | null) => void;
  onShow: (show: boolean) => void;
}

const fmt = (ms: number | null) => (ms === null ? 'not done' : shortDay(dayKey(ms, OFFSET)));

export default function WhatIfPanel({ timeline, sprints, days, now, result, showing, onResult, onShow }: Props) {
  const blockers = useMemo(() => blockerCandidates(timeline), [timeline]);
  const others = useMemo(
    () => Object.keys(timeline.issues).filter((k) => !blockers.includes(k)).sort((a, b) => timeline.issues[a].createdAt - timeline.issues[b].createdAt),
    [timeline, blockers],
  );
  const [issue, setIssue] = useState(blockers[0] ?? others[0] ?? '');
  const done = issue ? finishedAt(timeline, issue) : null;
  const created = issue ? timeline.issues[issue]?.createdAt ?? 0 : 0;
  // Choose any day from the issue's creation up to the day before it really finished (or today).
  const choices = useMemo(() => {
    const first = dayKey(created, OFFSET);
    const last = dayKey((done ?? now) - (done ? 86_400_000 : 0), OFFSET);
    return days.filter((d) => d >= first && d <= last);
  }, [days, created, done, now]);
  const [day, setDay] = useState<string>('');
  const chosen = choices.includes(day) ? day : choices[Math.max(0, choices.length - 6)] ?? '';

  const diffs = useMemo(
    () => (result ? compareSprints(timeline, result.timeline, sprints, now).filter((d) => d.before.completed !== d.after.completed || d.before.carriedOver !== d.after.carriedOver) : []),
    [result, timeline, sprints, now],
  );

  const run = () => {
    if (!issue || !chosen) return;
    const r = whatIf(timeline, { issue, at: Math.max(created, endOfDay(chosen, OFFSET) - 8 * 3_600_000) }, sprints);
    onResult(r, `${issue} done ${shortDay(chosen)}`);
    onShow(true);
  };

  return (
    <section className="panel whatif">
      <h2>What if</h2>
      <div className="form">
        <label>
          <span>Issue</span>
          <select value={issue} onChange={(e) => { setIssue(e.target.value); setDay(''); }}>
            {blockers.length > 0 && (
              <optgroup label="Blocked other issues">
                {blockers.map((k) => <option key={k} value={k}>{k} {timeline.issues[k]?.summary}</option>)}
              </optgroup>
            )}
            <optgroup label="All issues">
              {others.map((k) => <option key={k} value={k}>{k} {timeline.issues[k]?.summary}</option>)}
            </optgroup>
          </select>
        </label>
        <p className="muted small">Really finished: {fmt(done)}</p>
        <label>
          <span>Had been done on</span>
          <select value={chosen} onChange={(e) => setDay(e.target.value)} disabled={!choices.length}>
            {choices.map((d) => <option key={d} value={d}>{longDay(d)}</option>)}
          </select>
        </label>
        <div className="row">
          <button className="time" onClick={run} disabled={!chosen}>Replay with this change</button>
          {result && <button className="secondary" onClick={() => onResult(null, null)}>Clear</button>}
        </div>
      </div>

      {result && (
        <div className="result">
          <div className="toggle" role="radiogroup" aria-label="Which history to show">
            <button role="radio" aria-checked={!showing} className={!showing ? 'on' : ''} onClick={() => onShow(false)}>What happened</button>
            <button role="radio" aria-checked={showing} className={showing ? 'on' : ''} onClick={() => onShow(true)}>What if</button>
          </div>
          <ul className="plain">
            {result.moved.map((m) => (
              <li key={m.key}>
                <strong>{m.key}</strong> done {fmt(m.after)} instead of {fmt(m.before)}
                {m.reason !== 'edited' && <span className="muted">, it {m.reason}</span>}
              </li>
            ))}
            {result.noLongerCarried.map((k) => (
              <li key={`c-${k}`}><strong>{k}</strong> no longer spills into the next sprint</li>
            ))}
          </ul>
          {diffs.length > 0 ? (
            <table className="diff">
              <thead><tr><th>Sprint</th><th>Completed</th><th>Carried over</th></tr></thead>
              <tbody>
                {diffs.map((d) => (
                  <tr key={d.id}>
                    <td>{d.name}</td>
                    <td>{d.before.completed} → <strong>{d.after.completed}</strong></td>
                    <td>{d.before.carriedOver} → <strong>{d.after.carriedOver}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted">No sprint totals change.</p>
          )}
        </div>
      )}
    </section>
  );
}
