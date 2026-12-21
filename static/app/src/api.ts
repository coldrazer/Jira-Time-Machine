import { invoke } from '@forge/bridge';
import type { Timeline } from '../../../src/engine';
import { PackedTimeline, unpackTimeline } from '../../../src/engine/pack';

export type Phase = 'idle' | 'discovering' | 'changelogs' | 'ready' | 'failed';

export interface Status {
  projectKey: string;
  phase: Phase;
  source: 'jira' | 'sample';
  startedAt: number | null;
  updatedAt: number | null;
  error: string | null;
  issues: number;
  changelogsDone: number;
  events: number;
  sprints: number;
}

export interface SprintInfo {
  id: number;
  name: string;
  state: string;
  startAt: number | null;
  endAt: number | null;
  completeAt: number | null;
}

export interface TimelinePayload {
  projectKey: string;
  source: 'jira' | 'sample';
  sprints: SprintInfo[];
  timeline: Timeline;
}

// invoke() returns the resolver's value as is unless metadata was requested.
async function call<T>(key: string, payload?: Record<string, unknown>): Promise<T> {
  return (await invoke<T>(key, payload)) as T;
}

export const getStatus = () => call<Status>('getStatus');
export const startBuild = () => call<Status>('startBuild');
export const loadSample = () => call<Status>('loadSample');
export async function getTimeline(): Promise<TimelinePayload> {
  const raw = await call<Omit<TimelinePayload, 'timeline'> & { timeline: PackedTimeline }>('getTimeline');
  return { ...raw, timeline: unpackTimeline(raw.timeline) };
}
