import { useMemo } from 'react';
import { dayKey, Timeline } from '../../../src/engine';
import type { SprintInfo } from './api';
import { shortDay } from './describe';
import { OFFSET } from './useReplay';

interface Props {
  timeline: Timeline;
  days: string[];
  sprints: SprintInfo[];
  index: number;
  onChange: (index: number) => void;
}

const W = 1000;
const H = 96;
const BAR_TOP = 22;
const BAR_H = 52;

/**
 * The scrubber: one column per day, its height the number of changes that day,
 * sprint windows banded behind it, and a playhead you drag or move with the arrow keys.
 */
export default function TimeStrip({ timeline, days, sprints, index, onChange }: Props) {
  const counts = useMemo(() => {
    const byDay = new Map<string, number>();
    for (const c of timeline.changes) {
      const d = dayKey(c.at, OFFSET);
      byDay.set(d, (byDay.get(d) ?? 0) + 1);
    }
    return days.map((d) => byDay.get(d) ?? 0);
  }, [timeline, days]);

  const max = Math.max(1, ...counts);
  const step = W / Math.max(1, days.length);
  const x = (i: number) => i * step;
  const dayIndex = (at: number | null) => (at === null ? -1 : days.indexOf(dayKey(at, OFFSET)));
  const ticks = days.map((d, i) => ({ d, i })).filter(({ d }) => d.endsWith('-01') || d.endsWith('-15'));

  return (
    <div className="strip">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        {sprints.map((s, n) => {
          const a = dayIndex(s.startAt);
          const b = dayIndex(s.completeAt ?? s.endAt);
          if (a < 0) return null;
          const end = b < 0 ? days.length - 1 : b;
          return (
            <g key={s.id}>
              <rect className={`band ${n % 2 ? 'odd' : ''}`} x={x(a)} y={BAR_TOP - 6} width={x(end + 1) - x(a)} height={BAR_H + 6} />
            </g>
          );
        })}
        {counts.map((c, i) => {
          const h = c ? Math.max(2, (c / max) * BAR_H) : 0;
          return (
            <rect
              key={i}
              className={i <= index ? 'daybar past' : 'daybar'}
              x={x(i) + step * 0.15}
              y={BAR_TOP + BAR_H - h}
              width={step * 0.7}
              height={h}
            />
          );
        })}
        <line className="playhead" x1={x(index) + step / 2} x2={x(index) + step / 2} y1={8} y2={BAR_TOP + BAR_H + 4} />
      </svg>
      <div className="strip-labels" aria-hidden="true">
        {sprints.map((s) => {
          const a = dayIndex(s.startAt);
          return a < 0 ? null : (
            <span key={s.id} className="sprint-label" style={{ left: `${(a / days.length) * 100}%` }}>
              {s.name}
            </span>
          );
        })}
        {ticks.map(({ d, i }) => (
          <span key={d} className="tick" style={{ left: `${((i + 0.5) / days.length) * 100}%` }}>
            {shortDay(d)}
          </span>
        ))}
      </div>
      <input
        className="scrub"
        type="range"
        min={0}
        max={Math.max(0, days.length - 1)}
        value={index}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label="Date"
        aria-valuetext={days[index]}
      />
    </div>
  );
}
