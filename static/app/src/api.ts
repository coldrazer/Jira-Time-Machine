import { invoke } from '@forge/bridge';
import type { Timeline } from '../../../src/engine';
import { downloadTimeline, type TimelinePage } from '../../../src/engine/download';

export type Phase = 'idle' | 'discovering' | 'changelogs' | 'ready' | 'failed';

export interface Status {
  projectKey: string;
  canBuild: boolean;
  phase: Phase;
  published: string | null;
  startedAt: number | null;
  updatedAt: number | null;
  error: string | null;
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
export async function getTimeline(): Promise<TimelinePayload> {
  return downloadTimeline(cursor => call<TimelinePage>('getTimeline', cursor ? { cursor } : {}));
}
