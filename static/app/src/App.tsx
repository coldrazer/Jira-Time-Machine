import { useCallback, useEffect, useRef, useState } from 'react';
import { getStatus, getTimeline, startBuild, Status, TimelinePayload } from './api';
import { buildSample } from '../../../src/engine/sample';
import { buildTimeline } from '../../../src/engine';
import TimeMachine from './TimeMachine';

const BUSY = new Set(['discovering', 'changelogs']);


function elapsed(from: number | null, to: number | null): string {
  if (!from) return '';
  const s = Math.max(0, Math.round(((to ?? Date.now()) - from) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

export default function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [timeline, setTimeline] = useState<TimelinePayload | null>(null);
  const [sample, setSample] = useState<TimelinePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<null | 'build' | 'timeline'>(null);
  const timer = useRef<number>();

  const run = useCallback(async <T,>(kind: typeof working, fn: () => Promise<T>): Promise<T | null> => {
    setWorking(kind);
    try {
      const out = await fn();
      setError(null);
      return out;
    } catch (e) {
      setError((e as Error).message);
      return null;
    } finally {
      setWorking(null);
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      setStatus(await getStatus());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Poll only while a build runs.
  useEffect(() => {
    window.clearInterval(timer.current);
    if (status && BUSY.has(status.phase)) timer.current = window.setInterval(refresh, 2000);
    return () => window.clearInterval(timer.current);
  }, [status?.phase, refresh]);

  // Load the replay once history is ready, and again after every rebuild.
  useEffect(() => {
    if (!status?.published) return;
    let active = true;
    run('timeline', getTimeline).then(t => { if (active) setTimeline(t); });
    return () => { active = false; };
  }, [status?.published, run]);

  const busy = !!status && BUSY.has(status.phase);
  const onBuild = async () => {
    setSample(null);
    const s = await run('build', startBuild);
    if (s) setStatus(s);
  };
  const onSample = () => {
    if (sample) return setSample(null);
    if (!status) return;
    const data = buildSample((status.projectKey + 'DEMO').slice(0, 40));
    setSample({ projectKey: status.projectKey, source: 'sample', sprints: data.sprints,
      timeline: buildTimeline(data.issues, data.events, data.fields) });
  };
  const ready = !!status?.published;
  const display = sample ?? timeline;

  return (
    <main className="tm">
      <header className="tm-head">
        <div>
          <h1>Time Machine</h1>
          <p className="muted">
            {sample ? (
              <span className="sample">Sample data</span>
            ) : null}
            Replay {status ? status.projectKey : 'this project'} day by day from its issue history.
          </p>
        </div>
        <div className="actions">
          <button className="secondary" onClick={onSample} disabled={!status || !!working}>
            {sample ? 'Return to project' : 'Load sample history'}
          </button>
          <button className="primary" onClick={onBuild} disabled={!status?.canBuild || busy || !!working}
            title={status?.canBuild ? undefined : 'Requires a project or Jira administrator with project access'}>
            {busy || working === 'build' ? 'Building…' : ready ? 'Rebuild history' : 'Build history'}
          </button>
        </div>
      </header>

      {error && <div className="banner danger">{error}</div>}
      {status?.phase === 'failed' && <div className="banner danger">{status.error}</div>}

      {status && busy && (
        <section className="card">
          <div className="steps">
            <Step label="Find issues and sprints" state={status.phase === 'discovering' ? 'active' : 'done'} />
            <Step label="Read every changelog" state={status.phase === 'discovering' ? 'todo' : 'active'} />
            <Step label="Ready to replay" state="todo" />
          </div>
          <p>Elapsed time {elapsed(status.startedAt, null)}</p>
        </section>
      )}

      {!display && status && (status.phase === 'idle' || status.phase === 'failed') && (
        <section className="card empty">
          <p>
            A project or Jira administrator with project access can build history. Anyone can try four sample sprints in this tab.
          </p>
        </section>
      )}

      {ready && !display && working === 'timeline' && <p className="muted">Loading the timeline…</p>}
      {ready && !display && !working && error && (
        <section className="card empty">
          <p>The timeline didn't load. Press Rebuild history, or reload the page to try again.</p>
        </section>
      )}
      {display && <TimeMachine key={sample ? "sample" : status?.published ?? "jira"} data={display} />}
    </main>
  );
}

function Step({ label, state }: { label: string; state: 'todo' | 'active' | 'done' }) {
  return (
    <div className={`step ${state}`}>
      <span className="dot" />
      {label}
    </div>
  );
}
