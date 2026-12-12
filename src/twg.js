// Teamwork Graph client for Forge backend resolvers.
// Docs: developer.atlassian.com — "Curated queries" (verified 7 Dec 2026),
// "Call the Teamwork Graph API", and the Codegeist 2026 Rovo-agent
// tutorial (dev.to, verified live on a site Oct 2026).
//
// API status: Preview since 15 Oct 2026. Access via curated GraphQL
// queries (no registration needed) or persisted Cypher via `customQuery`.
// Endpoint per site: POST https://<site>.atlassian.net/gateway/api/graphql/twg
// In Forge, call it with api.asUser().requestTeamworkGraph() (@forge/api >= 8.4.0).
//
// VERIFIED FACTS (7 Dec 2026, against the live docs + tutorial):
// - All 5 curated field names used here exist in the current catalog.
// - Every argument is an ARI, typed ID! — NOT a Jira key and NOT String!:
//   userId = `ari:cloud:identity::user/<accountId>`;
//   id (work item) = `ari:cloud:jira/<cloudId>:issue/<numericIssueId>`.
//   The Jira key (DEMO-123) is NOT accepted; build the ARI from the
//   numeric issue id (Jira REST `id`) + the site cloudId
//   (resolver context `req.context.cloudId`).
// - `node` on every edge is a UNION: select fields only inside an inline
//   fragment (`... on JiraWorkItem { ... }`). Bare field selection on the
//   union is invalid GraphQL and fails.
// - Field corrections vs the first scaffold draft:
//   * JiraWorkItem.status has `statusCategory { key }`, NOT `category`.
//   * TWG User has `name` (and AtlassianUser adds `accountId`) —
//     there is NO `displayName` on the TWG User type (that is Jira REST).
//   * AtlassianTeam has `displayName`, NOT `name`.
//   * ExternalDeployment has `environment { displayName type }`, NOT
//     `environmentName`; use `deploymentSequenceNumber` for latest-first.
//   * ExternalPullRequest `status` enum values are not published in the
//     TWG docs; the Bitbucket model (MERGED / OPEN / DECLINED /
//     SUPERSEDED) is assumed and anything unknown is treated as OPEN
//     (unmerged) — verify against the live schema (GraphiQL/SDL) on
//     9–10 Dec wiring. ExternalDeploymentState IS published:
//     CANCELLED / FAILED / IN_PROGRESS / PENDING / ROLLED_BACK /
//     SUCCESSFUL / UNKNOWN.
// - Every query needs an operation name: <company>=3 chars,
//   <operation>=4. Without one the API returns HTTP 200 with a
//   DataFetchingException in the body — checking res.ok alone is NOT enough.
// - Curated queries return at most 25 rows per page (Relay `first`/`after`).
// - Results are permission-filtered for the invoking user.
// - A missing/ungranted graph scope does NOT error — the query silently
//   omits that object type. Always log which sources returned data.
// - Rate limiting observed after ~128 calls / 20 s: retry with backoff.
// - Backend requestTeamworkGraph returns a Response-like object
//   (`.status`, `.json()`); the @forge/bridge frontend version returns
//   parsed { data, errors } directly. This file uses the backend shape.
import api from '@forge/api';

const MAX_PAGE = 25;
const OP_PREFIX = 'shipconf_';
const TRANSIENT = /RATE_LIMIT|THROTTL|429|502|503|504/i;

export const userAri = (accountId) => `ari:cloud:identity::user/${accountId}`;
export const workItemAri = (cloudId, issueId) =>
  `ari:cloud:jira:${cloudId}:issue/${issueId}`;

function operationNameOf(query) {
  const m = query.match(/query\s+([A-Za-z0-9_]+)/);
  if (!m) throw new Error('TWG query must have an operation name');
  const [company, operation] = m[1].split('_');
  if (!company || company.length < 3 || !operation || operation.length < 4) {
    throw new Error(
      `TWG operation name "${m[1]}" must be <company>=3 chars + "_" + <operation>=4 chars`,
    );
  }
  return m[1];
}

async function runQuery(query, variables = {}, attempt = 0) {
  const operationName = operationNameOf(query);
  const res = await api.asUser().requestTeamworkGraph(query, variables, operationName);
  const body = await res.json().catch(() => ({}));
  if (body.errors?.length) {
    const msg = body.errors.map((e) => e.message).join('; ');
    // Rate limiting surfaces as errors with empty data — back off and retry.
    if (attempt < 3 && TRANSIENT.test(msg)) {
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
      return runQuery(query, variables, attempt + 1);
    }
    throw new Error(`Teamwork Graph query failed: ${msg}`);
  }
  return body.data ?? {};
}

// Curated queries used by this app (catalog: "Curated queries" docs page,
// verified 7 Dec 2026). Each returns permission-filtered rows for the
// invoking user. All arguments are ARIs typed ID!.
const QUERIES = {
  // Who is assigned what (drives ownership + workload context).
  assignedWork: `query shipconf_assignedWork($userId: ID!, $first: Int, $after: String) {
    atlassianUserAssignedJiraWorkItems(userId: $userId, first: $first, after: $after) {
      edges { node { ... on JiraWorkItem { key summary webUrl status { name statusCategory { key } } assignee { name ... on AtlassianUser { accountId } } } } }
      pageInfo { hasNextPage endCursor }
    }
  }`,
  // Goals linked to a work item (drives goal-alignment factor).
  itemGoals: `query shipconf_itemGoals($id: ID!, $first: Int, $after: String) {
    jiraWorkItemGoals(id: $id, first: $first, after: $after) {
      edges { node { ... on AtlassianGoal { id key name url } } }
      pageInfo { hasNextPage endCursor }
    }
  }`,
  // External PRs linked to a work item (drives review-coverage factor).
  itemPullRequests: `query shipconf_itemPullRequests($id: ID!, $first: Int, $after: String) {
    jiraWorkItemLinkedExternalPullRequests(id: $id, first: $first, after: $after) {
      edges { node { ... on ExternalPullRequest { id title url status } } }
      pageInfo { hasNextPage endCursor }
    }
  }`,
  // External deployments linked to a work item (drives deployment factor).
  itemDeployments: `query shipconf_itemDeployments($id: ID!, $first: Int, $after: String) {
    jiraWorkItemLinkedExternalDeployments(id: $id, first: $first, after: $after) {
      edges { node { ... on ExternalDeployment { id state environment { displayName type } deploymentSequenceNumber createdAt url } } }
      pageInfo { hasNextPage endCursor }
    }
  }`,
  // Teams the current user belongs to (for the "who owns this" view).
  userTeams: `query shipconf_userTeams($userId: ID!, $first: Int, $after: String) {
    atlassianUserInTeams(userId: $userId, first: $first, after: $after) {
      edges { node { ... on AtlassianTeam { id displayName } } }
      pageInfo { hasNextPage endCursor }
    }
  }`,
};

// Reads one curated connection page by page. Never throws: a failed or
// scope-missing source comes back as { ok: false } so the caller can say
// "could not be read" instead of pretending there is nothing there.
async function pageAll(query, variables, rootField) {
  const rows = [];
  let after = null;
  for (let page = 0; page < 8; page += 1) {
    let data;
    try {
      data = await runQuery(query, { ...variables, first: MAX_PAGE, after });
    } catch (e) {
      return { rows, ok: false, error: e.message };
    }
    const conn = data[rootField];
    if (!conn) {
      // Scope missing/ungranted -> field absent, not an error.
      return { rows, ok: false, error: 'no-connection (scope missing or ungranted?)' };
    }
    rows.push(...(conn.edges || []).map((e) => e.node).filter(Boolean));
    if (!conn.pageInfo?.hasNextPage) return { rows, ok: true, error: null };
    after = conn.pageInfo.endCursor;
  }
  return { rows, ok: true, error: 'stopped-after-max-pages' };
}

// PR status is an unpublished enum in the TWG docs; the Bitbucket model
// (MERGED / OPEN / DECLINED / SUPERSEDED) is assumed. Anything unknown is
// treated as OPEN (unmerged, never as declined) — verify against the live
// schema on 9–10 Dec wiring.
export function normalizePrState(status) {
  const s = String(status || '').toUpperCase();
  if (s === 'MERGED') return 'MERGED';
  if (s === 'DECLINED' || s === 'SUPERSEDED' || s === 'CLOSED') return 'DECLINED';
  return 'OPEN';
}

// Build the scoring-engine input for one issue from the graph.
// `base` comes from Jira REST (requestJira): key, numeric id, status,
// assignee, updated. `cloudId` is the site cloud id (resolver context).
export async function enrichIssueFromGraph(base, cloudId) {
  const notes = [];
  if (!cloudId || !base.id) {
    notes.push('Teamwork Graph context could not be read: missing cloudId or numeric issue id.');
    return { ...base, goals: [], prs: [], deployments: [], graphNotes: notes };
  }
  const ari = workItemAri(cloudId, base.id);
  const [goals, prs, deployments] = await Promise.all([
    pageAll(QUERIES.itemGoals, { id: ari }, 'jiraWorkItemGoals'),
    pageAll(QUERIES.itemPullRequests, { id: ari }, 'jiraWorkItemLinkedExternalPullRequests'),
    pageAll(QUERIES.itemDeployments, { id: ari }, 'jiraWorkItemLinkedExternalDeployments'),
  ]);
  if (!goals.ok) notes.push(`goals could not be read: ${goals.error}`);
  if (!prs.ok) notes.push(`pull requests could not be read: ${prs.error}`);
  if (!deployments.ok) notes.push(`deployments could not be read: ${deployments.error}`);

  // Latest deployment = highest sequence number (fallback: createdAt).
  const deps = deployments.rows
    .map((d) => ({
      state: d.state,
      environmentName: d.environment?.displayName || null,
      environmentType: d.environment?.type || null,
      sequenceNumber: d.deploymentSequenceNumber ?? null,
      createdAt: d.createdAt || null,
      url: d.url || null,
    }))
    .sort((a, b) => {
      if (a.sequenceNumber != null && b.sequenceNumber != null) {
        return a.sequenceNumber - b.sequenceNumber;
      }
      if (a.createdAt && b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
      return 0;
    });

  return {
    ...base,
    goals: goals.rows.map((g) => ({ key: g.key || null, name: g.name || null, url: g.url || null })),
    prs: prs.rows.map((pr) => ({
      state: normalizePrState(pr.status),
      title: pr.title || null,
      url: pr.url || null,
    })),
    deployments: deps,
    graphNotes: notes,
  };
}

export async function getUserTeams(accountId) {
  const res = await pageAll(
    QUERIES.userTeams,
    { userId: userAri(accountId) },
    'atlassianUserInTeams',
  );
  return res.rows.map((t) => ({ id: t.id, name: t.displayName }));
}

export { QUERIES };
