# Jira Time Machine

A Forge app for Jira that rebuilds a project's history from its issue changelogs, so you can scrub through it day by day and ask "what if this blocker had closed a week earlier?". Built for Atlassian Codegeist 2026.

## Status

| Phase | What | State |
| --- | --- | --- |
| 1 | Forge scaffold, project page, Forge SQL schema | Done |
| 2 | Issue and sprint discovery | Done |
| 3 | Changelog ingest (bulk fetch with per-issue fallback) | Done |
| 4 | Replay engine | Next |
| 5 to 10 | Metrics, timeline UI, what-if, Rovo agent, hardening, docs | Planned |

The full plan is in [docs/PLAN.md](docs/PLAN.md).

## How it works

- **Project page** (`jira:projectPage`, Custom UI in `static/app`): a "Build history" button and live progress.
- **Resolver** (`src/resolvers.ts`): starts a build and reports progress. It never pages Jira itself, so it stays inside the 25 s resolver limit.
- **`ingest-issues` consumer** (`src/ingest/issues.ts`, 900 s): finds the sprint and story point fields, loads every scrum board's sprints, pages every issue with `/rest/api/3/search/jql`, stores each issue's current state, and queues changelog work in 50-issue batches.
- **`ingest-changelogs` consumer** (`src/ingest/changelogs.ts`, 900 s): reads changelogs with `POST /rest/api/3/changelog/bulkfetch`, falls back to `GET /rest/api/3/issue/{key}/changelog` if the bulk endpoint refuses, and writes one row per changed field.
- **Forge SQL** (`src/db/schema.ts`): `tm_event` is the append-only source of truth; `tm_issue`, `tm_sprint`, `tm_snapshot`, `tm_job` and `tm_scenario` are derived. Inserts ignore duplicates, so retries and re-queued batches are safe.
- Rate limits (HTTP 429) re-queue the same work with Jira's `Retry-After` delay. Work that nears the time budget re-queues itself with a cursor.

## Set up and deploy

You need Node 22, the Forge CLI and a Jira Cloud site where you are an admin.

```bash
npm install -g @forge/cli
forge login

git clone https://github.com/coldrazer/Jira-Time-Machine.git
cd Jira-Time-Machine
npm install
npm --prefix static/app install
npm run build:ui

forge register          # first time only; writes your app id into manifest.yml
forge deploy
forge install --product jira --site YOUR-SITE.atlassian.net
```

Then open any Jira project, choose **Time Machine** in the project sidebar (under Apps), and press **Build history**.

After code changes: `npm run build:ui && forge deploy`. Use `forge tunnel` for live backend logs while testing.

## Tests

```bash
npm test          # unit tests for the ingest helpers
npm run typecheck
```
