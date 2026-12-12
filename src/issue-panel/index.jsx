import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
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
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    view.getContext().then(async (ctx) => {
      const issueKey = ctx?.extension?.issue?.key;
      if (!issueKey) {
        setError('No issue in context.');
        setLoading(false);
        return;
      }
      try {
        const result = await invoke('getIssueConfidence', { issueKey });
        setReport(result);
      } catch (e) {
        setError(e.message || 'Failed to score this issue.');
      } finally {
        setLoading(false);
      }
    });
  }, []);

  const weakest = report
    ? report.factors
        .filter((f) => f.hasEvidence)
        .slice()
        .sort((a, b) => a.value - b.value)[0]
    : null;

  return (
    <>
      <Stack space="space.200">
        <Heading as="h3">Ship Confidence</Heading>
        {loading && <Text>Scoring this issue from Teamwork Graph context…</Text>}
        {error && (
          <SectionMessage title="Could not score this issue" appearance="warning">
            <Text>{error}</Text>
          </SectionMessage>
        )}
        {report && report.score == null && (
          <SectionMessage title="Not enough data to score yet" appearance="warning">
            <Text>
              This issue has no linked pull requests, deployments or goals
              in the graph yet, so there is no score — link some evidence
              and the score will appear.
            </Text>
          </SectionMessage>
        )}
        {report && report.score != null && (
          <>
            <Inline space="space.100" alignBlock="center">
              <Text>
                {report.score} / 100
              </Text>
              <Lozenge appearance={TONE_TO_LOZENGE[report.tone] || 'default'}>
                {report.band}
              </Lozenge>
            </Inline>
            {weakest && (
              <Text>
                Weakest factor: {weakest.label} ({weakest.value}%)
              </Text>
            )}
            {report.blockers.slice(0, 3).map((b, i) => (
              <Inline key={`${b.issueKey}-${i}`} space="space.100" alignBlock="center">
                <Lozenge appearance={SEVERITY_TO_LOZENGE[b.severity] || 'default'}>
                  {b.severity}
                </Lozenge>
                <Text>{b.reason}</Text>
              </Inline>
            ))}
            {report.blockers.length === 0 && (
              <Text>This issue is not blocking the release.</Text>
            )}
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
