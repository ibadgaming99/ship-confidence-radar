import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Stack,
  Text,
} from '@forge/react';
import { invoke, view } from '@forge/bridge';

const TONE_TO_LOZENGE = { success: 'success', warning: 'inprogress', danger: 'removed', default: 'default' };
const SEVERITY_TO_LOZENGE = { high: 'removed', medium: 'inprogress', low: 'default' };

const App = () => {
  const [projectKey, setProjectKey] = useState(null);
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = async (key) => {
    setLoading(true);
    setError(null);
    try {
      const result = await invoke('getReleaseConfidence', { projectKey: key });
      setReport(result);
    } catch (e) {
      setError(e.message || 'Failed to load the release report.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    view.getContext().then((ctx) => {
      const key = ctx?.extension?.project?.key;
      setProjectKey(key || null);
      if (key) load(key);
      else {
        setLoading(false);
        setError('Open this page from inside a Jira project to score its release.');
      }
    });
  }, []);

  const missingFactors = report
    ? report.factors.filter((f) => !f.hasEvidence)
    : [];

  return (
    <>
      <Stack space="space.200">
        <Heading as="h1">Ship Confidence Radar</Heading>
        <Text>
          One number for this release, built from live Teamwork Graph
          context — linked pull requests, deployments, goals and owners.
          Every point names its evidence; a factor with no data is left
          out of the score, never counted as good news.
        </Text>

        {loading && (
          <Text>
            Scoring the release from Teamwork Graph context… Reading linked
            PRs, deployments and goals — this takes a few seconds.
          </Text>
        )}

        {error && (
          <>
            <SectionMessage title="Could not score this release" appearance="warning">
              <Text>{error}</Text>
            </SectionMessage>
            <Button appearance="primary" onClick={() => projectKey && load(projectKey)}>
              Try again
            </Button>
          </>
        )}

        {report && report.counts.total === 0 && (
          <SectionMessage title="No issues in this project yet" appearance="information">
            <Text>
              Add issues to the release scope and this page will score them.
              A project with nothing in it has no confidence to measure.
            </Text>
          </SectionMessage>
        )}

        {report && report.counts.total > 0 && report.score == null && (
          <SectionMessage title="Not enough data to score this release yet" appearance="warning">
            <Text>
              None of the six factors had evidence, so there is no score —
              and no false confidence either. To unlock a score, link pull
              requests, deployments and goals to the work items in this
              project, then re-score.
            </Text>
          </SectionMessage>
        )}

        {report && report.score != null && (
          <>
            <Inline space="space.100" alignBlock="center">
              <Heading as="h2">
                {report.score} / 100
              </Heading>
              <Lozenge appearance={TONE_TO_LOZENGE[report.tone] || 'default'}>
                {report.band} — {report.label}
              </Lozenge>
            </Inline>
            <Text>
              {report.counts.done} of {report.counts.total} issues done ·{' '}
              {report.counts.open} still open
            </Text>
            <Text>
              Score uses {report.coverage.evidenced} of {report.coverage.total} factors
              {missingFactors.length > 0
                ? ` — ${missingFactors.map((f) => f.label).join(', ')} had no data and were excluded`
                : ' — every factor had evidence'}
              .
            </Text>

            <Heading as="h3">Why this score — factor by factor</Heading>
            {report.factors.map((f) => (
              <Text key={f.key}>
                {f.label}:{' '}
                {f.hasEvidence
                  ? `${f.value}% (counts ${Math.round(f.effectiveWeight * 100)}% of this score)`
                  : 'No data yet — excluded from the score'}
              </Text>
            ))}

            <Heading as="h3">Top blockers</Heading>
            {report.blockers.length === 0 ? (
              <Text>No blockers found. Nothing stands between this release and shipping.</Text>
            ) : (
              report.blockers.map((b, i) => (
                <Inline key={`${b.issueKey}-${i}`} space="space.100" alignBlock="center">
                  <Lozenge appearance={SEVERITY_TO_LOZENGE[b.severity] || 'default'}>
                    {b.severity}
                  </Lozenge>
                  <Text>
                    {b.issueKey}: {b.reason}
                  </Text>
                </Inline>
              ))
            )}

            {report.graphNotes && report.graphNotes.length > 0 && (
              <SectionMessage
                title="Some Teamwork Graph sources could not be read"
                appearance="warning"
              >
                {report.graphNotes.map((n, i) => (
                  <Text key={i}>{n}</Text>
                ))}
                <Text>
                  The score above uses only what could be read. If a source
                  is missing, an organization admin may need to grant its
                  graph scope when installing the app.
                </Text>
              </SectionMessage>
            )}

            <Text>
              Decision log saved as {report.decisionLogKey} · generated{' '}
              {report.generatedAt}
            </Text>
            <Button appearance="primary" onClick={() => projectKey && load(projectKey)}>
              Re-score now
            </Button>
          </>
        )}
      </Stack>
    </>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
