// Forge backend resolvers (UI Kit). Called from the frontends via
// `invoke('<name>', payload)` from @forge/bridge.
import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import kvs from '@forge/kvs';
import { computeConfidence } from '../scoring.js';
import { enrichIssueFromGraph } from '../twg.js';

const resolver = new Resolver();

const STALE_DAYS_CUTOFF = 14;

// Fetch the release scope from Jira REST, enrich each issue with graph
// context, score it, and persist the decision log to Forge KVS.
async function buildReleaseReport({ projectKey, issueKey, cloudId }) {
  let jql = '';
  if (issueKey) {
    jql = `key = ${issueKey}`;
  } else if (projectKey) {
    jql = `project = ${projectKey} ORDER BY updated DESC`;
  } else {
    throw new Error('Provide projectKey or issueKey');
  }

  const search = await api
    .asUser()
    .requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jql, maxResults: 50, fields: ['status', 'assignee', 'updated'] }),
    })
    .then((r) => r.json());

  const now = Date.now();
  const base = (search.issues || []).map((issue) => ({
    key: issue.key,
    // Numeric Jira id — the Teamwork Graph work-item ARI is built from it
    // (ari:cloud:jira:<cloudId>:issue/<id>); the key alone is not accepted.
    id: issue.id,
    statusCategory: issue.fields?.status?.statusCategory?.key || 'new',
    assignee: issue.fields?.assignee?.displayName || null,
    updatedDaysAgo: Math.floor(
      (now - Date.parse(issue.fields?.updated || now)) / 86_400_000,
    ),
  }));

  const enriched = await Promise.all(base.map((i) => enrichIssueFromGraph(i, cloudId)));
  const report = computeConfidence({ issues: enriched });
  const graphNotes = [...new Set(enriched.flatMap((i) => i.graphNotes || []))];

  // Decision log: auditable, per-scope, append-only in Forge storage.
  const logKey = `decision-log:${projectKey || issueKey}:${report.generatedAt.slice(0, 10)}`;
  await kvs.set(logKey, {
    scope: projectKey || issueKey,
    score: report.score,
    band: report.band,
    factors: report.factors,
    blockers: report.blockers,
    graphNotes,
    generatedAt: report.generatedAt,
  });

  return { ...report, decisionLogKey: logKey, graphNotes };
}

resolver.define('getReleaseConfidence', async (req) => {
  const { projectKey, issueKey } = req.payload || {};
  return buildReleaseReport({ projectKey, issueKey, cloudId: req.context?.cloudId });
});

resolver.define('getIssueConfidence', async (req) => {
  const { issueKey } = req.payload || {};
  if (!issueKey) throw new Error('issueKey is required');
  return buildReleaseReport({ issueKey, cloudId: req.context?.cloudId });
});

export const handler = resolver.getDefinitions();
export { buildReleaseReport };
