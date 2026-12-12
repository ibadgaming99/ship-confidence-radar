// Ship Confidence Radar — scoring engine (PURE, no Forge imports).
// Unit-testable standalone: `npm run test:scoring`.
//
// Input: release scope snapshot assembled from Teamwork Graph curated
// queries + Jira REST (see src/twg.js).
//   {
//     issues: [{
//       key, statusCategory: 'done' | 'indeterminate' | 'new',
//       assignee: string | null, updatedDaysAgo: number,
//       prs: [{ state: 'MERGED' | 'OPEN' | 'DECLINED' }],
//       deployments: [{ state: 'SUCCESSFUL' | 'FAILED' | 'IN_PROGRESS' }],
//       goals: [string | { key, name, url }],  // linked goal keys/titles
//       hasSpec: boolean            // linked Confluence spec/decision page
//     }]
//   }
//
// Output: { score 0-100 | null, band, factors[], blockers[], counts,
//           coverage, generatedAt }
//
// EVIDENCE RULE (fixed 7 Dec 2026): a factor whose denominator is zero
// has NO evidence — it is EXCLUDED from the weighted average (the
// remaining weights are renormalized to sum to 1) and reported as
// value: null, hasEvidence: false, so the UI can say "No data yet".
// The old behaviour (zero evidence = 100%) overstated confidence on
// fresh/empty projects and is gone. If NO factor has evidence the
// score is null and the band is NO_DATA.

export const WEIGHTS = {
  completion: 0.25,
  reviewCoverage: 0.2,
  deploymentSignal: 0.15,
  ownership: 0.15,
  goalAlignment: 0.15,
  freshness: 0.1,
};

export function scoreBand(score) {
  if (score == null) {
    return { band: 'NO_DATA', label: 'Not enough data yet', tone: 'default' };
  }
  if (score >= 85) return { band: 'SHIP', label: 'Ready to ship', tone: 'success' };
  if (score >= 65) return { band: 'CAUTION', label: 'Ship with caution', tone: 'warning' };
  return { band: 'HOLD', label: 'Do not ship yet', tone: 'danger' };
}

// Percentage, or null when there is nothing to measure (no evidence).
const pct = (num, den) => (den === 0 ? null : (num / den) * 100);

export function computeConfidence(input) {
  const issues = Array.isArray(input?.issues) ? input.issues : [];
  const open = issues.filter((i) => i.statusCategory !== 'done');
  const done = issues.filter((i) => i.statusCategory === 'done');

  // 1. Completion — share of scope already Done.
  const completion = pct(done.length, issues.length);

  // 2. Review coverage — open/done issues whose linked PRs are all merged.
  //    An issue with no linked PR counts as unreviewed only if it is done
  //    (code shipped without a PR); open issues without PRs are neutral.
  let reviewed = 0;
  let reviewable = 0;
  for (const issue of issues) {
    const prs = issue.prs || [];
    if (prs.length === 0) {
      if (issue.statusCategory === 'done') {
        reviewable += 1; // shipped with no PR at all
      }
      continue;
    }
    reviewable += 1;
    if (prs.every((pr) => pr.state === 'MERGED')) reviewed += 1;
  }
  const reviewCoverage = pct(reviewed, reviewable);

  // 3. Deployment signal — latest deployment per issue; failures hurt most.
  let deployOk = 0;
  let deployable = 0;
  for (const issue of issues) {
    const deps = issue.deployments || [];
    if (deps.length === 0) continue;
    deployable += 1;
    const latest = deps[deps.length - 1];
    if (latest.state === 'SUCCESSFUL') deployOk += 1;
  }
  const deploymentSignal = pct(deployOk, deployable);

  // 4. Ownership — open issues with an assignee.
  const owned = open.filter((i) => i.assignee).length;
  const ownership = pct(owned, open.length);

  // 5. Goal alignment — issues linked to at least one goal in the graph.
  const withGoal = issues.filter((i) => (i.goals || []).length > 0).length;
  const goalAlignment = pct(withGoal, issues.length);

  // 6. Freshness — open issues touched in the last 14 days.
  const fresh = open.filter((i) => (i.updatedDaysAgo ?? 999) <= 14).length;
  const freshness = pct(fresh, open.length);

  const rawFactors = [
    { key: 'completion', label: 'Scope complete', weight: WEIGHTS.completion, value: completion },
    { key: 'reviewCoverage', label: 'Code reviewed', weight: WEIGHTS.reviewCoverage, value: reviewCoverage },
    { key: 'deploymentSignal', label: 'Deployments green', weight: WEIGHTS.deploymentSignal, value: deploymentSignal },
    { key: 'ownership', label: 'Work owned', weight: WEIGHTS.ownership, value: ownership },
    { key: 'goalAlignment', label: 'Linked to goals', weight: WEIGHTS.goalAlignment, value: goalAlignment },
    { key: 'freshness', label: 'Recently active', weight: WEIGHTS.freshness, value: freshness },
  ];

  const evidenced = rawFactors.filter((f) => f.value != null);
  const weightSum = evidenced.reduce((s, f) => s + f.weight, 0);

  const factors = rawFactors.map((f) => ({
    ...f,
    value: f.value == null ? null : round(f.value),
    hasEvidence: f.value != null,
    // Share of THIS score the factor actually carries (0 when no evidence).
    effectiveWeight: f.value == null ? 0 : round(f.weight / weightSum, 4),
  }));

  const score =
    evidenced.length === 0
      ? null
      : round(
          evidenced.reduce((sum, f) => sum + f.value * (f.weight / weightSum), 0),
        );

  // Blockers: concrete, ranked risks a release manager can act on.
  const blockers = [];
  for (const issue of open) {
    const prs = issue.prs || [];
    if (prs.some((pr) => pr.state === 'DECLINED')) {
      blockers.push({ severity: 'high', issueKey: issue.key, reason: 'Has a declined pull request' });
    }
    const deps = issue.deployments || [];
    if (deps.length > 0 && deps[deps.length - 1].state === 'FAILED') {
      blockers.push({ severity: 'high', issueKey: issue.key, reason: 'Latest deployment failed' });
    }
    if (!issue.assignee) {
      blockers.push({ severity: 'medium', issueKey: issue.key, reason: 'Open with no assignee' });
    }
    if ((issue.updatedDaysAgo ?? 999) > 14) {
      blockers.push({ severity: 'medium', issueKey: issue.key, reason: `Untouched for ${issue.updatedDaysAgo} days` });
    }
    if ((issue.goals || []).length === 0) {
      blockers.push({ severity: 'low', issueKey: issue.key, reason: 'Not linked to any goal' });
    }
  }
  const severityRank = { high: 0, medium: 1, low: 2 };
  blockers.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);

  return {
    score,
    ...scoreBand(score),
    factors,
    blockers: blockers.slice(0, 10),
    counts: { total: issues.length, done: done.length, open: open.length },
    coverage: { evidenced: evidenced.length, total: rawFactors.length },
    generatedAt: new Date().toISOString(),
  };
}

function round(n, places = 1) {
  const p = 10 ** places;
  return Math.round(n * p) / p;
}
