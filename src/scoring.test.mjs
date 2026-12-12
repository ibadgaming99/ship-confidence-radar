// Self-test for src/scoring.js — run with `npm run test:scoring`.
// No test framework; plain node:assert. Exit non-zero on failure.
import assert from 'node:assert/strict';
import { computeConfidence, scoreBand } from './scoring.js';

// Mixed release: 4 issues — 2 done (one shipped with no PR), 2 open
// (one unassigned + stale, one with a failed deployment).
const fixture = {
  issues: [
    { key: 'DEMO-1', statusCategory: 'done', assignee: 'ada', updatedDaysAgo: 1, prs: [{ state: 'MERGED' }], deployments: [{ state: 'SUCCESSFUL' }], goals: ['G1'] },
    { key: 'DEMO-2', statusCategory: 'done', assignee: 'bob', updatedDaysAgo: 2, prs: [], deployments: [], goals: ['G1'] },
    { key: 'DEMO-3', statusCategory: 'indeterminate', assignee: null, updatedDaysAgo: 30, prs: [{ state: 'OPEN' }], deployments: [], goals: [] },
    { key: 'DEMO-4', statusCategory: 'indeterminate', assignee: 'ada', updatedDaysAgo: 3, prs: [{ state: 'MERGED' }], deployments: [{ state: 'FAILED' }], goals: [] },
  ],
};

const result = computeConfidence(fixture);

assert.equal(result.counts.total, 4);
assert.equal(result.counts.done, 2);
assert.equal(result.counts.open, 2);
assert.equal(result.score, 50, 'all six factors have evidence, score unchanged by the evidence fix');
assert.equal(result.band, 'HOLD');
assert.equal(result.factors.length, 6);
assert.equal(result.coverage.evidenced, 6);
assert.ok(result.factors.every((f) => f.hasEvidence), 'every factor has evidence here');
assert.ok(Math.abs(result.factors.reduce((s, f) => s + f.weight, 0) - 1) < 1e-9, 'declared weights sum to 1');
assert.ok(Math.abs(result.factors.reduce((s, f) => s + f.effectiveWeight, 0) - 1) < 1e-3, 'effective weights sum to 1');
// DEMO-2 shipped with no PR -> review coverage must be below 100.
assert.ok(result.factors.find((f) => f.key === 'reviewCoverage').value < 100);
// Blockers: DEMO-4 failed deploy (high) must rank first.
assert.equal(result.blockers[0].issueKey, 'DEMO-4');
assert.equal(result.blockers[0].severity, 'high');
// DEMO-3 unassigned + stale must appear.
assert.ok(result.blockers.some((b) => b.issueKey === 'DEMO-3' && b.reason.includes('no assignee')));
// Bands.
assert.equal(scoreBand(90).band, 'SHIP');
assert.equal(scoreBand(70).band, 'CAUTION');
assert.equal(scoreBand(40).band, 'HOLD');
assert.equal(scoreBand(null).band, 'NO_DATA');

// Empty scope: no issues at all -> NO score, not 100% on zero evidence.
const empty = computeConfidence({ issues: [] });
assert.equal(empty.counts.total, 0);
assert.equal(empty.score, null, 'empty scope has no score');
assert.equal(empty.band, 'NO_DATA');
assert.equal(empty.coverage.evidenced, 0);
assert.ok(empty.factors.every((f) => f.value === null && f.hasEvidence === false && f.effectiveWeight === 0),
  'every factor reports no evidence on an empty scope');
assert.deepEqual(empty.blockers, []);

// Partial evidence: 2 done issues, no PRs, no deployments, no goals.
// Evidenced: completion 100 (w .25), reviewCoverage 0 (w .20 — both done
// issues shipped with no PR, so they ARE reviewable), goalAlignment 0
// (w .15). Excluded (no denominator): deploymentSignal, ownership,
// freshness (no open issues). Renormalized score:
//   (100*0.25 + 0*0.20 + 0*0.15) / (0.25+0.20+0.15) = 25/0.60 = 41.7
const partial = computeConfidence({
  issues: [
    { key: 'P-1', statusCategory: 'done', assignee: 'ada', updatedDaysAgo: 1, prs: [], deployments: [], goals: [] },
    { key: 'P-2', statusCategory: 'done', assignee: 'bob', updatedDaysAgo: 2, prs: [], deployments: [], goals: [] },
  ],
});
assert.equal(partial.score, 41.7, 'renormalized score over evidenced factors only');
assert.equal(partial.band, 'HOLD');
assert.equal(partial.coverage.evidenced, 3);
for (const key of ['deploymentSignal', 'ownership', 'freshness']) {
  const f = partial.factors.find((x) => x.key === key);
  assert.equal(f.value, null, `${key} has no evidence`);
  assert.equal(f.hasEvidence, false);
  assert.equal(f.effectiveWeight, 0);
}
assert.equal(partial.factors.find((x) => x.key === 'completion').value, 100);
assert.equal(partial.factors.find((x) => x.key === 'reviewCoverage').value, 0,
  'shipped-without-PR is evidence of zero review, not missing data');
assert.ok(Math.abs(
  partial.factors.reduce((s, f) => s + f.effectiveWeight, 0) - 1,
) < 1e-3, 'effective weights still sum to 1 after exclusion');

console.log('scoring self-test OK');
console.log(JSON.stringify(result, null, 2));
