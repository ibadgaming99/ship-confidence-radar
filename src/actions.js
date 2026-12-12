// Action handlers shared by the Rovo agent (`rovo:agent`) and the MCP
// server (`rovo:mcp`). Keep payloads SMALL: agents get a compact summary,
// not the full factor table — the dashboard is where detail lives.
import { buildReleaseReport } from './resolvers/index.js';

export async function getReleaseConfidence(payload = {}) {
  const { projectKey, issueKey } = payload;
  if (!projectKey && !issueKey) {
    return {
      error:
        'I need a Jira project key (e.g. DEMO) or an issue key (e.g. DEMO-123) to score.',
    };
  }
  const report = await buildReleaseReport({
    projectKey,
    issueKey,
    // Rovo action payloads carry the site cloud id in context (the
    // Teamwork Graph work-item ARI is built from it).
    cloudId: payload?.context?.cloudId,
  });
  if (report.score == null) {
    const missing = report.factors
      .filter((f) => !f.hasEvidence)
      .map((f) => f.label)
      .join(', ');
    return {
      scope: projectKey || issueKey,
      score: null,
      verdict: 'NO_DATA — Not enough data yet',
      summary:
        `Not enough data to score this release yet. ` +
        `${report.coverage.evidenced} of ${report.coverage.total} factors had evidence. ` +
        `Missing: ${missing || 'all factors'}. ` +
        `Link pull requests, deployments and goals to the work items, then ask again.`,
      topBlockers: report.blockers.slice(0, 5).map((b) => `${b.issueKey}: ${b.reason}`),
      generatedAt: report.generatedAt,
    };
  }
  const evidenced = report.factors.filter((f) => f.hasEvidence);
  return {
    scope: projectKey || issueKey,
    score: report.score,
    verdict: `${report.band} — ${report.label}`,
    summary:
      `${report.counts.done}/${report.counts.total} issues done. ` +
      `Top factors: ` +
      evidenced
        .slice()
        .sort((a, b) => a.value - b.value)
        .slice(0, 2)
        .map((f) => `${f.label} ${f.value}%`)
        .join(', ') +
      `.`,
    topBlockers: report.blockers.slice(0, 5).map((b) => `${b.issueKey}: ${b.reason}`),
    generatedAt: report.generatedAt,
  };
}
