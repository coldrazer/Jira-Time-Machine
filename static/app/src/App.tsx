import { useCallback, useEffect, useRef, useState } from 'react';
import { getStatus, startBuild, Status } from './api';

const BUSY = new Set(['discovering', 'changelogs']);
const fmt = (n: number) => n.toLocaleString();

function elapsed(from: number | null, to: number | null): string {
  if (!from) return '';
  const s = Math.max(0, Math.round(((to ?? Date.now()) - from) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

export default function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const timer = useRef<number>();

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

  const onBuild = async () => {
    setStarting(true);
    try {
      setStatus(await startBuild());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const busy = !!status && BUSY.has(status.phase);
  const pct = status && status.issues ? Math.round((status.changelogsDone / status.issues) * 100) : 0;

  return (
    <main className="tm">
      <header className="tm-head">
        <div>
          <h1>Time Machine</h1>
          <p className="muted">
            Replay {status ? <strong>{status.projectKey}</strong> : 'this project'} day by day from its issue history.
          </p>
        </div>
        <button className="primary" onClick={onBuild} disabled={busy || starting}>
          {busy ? 'Building…' : status?.phase === 'ready' ? 'Rebuild history' : 'Build history'}
        </button>
      </header>

      {error && <div className="banner danger">{error}</div>}
      {status?.phase === 'failed' && <div className="banner danger">{status.error}</div>}

      {status && status.phase !== 'idle' && (
        <section className="card">
          <div className="steps">
            <Step label="Find issues and sprints" state={status.phase === 'discovering' ? 'active' : 'done'} />
            <Step
              label="Read every changelog"
              state={status.phase === 'discovering' ? 'todo' : status.phase === 'changelogs' ? 'active' : 'done'}
            />
            <Step label="Ready to replay" state={status.phase === 'ready' ? 'done' : 'todo'} />
          </div>
          <div className="bar" aria-label={`${pct}% of changelogs read`}>
            <div className="fill" style={{ width: `${status.phase === 'ready' ? 100 : pct}%` }} />
          </div>
          <dl className="stats">
            <Stat label="Issues" value={fmt(status.issues)} />
            <Stat label="Changelogs read" value={`${fmt(status.changelogsDone)} / ${fmt(status.issues)}`} />
            <Stat label="Events" value={fmt(status.events)} />
            <Stat label="Sprints" value={fmt(status.sprints)} />
            <Stat label="Time" value={elapsed(status.startedAt, busy ? null : status.updatedAt)} />
          </dl>
        </section>
      )}

      {status?.phase === 'idle' && (
        <section className="card empty">
          <p>
            Build history once to read every issue's changelog. Large projects take a few minutes; you can leave this page
            and come back.
          </p>
        </section>
      )}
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
