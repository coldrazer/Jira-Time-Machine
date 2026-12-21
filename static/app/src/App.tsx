import { useCallback, useEffect, useRef, useState } from 'react';
import { getStatus, getTimeline, loadSample, startBuild, Status, TimelinePayload } from './api';
import TimeMachine from './TimeMachine';

const BUSY = new Set(['discovering', 'changelogs']);
const fmt = (n: number) => n.toLocaleString();

function elapsed(from: number | null, to: number | null): string {
  if (!from) return '';
  const s = Math.max(0, Math.round(((to ?? Date.now()) - from) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

export default function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [timeline, setTimeline] = useState<TimelinePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<null | 'build' | 'sample' | 'timeline'>(null);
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
    if (status?.phase !== 'ready') return;
    run('timeline', getTimeline).then((t) => t && setTimeline(t));
  }, [status?.phase, status?.startedAt, run]);

  const busy = !!status && BUSY.has(status.phase);
  const onBuild = async () => {
    setTimeline(null);
    const s = await run('build', startBuild);
    if (s) setStatus(s);
  };
  const onSample = async () => {
    setTimeline(null);
    const s = await run('sample', loadSample);
    if (s) setStatus(s);
  };
  const pct = status && status.issues ? Math.round((status.changelogsDone / status.issues) * 100) : 0;
  const ready = status?.phase === 'ready';

  return (
    <main className="tm">
      <header className="tm-head">
        <div>
          <h1>Time Machine</h1>
          <p className="muted">
            {status?.source === 'sample' && ready ? (
              <span className="sample">Sample data</span>
            ) : null}
            Replay {status ? status.projectKey : 'this project'} day by day from its issue history.
          </p>
        </div>
        <div className="actions">
          <button className="secondary" onClick={onSample} disabled={busy || !!working}>
            {working === 'sample' ? 'Loading sample…' : 'Load sample history'}
          </button>
          <button className="primary" onClick={onBuild} disabled={busy || !!working}>
            {busy || working === 'build' ? 'Building…' : ready && status?.source === 'jira' ? 'Rebuild history' : 'Build history'}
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
          <div className="bar" aria-label={`${pct}% of changelogs read`}>
            <div className="fill" style={{ width: `${pct}%` }} />
          </div>
          <dl className="stats">
            <Stat label="Issues" value={fmt(status.issues)} />
            <Stat label="Changelogs read" value={`${fmt(status.changelogsDone)} / ${fmt(status.issues)}`} />
            <Stat label="Events" value={fmt(status.events)} />
            <Stat label="Sprints" value={fmt(status.sprints)} />
            <Stat label="Time" value={elapsed(status.startedAt, null)} />
          </dl>
        </section>
      )}

      {status && (status.phase === 'idle' || status.phase === 'failed') && (
        <section className="card empty">
          <p>
            Press Build history to read every issue's changelog in this project; large projects take a few minutes and you
            can leave the page. To see how it works first, load the sample history: four sprints of a made-up team, stored
            for this project only.
          </p>
        </section>
      )}

      {ready && !timeline && working === 'timeline' && <p className="muted">Loading the timeline…</p>}
      {ready && !timeline && !working && error && (
        <section className="card empty">
          <p>The timeline didn't load. Press Rebuild history, or reload the page to try again.</p>
        </section>
      )}
      {ready && timeline && <TimeMachine data={timeline} />}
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

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
