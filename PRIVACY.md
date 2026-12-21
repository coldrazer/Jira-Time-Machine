# Jira Time Machine privacy policy

Effective December 21, 2026 · Maintained by coldrazer

This policy covers Jira Time Machine, a Jira Cloud app built on Atlassian Forge, and its Time Machine Rovo agent.

## What the app reads and why

When a project administrator or Jira administrator with project access starts a history build, the app reads Jira issues, changelogs, boards and sprints using its installation permissions. It uses this information to reconstruct past boards, calculate sprint metrics, identify blockers and simulate earlier completion dates.

The app stores the following information in Forge SQL for the installation.

- Project, board, sprint and issue identifiers, issue keys and summaries, issue types, sprint names and dates, and timestamps.
- Status, priority, resolution, story points, sprint membership, dependencies and assignments, including historical values. These can include assignee names, account identifiers and the display names of people who made changes. Free text such as issue summaries can contain personal information.
- Build status, progress, field mappings and error information for running and troubleshooting history builds.

Forge queues process the work. Operational logs record build events, request outcomes and action types. The app does not use issue content for advertising or sell personal information.

## Who can see the data

The app checks project access and checks issue visibility as the requesting Jira user when loading real history. It filters hidden issues and their links before returning the replay. Refresh an open page after a permission change because a browser may already have downloaded a copy.

The Jira page runs replays in the viewer's browser. What-if changes do not update Jira issues. The built-in sample uses generated issues and a prefix based on the current project key.

If you use the Time Machine Rovo agent, its read-only actions return results to Atlassian Rovo to answer your request. Results may include issue keys, dates, changes and sprint metrics. Your organization's Atlassian settings and [Atlassian's privacy policy](https://www.atlassian.com/legal/privacy-policy) apply to Atlassian services. The app has no separate external analytics or AI service for project data.

## Retention and control

History can remain in Forge SQL for more than 24 hours. There is no scheduled expiry for the current history. A successful rebuild replaces the published history and attempts to remove older builds for the project. If a build fails, the previous history stays available. Incomplete builds or old rows can remain until a later successful cleanup. Changing or removing information in Jira does not instantly erase earlier cached values or the underlying Jira changelog.

For corrections or removal, contact your Jira administrator to review the source data and access permissions and request a rebuild. A rebuild can still include information retained in Jira's history. Site administrators can uninstall the app. Atlassian manages storage retention after uninstallation.

## Contact

For app support or a privacy request, open a [GitHub issue](https://github.com/coldrazer/Jira-Time-Machine/issues) asking the maintainer for a private follow-up. GitHub issues are public. Do not post personal information, Jira content, site identifiers, screenshots containing private data, credentials or tokens there.
