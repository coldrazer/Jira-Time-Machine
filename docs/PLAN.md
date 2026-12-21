# Jira Time Machine: 10-phase build plan

Dec 20, 2026 · @Christopher

## Overview

Time Machine ships as a Jira project page that replays a project’s history day by day from issue changelogs, plus a what-if mode that moves one event and recomputes what follows. Submission is due **Tue Dec 22, 2026 at 12:00 PM PT**, about 42 hours from this plan.

- **What it does:** ingest every issue’s changelog, build one ordered event log, rebuild the board at any date, scrub a slider to watch the sprint unfold, then ask “what if this blocker had closed on Dec 3?” and see the new sprint finish date and dependency chain.
- **Category:** Apps for Software Teams.
- **Bonus to aim for:** Best Agents, with a Rovo agent whose actions query the timeline (“when did this sprint go off track?”). MCP and Teamwork Graph are stretch only.
- **Why it’s hard:** paging thousands of changelog entries inside short function limits, replaying events in the right order when fields change together, and recomputing a dependency chain fast enough to feel live.

## Forge limits this plan relies on

The 25-second limit on resolvers is the one that shapes the design: all heavy ingest runs in async event consumers, which can run up to 900 seconds. Figures below are from Atlassian’s docs, read Dec 20, 2026.

| Limit | Value | What it means here |
| --- | --- | --- |
| Resolver (UI call) runtime | 25 s | The page only reads snapshots and starts jobs; no paging in a resolver |
| Async event consumer runtime | 55 s default, up to 900 s with `timeoutSeconds` | Ingest workers set 900 s and checkpoint each page |
| Async push | 50 events per push, 500 per minute, 200 KB per push | Fan out one event per 50-issue batch, not one per issue |
| Cyclic chain | 1,000 pushes from one starting call | Enough for about 50,000 issue batches; fine for a demo project |
| `rovo:agentConnector` and action runtime | 55 s | Agent actions read precomputed data only |
| Front-end payload | 500 KB request, 5 MB response | Send the timeline as compact deltas, not full board copies |
| Memory | 512 MB default, 1,024 MB max | Replay fits easily for a few thousand issues |
| KVS value | 240 KiB per key; 4,000 reads and 4,000 writes per minute (10 KB units) | Job state and settings only, not the event log |
| Forge SQL | MySQL-compatible (TiDB), 128 MiB in dev, 1 GiB in prod, SELECT timeout 5 s, 1 MiB request, 4 MiB response, 150 DML per second | Event log and snapshots live here; insert in batches of about 200 rows |

Changelog source: `POST /rest/api/3/changelog/bulkfetch` pulls many issues’ changelogs per call but is still marked experimental. The fallback is `GET /rest/api/3/issue/{key}/changelog`, one issue at a time. Phase 2 tries bulk first and falls back on any error.

Sources: [Invocation limits](https://developer.atlassian.com/platform/forge/limits-invocation/), [Async events limits](https://developer.atlassian.com/platform/forge/limits-async-events/), [KVS and Custom Entity Store limits](https://developer.atlassian.com/platform/forge/limits-kvs-ce/), [Forge SQL](https://developer.atlassian.com/platform/forge/storage-reference/sql/), [Bulk fetch changelogs thread](https://community.developer.atlassian.com/t/bulk-fetch-changelogs-experimental-api/87240).

## Architecture and Forge modules

All paging and replay run in async consumers with 900-second budgets; the page and the agent only read results that are already stored.

```
Jira Cloud (search JQL, changelogs, Agile sprints)
   | pages
   v
Ingest consumers (async queues, 900 s, cursor per page) --rows--> Forge SQL (event log, issues, sprints, snapshots, scenarios)
   ^                                                                  |
   | starts a job                                     events in, snapshots out
   |                                                                  v
Resolver (25 s, reads only) --stateAt, what-if-->  Replay engine (rebuilds state at any day, forks log for what-if)
   ^                                                                  ^
   | calls                                                            | asks
Project page (Custom UI: slider, board, burndown, what-if)   Rovo agent (bonus: 3 actions, 55 s each)
```

The replay engine is plain TypeScript in its own package, so it is unit-tested locally and shared by the consumers, the resolver and the agent actions.

- **`jira:projectPage`:** Custom UI front end (React, Vite), opened from the project sidebar.
- **`function` resolver:** start a job, poll progress, fetch snapshots and deltas, run a what-if.
- **`consumer` modules:** queues `ingest-issues`, `ingest-changelogs` and `build-snapshots`, each with `timeoutSeconds: 900`.
- **`sql`:** Forge SQL plus a migration runner, shipped from the first deploy.
- **`rovo:agent` with three `action` modules:** bonus, phase 8.
- **Scopes:** `read:jira-work`, `read:jira-user`, `storage:app`.

## Data model

One append-only event table is the source of truth; everything else is derived from it and can be rebuilt. All tables live in Forge SQL, keyed by `project_key` so one install can hold several projects.

| Table | Key columns | Purpose |
| --- | --- | --- |
| `tm_event` | `id` (changelog history id + item index), `project_key`, `issue_key`, `at` (UTC ms), `seq`, `field`, `from_val`, `to_val`, `author` | Every field change, plus a synthetic `created` event per issue |
| `tm_issue` | `issue_key`, `project_key`, `created_at`, `type`, `summary`, `estimate_field` | Static facts and the creation baseline |
| `tm_sprint` | `sprint_id`, `board_id`, `name`, `start_at`, `end_at`, `complete_at` | Sprint windows from the Agile API |
| `tm_snapshot` | `project_key`, `day` (YYYY-MM-DD), `state_json` (compressed), `event_seq` | Full board state at the end of each day, so a scrub never replays from zero |
| `tm_job` | `job_id`, `project_key`, `phase`, `cursor`, `done`, `total`, `error` | Ingest progress the UI polls; mirrored to KVS for cheap reads |
| `tm_scenario` | `scenario_id`, `base_seq`, `edits_json`, `result_json` | Saved what-if runs |

- **Fields tracked for v1:** status, assignee, Sprint, story points (or the site’s estimate field), priority, issue links (blocks and is blocked by), resolution. Every other field is stored but ignored by replay.
- **Ordering rule:** sort by `at`, then changelog history id, then item index. Items inside one history entry happen at the same instant and apply together.
- **Baseline:** an issue’s state at creation is worked backwards from its current values by undoing each change in reverse. This avoids a separate fetch and is the trickiest part to test.
- **Size check:** 2,000 issues with about 25 changes each is about 50,000 rows, well under the 128 MiB dev limit.

## The 10 phases

Phases 1 to 6 are the core app and must land; phases 7 and 8 are where the stretch lives; phases 9 and 10 make it submittable. Each phase ends with a check that proves it works.

1. **Scaffold and manifest (1.5 h).** Forge app in `coldrazer/Jira-Time-Machine`: `jira:projectPage` with a Custom UI (React + Vite) front end, a resolver, `sql` module, two async queues (`ingest-issues`, `ingest-changelogs`), scopes `read:jira-work` and `read:jira-user`. Schema migrations queued with the Forge SQL migration runner. Done when the page renders “Hello” and the migration creates all six tables in dev.
2. **Issue discovery (2 h).** A “Build history” button starts a job: the resolver pushes one event; the `ingest-issues` consumer pages `/rest/api/3/search/jql` with `nextPageToken`, stores `tm_issue` rows, and pushes changelog work in batches of 50 issue keys. Sprints come from the Agile API for the project’s boards. Done when a 500-issue project lists every key and every sprint in SQL.
3. **Changelog ingest (3 h).** The `ingest-changelogs` consumer (900 s timeout) tries bulk fetch first, falls back to per-issue paging, normalizes each history item into `tm_event`, and writes a cursor after every page so a retry resumes rather than repeats. Rate-limit responses back off and re-push with a delay. Progress lands in `tm_job` and the UI shows a live bar. Done when a re-run produces the identical row count and no duplicates.
4. **Replay engine (4 h).** Pure TypeScript module with no Forge imports, so it unit-tests locally: `baseline(issues, events)` undoes changes to reach creation state, `apply(state, event)` is a reducer, `stateAt(t)` replays from the nearest snapshot. A `buildSnapshots` job writes one compressed snapshot per day. Done when `stateAt(now)` matches live Jira for every tracked field on the test project, checked by a script.
5. **Derived metrics (2 h).** From any state: per-sprint committed vs completed points, scope added mid-sprint, open blockers, cycle time per issue, and the burndown line for the active sprint at that date. Done when the computed burndown for one finished sprint matches Jira’s own sprint report within one point.
6. **Timeline UI (4 h).** Date slider with play and step buttons, a board view (columns by status, cards fade in on create and slide on transition), a burndown chart with a moving “you are here” line, and an event feed for the current day. Scrubbing fetches day snapshots plus deltas and caches them in the browser. Done when dragging across 90 days stays smooth on the demo project.
7. **What-if engine (4 h).** An edit is “move event X to time T” or “remove event X”. The engine forks the event log at the earliest edited time, re-sorts, replays forward, then re-propagates through `blocks` links: when a blocker resolves earlier, each blocked issue’s start shifts by the same gap, using that issue’s own historic cycle time. Output is a second timeline plus a diff: sprint finish date, points completed per sprint, issues that change sprint. Done when “close blocker 1 week earlier” moves the dependent issues and the diff shows a new finish date.
8. **Rovo agent (2.5 h, bonus).** A `rovo:agent` with three actions backed by functions that read only precomputed data: `whenDidSprintSlip(sprint)`, `stateOn(date)`, `runWhatIf(issue, newDate)`. Prompt tells it to answer in dates and issue keys. Done when the agent answers “When did Sprint 12 go off track and why?” with the day scope was added. MCP server and Teamwork Graph stay out unless phases 1 to 8 finish early.
9. **Test data and hardening (3 h).** A seed script that builds a realistic demo project through the REST API: 3 past sprints, a blocker chain, mid-sprint scope creep, a reassignment. Replay unit tests for same-instant changes, sprint carry-over, reopened issues, deleted links. Empty states and errors in the UI. Done when a fresh install runs end to end with no console errors.
10. **Demo, docs and submission (3 h).** README with setup steps and the install link, architecture diagram, a 4-minute demo script (problem, build history, scrub, what-if, agent), recorded video, Devpost text and screenshots. Done when the Devpost draft is complete and only your submit click is left.

## Schedule

I build through Sunday night and Monday morning so a working slice is on your site by **Mon Dec 21 at noon PT**, leaving Monday afternoon for the stretch work and Tuesday morning for the video.

| When (PT) | Step | Who |
| --- | --- | --- |
| Sun 5:30 PM to 6:30 PM | Plan review | You |
| Sun 6:30 PM to 8 PM | 1 Scaffold (Gate A at 8 PM: page opens on your site) | Me, then you deploy |
| Sun 8 PM to 10 PM | 2 Issue discovery + seed script | Me |
| Sun 10 PM to Mon 1 AM | 3 Changelog ingest | Me |
| Mon 1 AM to 5 AM | 4 Replay engine | Me |
| Mon 5 AM to 7 AM | 5 Metrics | Me |
| Mon 7 AM to 11 AM | 6 Timeline UI | Me |
| Mon 11 AM to 12 PM | **Gate B: slice check (deploy, build history, scrub)** | You |
| Mon 12 PM to 4 PM | 7 What-if engine | Me |
| Mon 4 PM to 6:30 PM | 8 Rovo agent (Gate C at 6:30 PM: what-if works, else cut the agent) | Me |
| Mon 6:30 PM to 9:30 PM | 9 Hardening | Me |
| Mon 9:30 PM to Tue 12 AM | 10 Docs, demo script, Devpost draft (code freeze at 12 AM) | Me |
| Tue 7 AM to 10 AM | Record and upload video | You |
| Tue 10 AM to 11 AM | Submit on Devpost | You |
| **Tue 12 PM** | **Deadline** | |

- **Gate A, Sun 8 PM:** you deploy the scaffold and the page opens on your site.
- **Gate B, Mon noon:** you deploy, build history on the seeded project and scrub it. This is the minimum slice.
- **Gate C, Mon 6:30 PM:** what-if moves a blocker and shows a new finish date; if it doesn’t, the Rovo agent is cut.
- **Code freeze, Tue 12 AM:** after this only README and Devpost text change.
- **Seed script:** written during phase 2 so Gates A and B have data; the rest of phase 9 is hardening.

## Minimum demoable slice

If the clock runs out, phases 1 to 4 plus a thin phase 6 still make a real demo: build history, then scrub the board day by day. That slice is due by **Mon Dec 21 at noon PT (Gate B)**; if it isn’t working by then, everything after it is cut.

- **Must ship (the slice):** ingest with a progress bar, replay engine, slider plus board view, burndown line.
- **Cut first:** MCP server, Teamwork Graph, Marketplace listing, saved scenarios.
- **Cut second:** the Rovo agent (phase 8), then blocker propagation in what-if (keep “move one event” without the dependency chain).
- **Never cut:** the seed script and the README setup steps, because judges have to be able to install and see history.
- **Checkpoint rule:** at each gate in the schedule, if the gate’s check fails, drop the next optional phase rather than working past the gate.

## Risks and what is yours

The biggest risk is ingest speed on a real site, so the demo runs on a seeded project of about 300 issues where a full build takes a few minutes.

| Risk | Fallback |
| --- | --- |
| Bulk changelog endpoint is experimental and may fail | Per-issue changelog paging, already built in phase 3 |
| Baseline undo is wrong for some field (Sprint values are lists, links come as text) | Unit tests per field in phase 9; ignore a field rather than show bad state |
| Snapshot JSON too large for a 1 MiB SQL request | Compress, and split one day across rows by issue range |
| Rovo agent setup eats time | Cut it at Gate C, Mon 6:30 PM |
| Forge SQL needs a major version on upgrade | Ship the `sql` module from the first deploy so there’s never an upgrade |

These steps need you, because they run against your Atlassian account:

- [ ] `forge login`, then `forge register` for the app id
- [ ] Make a free Jira Cloud dev site (or use your existing one) and run the seed script against it
- [ ] `forge deploy` and `forge install` on that site, and give me any errors
- [ ] Record the demo video and upload it to YouTube as public
- [ ] Submit on Devpost and pick Apps for Software Teams

The repo [coldrazer/Jira-Time-Machine](https://github.com/coldrazer/Jira-Time-Machine) is ready and holds only a license and README. I’ll push work there as draft pull requests for you to merge.
