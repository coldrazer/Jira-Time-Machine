import { requireProject } from './access';
import { buildSample } from './engine/sample';
import { buildTimeline } from './engine';
import { ensureSchema } from './db/schema';
import { dayKey, findSprint, projectOnDay, sprintStory, whatIfSummary } from './engine';
import { loadTimeline } from './store';

// Rovo action handlers. Inputs come from the model and may be wrong, so each one is checked:
// the project must have stored history, and the asking user must be able to browse it in Jira.

type Payload = Record<string, any> & { context?: { jira?: { issueKey?: string; projectKey?: string } } };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function projectKeyFrom(payload: Payload): string {
  const fromInput = typeof payload.projectKey === 'string' ? payload.projectKey.trim().toUpperCase() : '';
  const ctx = payload.context?.jira;
  const fromContext = ctx?.projectKey ?? (ctx?.issueKey ? ctx.issueKey.split('-')[0] : '');
  const key = fromInput || fromContext;
  if (!/^[A-Z][A-Z0-9_]{0,63}$/.test(key)) throw new Error('Tell me which Jira project, by its key (for example KAN).');
  return key;
}

async function load(payload: Payload) {
  await ensureSchema();
  const projectKey = projectKeyFrom(payload);
  await requireProject(projectKey);
  if (payload.sample === true) {
    const s = buildSample((projectKey + 'DEMO').slice(0, 40));
    return { projectKey, timeline: buildTimeline(s.issues, s.events, s.fields), sprints: s.sprints, sampleData: true };
  }
  const data = await loadTimeline(projectKey);
  return { projectKey, ...data, sampleData: false };
}

async function answer<T>(action: string, fn: () => Promise<T>): Promise<T | { error: string }> {
  try {
    const result = await fn();
    console.info('Time Machine: agent action completed', action);
    return result;
  } catch (err) {
    console.warn('Time Machine: agent action failed', action);
    return { error: (err as Error).message };
  }
}

export const stateOnDate = (payload: Payload) =>
  answer('state-on-date', async () => {
    const { projectKey, timeline, sprints, sampleData } = await load(payload);
    const date = String(payload.date ?? '').trim() || dayKey(Date.now());
    if (!DAY.test(date)) throw new Error('Give the date as YYYY-MM-DD.');
    return { projectKey, sampleData, ...projectOnDay(timeline, sprints, date) };
  });

export const explainSprint = (payload: Payload) =>
  answer('explain-sprint', async () => {
    const { projectKey, timeline, sprints, sampleData } = await load(payload);
    const sprint = findSprint(sprints, payload.sprintName ? String(payload.sprintName) : undefined, Date.now());
    if (!sprint) throw new Error(`No sprint called "${payload.sprintName}" in ${projectKey}. Sprints: ${sprints.map((s) => s.name).join(', ')}.`);
    return { projectKey, sampleData, ...sprintStory(timeline, sprint, Date.now()) };
  });

export const runWhatIf = (payload: Payload) =>
  answer('run-what-if', async () => {
    const { projectKey, timeline, sprints, sampleData } = await load(payload);
    const issue = String(payload.issueKey ?? '').trim().toUpperCase();
    const date = String(payload.date ?? '').trim();
    if (!issue) throw new Error('Which issue should finish at a different time?');
    if (!DAY.test(date)) throw new Error('Give the new finish date as YYYY-MM-DD.');
    return { projectKey, sampleData, ...whatIfSummary(timeline, sprints, issue, date, Date.now()) };
  });
