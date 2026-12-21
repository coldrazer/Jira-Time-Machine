import { invoke } from '@forge/bridge';

export type Phase = 'idle' | 'discovering' | 'changelogs' | 'ready' | 'failed';

export interface Status {
  projectKey: string;
  phase: Phase;
  startedAt: number | null;
  updatedAt: number | null;
  error: string | null;
  issues: number;
  changelogsDone: number;
  events: number;
  sprints: number;
}

// invoke() returns the resolver's value as is unless metadata was requested.
async function call<T>(key: string, payload?: Record<string, unknown>): Promise<T> {
  return (await invoke<T>(key, payload)) as T;
}

export const getStatus = () => call<Status>('getStatus');
export const startBuild = () => call<Status>('startBuild');
