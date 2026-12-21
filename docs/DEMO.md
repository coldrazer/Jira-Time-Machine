# Demo script (about 4 minutes)

The video must be public on YouTube and under 5 minutes. This script runs about 4. Record at 1440 × 900 or larger, with the Jira sidebar visible.

**Before recording:** deploy the latest `main`, open a Jira project, press **Load sample history** and wait for the timeline. Set the scrubber to the first day. Open Rovo in another tab with the Time Machine agent selected.

| Time | On screen | Say |
| --- | --- | --- |
| 0:00 | The Time Machine page, scrubber at the first day | "Every Jira project already has a perfect record of what happened: the changelog on every issue. Nobody can see it as a story. Time Machine replays it." |
| 0:20 | Press **Play** and let it run into Sprint 2 | "Each bar is one day, sized by how much changed. The board below is the sprint exactly as it stood that day. Outlined cards are the ones that changed." |
| 0:45 | Pause on Nov 20. Point at the red-edged cards and the rail | "Here it is: three issues waiting on one API token story, for a week. The rail lists who was waiting on what, and the day's changes in plain words." |
| 1:10 | Point at the burndown and its figures | "Sprint 2 committed 36 points, took on 14 more mid-sprint, finished 35 and carried 17 into the next sprint." |
| 1:30 | In **What if**, choose TMDEMO-12 (your sample key) and Nov 19, press **Replay with this change** | "So, what if that blocker had closed five days earlier?" |
| 1:45 | The result list and sprint table | "The two issues that were waiting on it move earlier by the same gap, at their own pace. One of them now finishes inside Sprint 2, so it no longer carries over. Sprint 2 completes 38 points instead of 35." |
| 2:10 | Toggle **What if** / **What happened**, scrub through Sprint 2 | "You can scrub the what-if history too. The dashed purple line is what really happened." |
| 2:35 | Switch to Rovo. Ask "Using sample data for project TM, when did Sprint 2 go off track, and why?" | "The Time Machine agent answers from the same replay, not from guesses." |
| 3:00 | Ask "What if TMDEMO-12 had been done on 2026-11-19?" | "It runs the same what-if and gives the dates and points." |
| 3:20 | Back in the app, press **Rebuild history** on a real project, show the progress | "On a real project, Build history reads every issue and changelog in the background, inside Forge's limits, and checkpoints so it can resume." |
| 3:45 | The README figures or the architecture | "Everything runs on Forge: async consumers for ingest, Forge SQL for the event log, and a replay engine that runs in the browser so scrubbing is instant." |
| 4:00 | End on the scrubber | "Time Machine: see how your project really got here, and what would have changed it." |

**Say clearly in the video** that the history shown is generated sample data, because Jira's API can't backdate changelog entries.
