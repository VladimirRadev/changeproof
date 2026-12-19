/**
 * ChangeProof issue context (UI Kit), shown on every work item in the right-hand
 * details column: a compact verdict ("Not audit-ready: 2 controls fail") that expands
 * into the same control list as the issue panel.
 */
import React, { useState } from 'react';
import ForgeReconciler, { Button, Inline, Lozenge, SectionMessage, Spinner, Stack, Text } from '@forge/react';
import type { ChangeEvaluation } from '../core/types';
import { CodeActivitySection, ControlList, formatLocal, gapSentence, NextStep, NotEnabledNote, STATUS_STYLE, VerdictLozenge, verdictCounts } from './components/controls';
import { approvalHint } from '../shared/onboarding';
import { useChangeEvidence } from './components/use-change-evidence';

const Compact = ({ evaluation, timeZone, onRefresh }: { evaluation: ChangeEvaluation; timeZone?: string; onRefresh: () => void }) => {
  const [expanded, setExpanded] = useState(false);
  const { applicable, passed, failed, warned } = verdictCounts(evaluation);
  const ready = evaluation.verdict === 'AUDIT_READY';
  const gaps = evaluation.controls.filter((c) => c.status === 'FAIL' || c.status === 'WARN');
  const hint = approvalHint(evaluation.approval);
  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <VerdictLozenge ready={ready} />
        <Text size="small" color="color.text.subtle">
          {ready ? `${passed} of ${applicable} applicable controls pass` : gapSentence(failed, warned)}
        </Text>
      </Inline>
      {!expanded && gaps.length > 0 && (
        <Stack space="space.050">
          {gaps.map((control) => (
            <Stack key={control.id} space="space.050">
              <Inline space="space.100" alignBlock="center">
                <Lozenge appearance={STATUS_STYLE[control.status].appearance}>{STATUS_STYLE[control.status].label}</Lozenge>
                <Text size="small">
                  {control.id} {control.title}
                </Text>
              </Inline>
              {control.nextStep && <NextStep text={control.nextStep} />}
            </Stack>
          ))}
        </Stack>
      )}
      {hint && (
        <Text size="small" color="color.text.subtle">
          {hint}
        </Text>
      )}
      {expanded && <ControlList controls={evaluation.controls} />}
      {expanded && <CodeActivitySection evaluation={evaluation} timeZone={timeZone} />}
      <Inline space="space.100" alignBlock="center">
        <Button appearance="subtle" onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Hide details' : `Show all ${evaluation.controls.length} controls`}
        </Button>
        <Button appearance="subtle" onClick={onRefresh}>
          Refresh
        </Button>
      </Inline>
      {expanded && (
        <Text size="small" color="color.text.subtlest">
          Checked {formatLocal(evaluation.asOf, timeZone)}. Times in the evidence are UTC.
        </Text>
      )}
    </Stack>
  );
};

const App = () => {
  const { response, loading, load, enable, timeZone } = useChangeEvidence();
  if (!response || (loading && !response.ok)) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" label="Loading" />
        <Text size="small">Checking audit evidence…</Text>
      </Inline>
    );
  }
  if (response.ok && !response.enabled) return <NotEnabledNote onEnable={response.canEnable ? enable : undefined} busy={loading} />;
  if (!response.ok) {
    return (
      <SectionMessage appearance="warning" title="ChangeProof could not check this work item">
        <Text>{response.error}</Text>
        <Button onClick={load}>Try again</Button>
      </SectionMessage>
    );
  }
  return <Compact evaluation={response.evaluation} timeZone={timeZone} onRefresh={load} />;
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
