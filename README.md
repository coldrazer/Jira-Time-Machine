# Jira Time Machine

A Forge app for Jira that rebuilds a project's history from its issue changelogs, so you can scrub through it day by day and ask "what if this blocker had closed a week earlier?". Built for Atlassian Codegeist 2026.

## Status

| Phase | What | State |
| --- | --- | --- |
| 1 | Forge scaffold, project page, Forge SQL schema | Done |
| 2 | Issue and sprint discovery | Done |
| 3 | Changelog ingest (bulk fetch with per-issue fallback) | Done |
| 4 | Replay engine and sample history | Done |
| 5 | Sprint metrics, blockers, cycle times | Done |
| 6 | Timeline UI: scrubber, board, burndown, day feed | Done |
| 7 | What-if replays through the blocker chain | Done |
| 8 to 10 | Rovo agent, hardening, docs | Planned |

The full plan is in [docs/PLAN.md](docs/PLAN.md).

## How it works

- **Project page** (`jira:projectPage`, Custom UI in `static/app`): a "Build history" button and live progress.
- **Resolver** (`src/resolvers.ts`): starts a build and reports progress. It never pages Jira itself, so it stays inside the 25 s resolver limit.
- **`ingest-issues` consumer** (`src/ingest/issues.ts`, 900 s): finds the sprint and story point fields, loads every scrum board's sprints, pages every issue with `/rest/api/3/search/jql`, stores each issue's current state, and queues changelog work in 50-issue batches.
- **`ingest-changelogs` consumer** (`src/ingest/changelogs.ts`, 900 s): reads changelogs with `POST /rest/api/3/changelog/bulkfetch`, falls back to `GET /rest/api/3/issue/{key}/changelog` if the bulk endpoint refuses, and writes one row per changed field.
- **Forge SQL** (`src/db/schema.ts`): `tm_event` is the append-only source of truth; `tm_issue`, `tm_sprint`, `tm_snapshot`, `tm_job` and `tm_scenario` are derived. Inserts ignore duplicates, so retries and re-queued batches are safe.
- **Replay engine** (`src/engine`, plain TypeScript): works back from each issue's current state to its state at creation, then replays forward to any moment. The page loads the timeline once and replays in the browser, so scrubbing is instant.
- **Page**: a date readout, a scrubber with one bar per day sized by how much changed, sprint bands, a board for the sprint at that date, the sprint's burndown with a playhead, open blockers, and the day's changes. Arrow keys move a day at a time; Play steps through the days.
- **What-if** (`src/engine/whatif.ts`): pick an issue and the day it could have finished. Its later workflow moves collapse onto that day; each issue it blocked that started right after it finished moves earlier by the same gap, down the chain; carry-over into the next sprint is dropped where an issue now finishes in time. The page shows which issues move, the sprint totals before and after, and lets you scrub the what-if history with the real burndown as a dashed line.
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

No project with real history on your site? Press **Load sample history** instead. Jira's API can't backdate changelog entries, so the app can generate four sprints of a made-up team's history for that project. The page labels it "Sample data", and it is stored only in the app, never written to Jira.

After code changes: `npm run build:ui && forge deploy`. Use `forge tunnel` for live backend logs while testing.

## Tests

```bash
npm test          # unit tests for the ingest helpers
npm run typecheck
```
