# Ship Confidence Radar

A Forge app for Jira (Codegeist 2026 — **Apps for Software Teams**) that
answers one question with evidence: **is this release safe to ship?**

It reads live context from the **Teamwork Graph** (goals, linked PRs,
deployments, owners, teams), combines it with Jira issue data, and computes
a transparent **0–100 ship-confidence score** with a factor-by-factor
decision log. No black box: every point of the score names its evidence —
and a factor with no data is left out of the score, never counted as good
news.

- **Project page** (`jira:projectPage`) — release dashboard: score, band
  (SHIP ≥ 85 / CAUTION 65–84 / HOLD < 65 / NO_DATA when nothing has
  evidence), six weighted factors, top blockers, decision-log reference.
- **Issue panel** (`jira:issuePanel`) — the same score sliced per issue,
  with the weakest factor and top blockers.
- **Rovo agent** (`rovo:agent`) — "Ship Confidence Guide": ask in chat
  whether a release can ship, what blocks it, who owns the riskiest work.
- **MCP server** (`rovo:mcp`) — the same score exposed as a tool
  (`get-release-confidence`) for Rovo Studio and external MCP clients.

## Status

BUILD PREP (7 Dec 2026). Structure, manifest, scoring engine, Teamwork
Graph client, resolvers, agent prompt and both UIs exist and are verified
(see "Verify locally"). Not yet deployed: `forge login` + a Developer
Space are still required (see `../PLAN.md` §4).

## How it works

1. The backend reads the release scope from Jira REST (up to 50 issues).
2. Each issue is enriched from the Teamwork Graph with the 5 curated
   queries below (goals, linked PRs, linked deployments).
3. `src/scoring.js` computes the score from six weighted factors.
4. The report is saved to Forge storage as an append-only decision log
   (`decision-log:<scope>:<date>`) so any score can be audited later.

### Scoring model

| Factor | Weight | Source | No evidence means… |
| --- | --- | --- | --- |
| Scope complete | 25% | Jira issue statuses | excluded (no issues) |
| Code reviewed | 20% | TWG linked PRs (`MERGED` vs open/declined) | excluded (no PRs to judge) |
| Deployments green | 15% | TWG linked deployments | excluded (no deployments) |
| Work owned | 15% | Jira assignees on open issues | excluded (no open issues) |
| Linked to goals | 15% | TWG `jiraWorkItemGoals` | excluded (no issues) |
| Recently active | 10% | Jira `updated` on open issues | excluded (no open issues) |

Factors with evidence are renormalized so their effective weights sum to
1. A release where *nothing* has evidence gets no score at all
(`NO_DATA`) instead of a fake 100.

Blockers are concrete and ranked: declined PR (high), failed latest
deployment (high), open with no assignee (medium), untouched > 14 days
(medium), not linked to any goal (low).

### Teamwork Graph usage (verified 7 Dec 2026)

Five curated queries (`src/twg.js`), all against the live catalog.
Every argument is an ARI typed `ID!` — the Jira key is never accepted:

| Query | Arguments | Returns |
| --- | --- | --- |
| `atlassianUserAssignedJiraWorkItems` | `userId: ID!` (`ari:cloud:identity::user/<accountId>`) | Work items assigned to a user |
| `atlassianUserInTeams` | `userId: ID!` | Teams the user belongs to |
| `jiraWorkItemGoals` | `id: ID!` (`ari:cloud:jira/<cloudId>:issue/<numericId>`) | Goals linked to a work item |
| `jiraWorkItemLinkedExternalPullRequests` | `id: ID!` | PRs linked to a work item |
| `jiraWorkItemLinkedExternalDeployments` | `id: ID!` | Deployments linked to a work item |

Rules the code follows: every query has an operation name
`<company>=3 chars_<operation>=4 chars` (a missing one fails with
HTTP 200 + `DataFetchingException`, not a 4xx); `node` on every edge is a
union, so fields are selected inside inline fragments
(`... on JiraWorkItem { ... }`); pages cap at 25 rows; results are
permission-filtered for the invoking user; a missing graph scope silently
returns no rows for that object type (the app reports it as "could not
be read" instead of pretending there is nothing there); transient
rate-limit errors are retried with backoff.

Scopes (7 graph + 3 base, `manifest.yml`): `read:graph:issue:jira`,
`read:graph:issue-status:jira`, `read:graph:user:atlassian`,
`read:graph:team:atlassian`, `read:graph:goal:atlassian`,
`read:graph:pull-request:external`, `read:graph:deployment:external`,
`read:jira-work`, `read:jira-user`, `storage:app`. An organization admin
must grant the graph scopes at install.

Known Preview caveats: the `ExternalPullRequestStatus` enum values are
not published in the TWG docs — the Bitbucket model (MERGED / OPEN /
DECLINED / SUPERSEDED) is assumed and unknown values are treated as
OPEN; verify against the live schema (GraphiQL/SDL) during wiring.
`ExternalDeploymentState` is published (SUCCESSFUL / FAILED /
IN_PROGRESS / PENDING / ROLLED_BACK / CANCELLED / UNKNOWN).

## Verify locally (no login needed)

```bash
npm install
npm run test:scoring   # scoring engine self-test (pure Node, no Forge)
```

The self-test covers a full-evidence fixture (score 50 → HOLD), an
empty scope (score null → NO_DATA, no factor claims evidence), and a
partial-evidence fixture (renormalized score 41.7 over 3 of 6 factors).

## Deploy (after `forge login`)

```bash
forge deploy                 # development environment
forge install --demo-site    # 90-day demo site with seeded data
forge tunnel                 # hot reload + log stream while developing
forge deploy -e production   # production, before sharing the install link
```

## Install from the sharing link (for judges)

After `forge deploy -e production`: developer console → Distribution →
Edit → **Sharing** (NOT "Sharing within organization") → select Jira →
copy the installation link. Regenerating a link invalidates the old one,
so paste the final link into Devpost only after the last deploy.
Full rehearsal plan: `../PLAN.md` §5 (15–16 Dec) and
`../demo/seeding-plan.md`.

## Demo video

Target 4 minutes, under the 5-minute limit, public on YouTube.
Script: `../demo/demo-script.md`.

## Project structure

```
manifest.yml            # modules, scopes, app id (placeholder until forge create)
src/
  scoring.js            # pure scoring engine + evidence rule
  scoring.test.mjs      # self-test (npm run test:scoring)
  twg.js                # Teamwork Graph client (curated queries, ARIs, paging)
  resolvers/index.js    # UI Kit resolvers (project page + issue panel)
  actions.js            # get-release-confidence (Rovo agent + MCP)
  frontend/index.jsx    # project page UI
  issue-panel/index.jsx # issue panel UI
  agent-prompt/prompt.md# Rovo agent instructions
```

## Limitations

- Teamwork Graph is in Preview; curated query names/fields are
  re-verified against the live catalog on every wiring session.
- Rovo only comes with paid plans — a Standard/Premium trial on the
  test site includes it. If a judge's site lacks Rovo, the demo video
  carries the agent demo.
- The app reads graph data; it never writes to the graph.
- No Forge LLMs are used (no credits needed).

## Live verification (9 Dec 2026, demo site one-atlas-fdpl.atlassian.net)

- **Score 72.2 / 100 CAUTION** on the seeded DEMO project (4 of 8 done):
  Scope 50%, Code reviewed 57.1%, Deployments green 80%, Work owned 100%,
  Linked to goals 75%, Recently active 100% — all 6 factors evidenced.
  Evidence seeded via the Jira Development Information API (6 PRs + 5
  Production deployments accepted; on-premises OAuth 2.0).
- **Rovo agent verified in chat:** "Ship Confidence Guide" answered
  "Can we ship Release Demo?" with score 72.2 CAUTION, the two weakest
  factors, blockers DEMO-6 (declined PR) and DEMO-1 (not linked to any
  goal), and the next step — matching the Radar page exactly.
- **MCP verified:** `get-release-confidence` is invoked by the Rovo agent
  and listed on the agent detail page; external access is enabled
  (Atlassian Administration → Connected apps → TOOLS) and the endpoint
  `mcp.atlassian.com/forge/<appId>` answers unauthenticated requests
  with 401 + OAuth protected-resource metadata.
- **Pre-submit note:** `app.rovo` metadata (required from 5 Jan 2027) is
  staged as a comment in `manifest.yml` — Forge CLI 16.0.0 still rejects
  the field, so it stays commented until a newer CLI accepts it.
