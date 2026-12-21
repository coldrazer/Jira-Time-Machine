import type { SprintReport } from '../../../src/engine';

const W = 320;
const H = 150;
const PAD = { l: 28, r: 8, t: 10, b: 20 };

/** Remaining points per day against the straight line from committed to zero, with the playhead. */
export default function Burndown({ report, at, ghost }: { report: SprintReport; at: number; ghost?: SprintReport | null }) {
  const pts = report.burndown;
  if (pts.length < 2) return null;
  const t0 = pts[0].at;
  const t1 = Math.max(pts[pts.length - 1].at, report.idealEnd);
  const top = Math.max(1, ...pts.map((p) => Math.max(p.scope, p.remaining)), ...(ghost?.burndown ?? []).map((p) => p.scope));
  const X = (t: number) => PAD.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - PAD.l - PAD.r);
  const Y = (v: number) => PAD.t + (1 - v / top) * (H - PAD.t - PAD.b);
  const path = (series: SprintReport['burndown'], key: 'remaining' | 'scope') => series.map((p, i) => `${i ? 'L' : 'M'}${X(p.at).toFixed(1)} ${Y(p[key]).toFixed(1)}`).join('');
  const playX = X(Math.min(Math.max(at, t0), t1));

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="burndown" role="img" aria-label={`${report.name} burndown`}>
      {ghost && <title>Dashed purple line: what really happened</title>}
      <line className="axis" x1={PAD.l} x2={W - PAD.r} y1={Y(0)} y2={Y(0)} />
      <text className="axis-label" x={PAD.l - 6} y={Y(top) + 4} textAnchor="end">{top}</text>
      <text className="axis-label" x={PAD.l - 6} y={Y(0) + 4} textAnchor="end">0</text>
      <line className="ideal" x1={X(t0)} y1={Y(report.committed)} x2={X(report.idealEnd)} y2={Y(0)} />
      <path className="scope-line" d={path(pts, 'scope')} />
      {ghost && <path className="ghost" d={path(ghost.burndown, 'remaining')} />}
      <path className="remaining" d={path(pts, 'remaining')} />
      <line className="playhead" x1={playX} x2={playX} y1={PAD.t} y2={Y(0)} />
    </svg>
  );
}
