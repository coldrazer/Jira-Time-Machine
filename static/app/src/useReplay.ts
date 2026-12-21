import { useMemo, useRef } from 'react';
import { advance, BoardState, dayKey, emptyState, endOfDay, Timeline } from '../../../src/engine';

export const OFFSET = -new Date().getTimezoneOffset();
const CHECKPOINT_EVERY = 7;

/** Every calendar day the project has existed, in the viewer's time zone. */
export function projectDays(t: Timeline, now: number): string[] {
  if (!t.end && !t.start) return [];
  const days: string[] = [];
  const last = dayKey(Math.max(t.end, now), OFFSET);
  for (let d = dayKey(t.start, OFFSET); ; ) {
    days.push(d);
    if (d >= last) break;
    d = dayKey(endOfDay(d, OFFSET) + 1, OFFSET);
  }
  return days;
}

/**
 * Replays to any day quickly: a checkpoint every 7 days is computed once, in order,
 * then any day is at most 6 days of changes away from one.
 */
export function useReplay(t: Timeline | null, days: string[]) {
  const checkpoints = useRef(new Map<number, BoardState>());
  useMemo(() => checkpoints.current.clear(), [t]);

  return useMemo(() => {
    const stateForDay = (index: number): BoardState => {
      if (!t) return emptyState();
      const cpIndex = Math.floor(index / CHECKPOINT_EVERY) * CHECKPOINT_EVERY;
      let base: BoardState = emptyState();
      let from = -CHECKPOINT_EVERY;
      for (let i = cpIndex; i >= 0; i -= CHECKPOINT_EVERY) {
        const cp = checkpoints.current.get(i);
        if (cp) {
          base = cp;
          from = i;
          break;
        }
      }
      for (let i = from + CHECKPOINT_EVERY; i <= cpIndex; i += CHECKPOINT_EVERY) {
        base = advance(t, base, endOfDay(days[i], OFFSET));
        checkpoints.current.set(i, base);
      }
      return advance(t, base, endOfDay(days[index], OFFSET));
    };
    return { stateForDay };
  }, [t, days]);
}
