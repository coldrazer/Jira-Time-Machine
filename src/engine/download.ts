import { unpackChanges, type PackedChanges } from './pack';
import { assembleTimeline } from './replay';
import type { Change, IssueMeta, Timeline } from './types';
import type { SprintLike } from './metrics';

export interface Cursor {
  revision: string;
  offset: number;
  issueOffset: number;
}

export interface TimelinePage {
  projectKey: string;
  issues: IssueMeta[];
  changes: PackedChanges;
  categories: Timeline['categories'];
  sprints: Array<SprintLike & { state: string }>;
  next: Cursor | null;
}

/** No data is published to the UI until every page has passed the server's visibility checks. */
export async function downloadTimeline(fetchPage: (cursor?: Cursor) => Promise<TimelinePage>) {
  const issues: Timeline['issues'] = {};
  const categories: Timeline['categories'] = {};
  const changes: Change[] = [];
  const sprints = new Map<number, TimelinePage['sprints'][number]>();
  let page = await fetchPage();
  for (;;) {
    for (const issue of page.issues) issues[issue.key] = issue;
    for (const c of unpackChanges(page.changes, changes.length)) changes.push(c);
    for (const [label, category] of Object.entries(page.categories)) {
      if (category !== 'unknown' || !categories[label]) categories[label] = category;
    }
    for (const sprint of page.sprints) sprints.set(sprint.id, sprint);
    if (!page.next) break;
    page = await fetchPage(page.next);
  }
  return {
    projectKey: page.projectKey, source: 'jira' as const,
    timeline: assembleTimeline(issues, changes, categories),
    sprints: [...sprints.values()].sort((a,b) => (a.startAt ?? 0) - (b.startAt ?? 0)),
  };
}
