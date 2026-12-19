/**
 * ChangeProof issue panel (UI Kit). Shows the audit verdict of the work item and one
 * row per control: a lozenge, the evidence sentence, itemised findings and links.
 */
import React from 'react';
import ForgeReconciler, { Button, Inline, SectionMessage, Spinner, Stack, Text } from '@forge/react';
import type { ChangeEvaluation } from '../core/types';
import type { PolicySource } from '../shared/panel-contract';
import { CodeActivitySection, ControlList, formatLocal, NotEnabledNote, VerdictLozenge, verdictCounts } from './components/controls';
import { useChangeEvidence } from './components/use-change-evidence';

const Verdict = ({
  evaluation,
  policySource,
  timeZone,
  onRefresh
}: {
  evaluation: ChangeEvaluation;
  policySource: PolicySource;
  timeZone: string | undefined;
  onRefresh: () => void;
}) => {
  const { applicable, passed } = verdictCounts(evaluation);
  return (
    <Stack space="space.200">
      <Inline spread="space-between" alignBlock="center">
        <Inline space="space.100" alignBlock="center">
          <VerdictLozenge ready={evaluation.verdict === 'AUDIT_READY'} />
          <Text size="small" color="color.text.subtle">
            {passed} of {applicable} applicable controls pass
          </Text>
        </Inline>
        <Button appearance="subtle" onClick={onRefresh}>
          Refresh
        </Button>
      </Inline>
      <ControlList controls={evaluation.controls} />
      <CodeActivitySection evaluation={evaluation} timeZone={timeZone} />
      <Text size="small" color="color.text.subtlest">
        Checked {formatLocal(evaluation.asOf, timeZone)} with the {policySource === 'project' ? 'project' : 'default'} policy.
        Times in the evidence are UTC.
      </Text>
    </Stack>
  );
};

const App = () => {
  const { response, loading, load, enable, timeZone } = useChangeEvidence();

  if (!response || (loading && !response.ok)) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" label="Loading" />
        <Text>Reading the history of this work item…</Text>
      </Inline>
    );
  }
  if (response.ok && !response.enabled) return <NotEnabledNote onEnable={response.canEnable ? enable : undefined} busy={loading} />;
  if (!response.ok) {
    return (
      <SectionMessage appearance="error" title="ChangeProof could not check this work item">
        <Text>{response.error}</Text>
        <Button onClick={load}>Try again</Button>
      </SectionMessage>
    );
  }
  return <Verdict evaluation={response.evaluation} policySource={response.policySource} timeZone={timeZone} onRefresh={load} />;
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
