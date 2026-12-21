<p align="center">
  <img src="docs/figures/banner.svg" alt="Jira Time Machine: replay any Jira project day by day, then ask what if" width="100%">
</p>

<p align="center">
  <a href="https://github.com/coldrazer/Jira-Time-Machine/actions/workflows/ci.yml"><img src="https://github.com/coldrazer/Jira-Time-Machine/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/Atlassian-Forge-0C66E4" alt="Atlassian Forge">
  <img src="https://img.shields.io/badge/Codegeist-2026-6E5DC6" alt="Codegeist 2026">
  <img src="https://img.shields.io/badge/license-Apache--2.0-44546F" alt="Apache 2.0 license">
</p>

**Jira Time Machine** is a Forge app for Jira Cloud. It rebuilds a project's whole history from its issue changelogs, so you can drag through it one day at a time and watch the board, the burndown and the blockers change. Then you can change one moment, for example "what if this blocker had closed five days earlier?", and see which issues move and how every sprint's totals change.

Built for [Atlassian Codegeist 2026](https://codegeist2026.devpost.com/), in the Apps for Software Teams category.

## What it does

| | |
| --- | --- |
| **Replay** | A date readout and a scrubber with one bar per day, sized by how much changed. Drag it, use the arrow keys, or press Play. |
| **Board on any day** | The sprint as it stood that day: every card in its column, cards that changed that day outlined, blocked cards marked with what they wait on. |
| **Sprint health** | Burndown with an ideal line and a scope line, plus committed, added mid-sprint, completed and carried-over points. |
| **Blockers and changes** | Which issues were waiting on an open blocker, and every change that day in plain words ("moved to In Review by Chloe Park"). |
| **What-if** | Pick an issue and the day it could have finished. Compare sprint totals after moving dependent work earlier, subject to its other blockers and creation date. |
| **Rovo agent** | Ask "when did Sprint 2 go off track?" or "what if KAN-12 had been done on Nov 19?" in Rovo. Three read-only actions answer from the replayed history and check that you can browse the project. |
| **Sample history** | Jira's API can't backdate changelog entries, so the app can generate four sprints of a made-up team's history for a demo. It is labelled "Sample data" and generated in the current tab. |

## The what-if, in figures

All figures below are drawn by `npm run figures` from the built-in sample history, with the same engine the app runs. They are charts, not screenshots of the app.

<p align="center"><img src="docs/figures/activity.svg" alt="Changes per day across four sprints" width="100%"></p>

In the sample project, one API token issue blocked three others for a week. Closing it five days earlier changes Sprint 2 like this:

<p align="center"><img src="docs/figures/burndown-what-if.svg" alt="Sprint 2 burndown, real and what-if" width="100%"></p>

<p align="center"><img src="docs/figures/sprints-what-if.svg" alt="Completed points per sprint, real and what-if" width="100%"></p>

Sprint 3 drops by the same 3 points: in the what-if, that work is no longer carried over into it.

## Ask the Rovo agent

The **Time Machine** agent has three read-only actions: `state-on-date`, `explain-sprint` and `run-what-if`. Each one loads the stored history, checks that the person asking can browse the project in Jira, and returns facts that Rovo turns into a reply. Below are the facts they return for the sample project.

<p align="center"><img src="docs/figures/agent-answers.svg" alt="Three questions and the facts the agent's actions return" width="100%"></p>

## Access and upgrades

Project administrators and global Jira administrators can start builds for projects they can browse. On each timeline or Rovo request the app checks project access and verifies cached issue IDs and keys through Jira as the viewer. It excludes hidden issues and links before calculating metrics. Progress shows the phase and elapsed time. Refresh an open page to recheck access to an already downloaded replay.

Sample history stays in memory. Explicitly ask Rovo to use sample data for your project to try the demo. What-if supports bringing completion forward. For historical statuses the engine uses Jira status IDs where available. Retired categories may remain unknown.

**Upgrading an existing installation requires one rebuild per project.** The new tables isolate builds by project and generation. After a successful build the app publishes the new history and attempts to remove obsolete generations and legacy cached rows for that project. Failed builds leave the last published generation available. The app retains issue summaries, current replay fields, tracked changes and author display names until replacement. Jira data is unchanged.

## How it works

```mermaid
flowchart LR
  Jira[(Jira Cloud<br/>search, changelogs, sprints)]
  subgraph Forge
    Resolver[Resolver<br/>25 s, reads only]
    Issues[ingest-issues consumer<br/>900 s]
    Logs[ingest-changelogs consumer<br/>900 s]
    SQL[(Forge SQL<br/>event log)]
  end
  Page[Project page<br/>Custom UI + replay engine]
  Rovo[Rovo agent<br/>3 actions]

  Page -- Build history --> Resolver
  Resolver -- queue job --> Issues
  Issues -- pages issues --> Jira
  Issues -- 50-issue batches --> Logs
  Logs -- changelogs --> Jira
  Issues --> SQL
  Logs --> SQL
  Resolver -- timeline --> Page
  SQL --> Resolver
  Rovo -- asks --> SQL
```

- **Ingest runs in the background.** The resolver only starts a job and reports progress, so it stays inside Forge's 25-second limit. Two async consumers with 900-second budgets page every issue and every changelog, checkpoint as they go, and re-queue themselves on a rate limit or a long project.
- **One event log is the source of truth.** Each tracked change is a row in `tm_build_event`. Inserts ignore duplicates, so retries never double count.
- **Jira never records starting values**, so the engine works backwards: it takes each issue's current state and undoes its changes, newest first, to find the state it was created in. A test replays every sample issue forward again and checks it lands exactly on today's state.
- **Replay happens in the browser.** The page downloads and joins the timeline pages, then replays with the same TypeScript engine, caching a checkpoint every seven days, so scrubbing never waits on the server.
- **The download is paginated.** Each response contains at most 10,000 source changes and 4,000,000 serialized UTF-8 bytes, below Forge's 5 MB limit. Each page rechecks issue visibility. If the build or visible set changes, reload to start again. The chart compares plain and packed representations of a single timeline.

  <img src="docs/figures/payload-size.svg" alt="Timeline download size, plain and packed, against the 5 MB limit" width="100%">

- **What-if forks the log.** Work that started within 36 hours of the last blocker finishing can move earlier. It keeps its observed delay after unblocking and its duration. An unresolved prerequisite prevents an advance. The simulation also respects issue creation dates and recomputes sprint carry-over.

## Install and run

You need Node 22, the [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/) and a Jira Cloud site where you are an admin.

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

As a project or Jira administrator with browse access, open your project, choose **Time Machine** in the project sidebar, and press **Build history**. To try it without real history, press **Load sample history**.

After code changes: `npm run build:ui && forge deploy`. Use `forge tunnel` for live backend logs.

## Develop

```bash
npm test             # Unit tests for ingest, replay engine, metrics, what-if, agent answers, edge cases
npm run typecheck
npm run figures      # redraw the README banner and charts from the sample history
```

```
src/
  engine/        replay engine, metrics, what-if, sample history (no Forge imports)
  ingest/        background consumers and changelog normalising
  agent.ts       Rovo action handlers
  db/            Forge SQL schema and helpers
  resolvers.ts   functions the page calls
static/app/      the project page (React, Vite)
scripts/         figure renderer
test/            unit tests
docs/            build plan and figures
```

## Status

| Phase | What | State |
| --- | --- | --- |
| 1 to 3 | Forge scaffold, issue and sprint discovery, changelog ingest | Done |
| 4 to 5 | Replay engine, sample history, sprint metrics | Done |
| 6 | Timeline page | Done |
| 7 | What-if replays | Done |
| 8 | Rovo agent with three actions | Done |
| 9 | Hardening: packed timeline, edge-case tests, error states | Done |
| 10 | Demo script and Devpost draft | Done |

The full plan is in [docs/PLAN.md](docs/PLAN.md). The demo script is in [docs/DEMO.md](docs/DEMO.md) and the Devpost draft in [docs/DEVPOST.md](docs/DEVPOST.md).

## License

[Apache 2.0](LICENSE)
