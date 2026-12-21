# Devpost draft

Paste these sections into the Devpost form. Fill in the two links marked TODO before you submit.

- **Category:** Apps for Software Teams
- **Bonus:** Best use of Rovo agents (Time Machine agent with three actions)
- **Install link:** TODO (Developer console → your app → Distribution → turn on sharing, then copy the installation link)
- **Demo video:** TODO (public YouTube link, under 5 minutes)
- **Code:** https://github.com/coldrazer/Jira-Time-Machine

## Inspiration

Every Jira project keeps a precise record of what happened: the changelog on every issue. Retros still run on memory. We wanted to replay that record like a film and then ask the question every team asks afterwards: what if that one thing had gone differently?

## What it does

Time Machine adds a page to every Jira project. Press Build history once and it reads every issue and changelog. Then you can drag through the project one day at a time: the board for the sprint as it stood that day, the burndown with a playhead, who was waiting on which blocker, and every change that day in plain words.

Pick an issue and the day it could have finished, and Time Machine forks the history. Issues that were waiting on it move earlier by the same gap, carry-over disappears where work now finishes in time, and every sprint's totals are compared before and after. A Rovo agent answers questions like "when did Sprint 2 go off track, and why?" from the same replay.

## How we built it

- Forge Custom UI project page (React, Vite) with the replay engine running in the browser, so scrubbing never waits on the server.
- Two async event consumers with 900-second budgets page issues and changelogs, checkpoint with cursors, and re-queue on rate limits, so the 25-second resolver only starts jobs and reports progress.
- Forge SQL holds an append-only event log; inserts ignore duplicates, so retries never double count.
- Jira never records an issue's starting values, so the engine works backwards from today's state, undoing each change newest first, then replays forward. A test checks every sample issue lands exactly on its current state.
- The what-if follows blocks links, shifts issues that started right after their blocker finished, and drops carry-over that no longer happens.
- A rovo:agent with three read-only actions that check the user can browse the project before answering.
- 46 unit tests and GitHub Actions CI.

## Challenges we ran into

- Reading thousands of changelog pages inside Forge's time limits, which led to the queue-and-cursor design.
- Rebuilding starting state from changelogs that only record changes, including links, sprint lists and cleared estimates.
- Forge's 5 MB limit on page responses, which led to a packed timeline format.
- Jira's API can't backdate history, so a demo project would have none. We built a generated sample history, clearly labelled as sample data in the app.

## Accomplishments that we're proud of

A replay that lands exactly on today's state for every issue, and a what-if that answers a real retro question in one click.

## What we learned

TODO: add your own words here.

## What's next

Saved scenarios to compare several what-ifs, Teamwork Graph to pull in linked pull requests, an MCP server so other agents can run replays, and a Marketplace listing.

## Built with

Atlassian Forge, Jira Cloud REST API, Jira Software Agile API, Forge SQL, Forge async events, Rovo agents, TypeScript, React, Vite, Vitest
