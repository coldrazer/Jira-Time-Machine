import { useEffect, useMemo, useState } from 'react';
import { changesOn, endOfDay, openBlocks, sprintAt, sprintReport, WhatIfResult } from '../../../src/engine';
import type { TimelinePayload } from './api';
import Board from './Board';
import Burndown from './Burndown';
import { describeChange, longDay } from './describe';
import TimeStrip from './TimeStrip';
import WhatIfPanel from './WhatIfPanel';
import { OFFSET, projectDays, useReplay } from './useReplay';

type Scope = 'sprint' | 'all';

export default function TimeMachine({ data }: { data: TimelinePayload }) {
  const { timeline: real, sprints } = data;
  const now = useMemo(() => Date.now(), [real]);
  const [scenario, setScenario] = useState<WhatIfResult | null>(null);
  const [scenarioLabel, setScenarioLabel] = useState<string | null>(null);
  const [showScenario, setShowScenario] = useState(false);
  const timeline = scenario && showScenario ? scenario.timeline : real;
  const days = useMemo(() => projectDays(real, now), [real, now]);
  const { stateForDay } = useReplay(timeline, days);
  const [index, setIndex] = useState(() => Math.max(0, days.length - 1));
  const [playing, setPlaying] = useState(false);
  const [scope, setScope] = useState<Scope>('sprint');

  useEffect(() => setIndex(Math.max(0, days.length - 1)), [days.length]);

  // Play steps one day every 350 ms and stops on the last day.
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setIndex((i) => {
        if (i >= days.length - 1) {
          setPlaying(false);
          return i;
        }
        return i + 1;
      });
    }, 350);
    return () => window.clearInterval(id);
  }, [playing, days.length]);

  const day = days[index];
  const at = Math.min(endOfDay(day, OFFSET), now);
  const state = useMemo(() => stateForDay(index), [stateForDay, index]);
  const sprint = useMemo(() => sprintAt(sprints, at), [sprints, at]);
  const report = useMemo(() => (sprint ? sprintReport(timeline, sprint, now) : null), [timeline, sprint, now]);
  const ghost = useMemo(() => (sprint && scenario && showScenario ? sprintReport(real, sprint, now) : null), [real, sprint, scenario, showScenario, now]);
  const movedKeys = useMemo(() => new Set(scenario && showScenario ? scenario.moved.map((m) => m.key) : []), [scenario, showScenario]);
  const todays = useMemo(() => changesOn(timeline, day, OFFSET), [timeline, day]);
  const changedToday = useMemo(() => new Set(todays.map((c) => c.key)), [todays]);
  const blocked = useMemo(() => new Map(openBlocks(timeline, state).map((b) => [b.key, b.blockedBy])), [timeline, state]);

  const keys = useMemo(() => {
    const all = Object.keys(state.issues);
    const list = scope === 'sprint' && sprint ? all.filter((k) => state.issues[k].sprints.includes(sprint.id)) : all;
    return list.sort((a, b) => (timeline.issues[a]?.createdAt ?? 0) - (timeline.issues[b]?.createdAt ?? 0));
  }, [state, scope, sprint, timeline]);

  const sprintName = (id: number) => sprints.find((s) => s.id === id)?.name ?? `sprint ${id}`;
  const sprintDay = sprint?.startAt ? Math.floor((at - sprint.startAt) / 86_400_000) + 1 : null;

  const step = (d: number) => setIndex((i) => Math.min(days.length - 1, Math.max(0, i + d)));

  if (!days.length) return <section className="card empty"><p>This project has no issues to replay yet.</p></section>;

  return (
    <div className={`machine ${scenario && showScenario ? 'in-scenario' : ''}`}>
      <section className="readout" aria-live="polite">
        <div>
          <p className="date">{longDay(day)}</p>
          {scenario && showScenario && <p className="scenario-badge">What-if: {scenarioLabel}</p>}
          <p className="muted">
            {sprint ? `${sprint.name}, day ${sprintDay}` : 'Before the first sprint'} · {Object.keys(state.issues).length} issues ·{' '}
            {todays.length} {todays.length === 1 ? 'change' : 'changes'} this day
          </p>
        </div>
        <div className="transport">
          <button onClick={() => step(-1)} disabled={index === 0} aria-label="Previous day">‹</button>
          <button className="play" onClick={() => { if (index >= days.length - 1) setIndex(0); setPlaying((p) => !p); }}>
            {playing ? 'Pause' : 'Play'}
          </button>
          <button onClick={() => step(1)} disabled={index >= days.length - 1} aria-label="Next day">›</button>
        </div>
      </section>

      <TimeStrip timeline={timeline} days={days} sprints={sprints} index={index} onChange={(i) => { setPlaying(false); setIndex(i); }} />

      <div className="split">
        <div className="main">
          <div className="scope" role="radiogroup" aria-label="Which issues to show">
            <button role="radio" aria-checked={scope === 'sprint'} className={scope === 'sprint' ? 'on' : ''} onClick={() => setScope('sprint')}>
              {sprint ? sprint.name : 'Current sprint'}
            </button>
            <button role="radio" aria-checked={scope === 'all'} className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>
              All issues
            </button>
          </div>
          <Board timeline={timeline} state={state} keys={keys} changedToday={changedToday} blocked={blocked} moved={movedKeys} />
        </div>

        <aside className="rail">
          {report && (
            <section className="panel">
              <h2>{report.name} burndown</h2>
              <Burndown report={report} at={at} ghost={ghost} />
              <dl className="mini">
                <div><dt>Committed</dt><dd>{report.committed}</dd></div>
                <div><dt>Added later</dt><dd>{report.added}</dd></div>
                <div><dt>Completed</dt><dd>{report.completed}</dd></div>
                <div><dt>{sprint?.completeAt ? 'Carried over' : 'Still open'}</dt><dd>{report.carriedOver}</dd></div>
              </dl>
            </section>
          )}

          <WhatIfPanel
            timeline={real}
            sprints={sprints}
            days={days}
            now={now}
            result={scenario}
            showing={showScenario}
            onResult={(r, label) => { setScenario(r); setScenarioLabel(label); if (!r) setShowScenario(false); }}
            onShow={setShowScenario}
          />

          <section className="panel">
            <h2>Blocked on this day</h2>
            {blocked.size ? (
              <ul className="plain">
                {[...blocked].map(([k, by]) => (
                  <li key={k}><strong>{k}</strong> waits on {by.join(', ')}</li>
                ))}
              </ul>
            ) : (
              <p className="muted">Nothing is waiting on an open blocker.</p>
            )}
          </section>

          <section className="panel">
            <h2>What changed</h2>
            {todays.length ? (
              <ul className="feed">
                {todays.map((c) => (
                  <li key={c.id}>
                    <strong>{c.key}</strong> {describeChange(c, sprintName)}
                    {c.author && <span className="muted"> by {c.author}</span>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No changes on this day. Press play or drag the timeline.</p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
