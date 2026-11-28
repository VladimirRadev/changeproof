/**
 * ChangeProof issue panel (UI Kit). Shows the audit verdict of the work item and one
 * row per control: a lozenge, the evidence sentence, itemised findings and links.
 */
import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Inline,
  Link,
  List,
  ListItem,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
  useProductContext
} from '@forge/react';
import { makeInvoke } from '@forge/bridge';
import type { ChangeEvaluation, ControlResult, ControlStatus } from '../core/types';
import type { PanelDefs, PanelResponse, PolicySource } from '../shared/panel-contract';

const invoke = makeInvoke<PanelDefs>();

type LozengeAppearance = 'success' | 'removed' | 'moved' | 'default';

const STATUS_STYLE: Record<ControlStatus, { appearance: LozengeAppearance; label: string }> = {
  PASS: { appearance: 'success', label: 'Pass' },
  FAIL: { appearance: 'removed', label: 'Fail' },
  WARN: { appearance: 'moved', label: 'Warn' },
  NA: { appearance: 'default', label: 'N/A' }
};

function formatLocal(iso: string, timeZone: string | undefined): string {
  try {
    return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', ...(timeZone ? { timeZone } : {}) }).format(
      new Date(iso)
    );
  } catch {
    return iso;
  }
}

const ControlRow = ({ control }: { control: ControlResult }) => {
  const style = STATUS_STYLE[control.status];
  // The lozenge sits on the short title line so long evidence text can never squeeze it.
  return (
    <Stack space="space.050">
      <Inline space="space.100" alignBlock="center">
        <Lozenge appearance={style.appearance}>{style.label}</Lozenge>
        <Text>
          <Strong>
            {control.id} {control.title}
          </Strong>
        </Text>
      </Inline>
      <Stack space="space.050">
        <Text size="small">{control.evidence}</Text>
        {control.findings.length > 0 && (
          <List type="unordered">
            {control.findings.map((finding) => (
              <ListItem key={finding}>
                <Text size="small">{finding}</Text>
              </ListItem>
            ))}
          </List>
        )}
        {control.links.length > 0 && (
          <Inline space="space.150" shouldWrap>
            {control.links.map((link) => (
              <Link key={link.url} href={link.url} openNewTab>
                {link.label}
              </Link>
            ))}
          </Inline>
        )}
      </Stack>
    </Stack>
  );
};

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
  const applicable = evaluation.controls.filter((c) => c.status !== 'NA');
  const passed = applicable.filter((c) => c.status === 'PASS').length;
  const ready = evaluation.verdict === 'AUDIT_READY';
  return (
    <Stack space="space.200">
      <Inline spread="space-between" alignBlock="center">
        <Inline space="space.100" alignBlock="center">
          <Lozenge appearance={ready ? 'success' : 'removed'} isBold>
            {ready ? 'Audit-ready' : 'Not audit-ready'}
          </Lozenge>
          <Text size="small" color="color.text.subtle">
            {passed} of {applicable.length} applicable controls pass
          </Text>
        </Inline>
        <Button appearance="subtle" onClick={onRefresh}>
          Refresh
        </Button>
      </Inline>
      <Stack space="space.150">
        {evaluation.controls.map((control) => (
          <ControlRow key={control.id} control={control} />
        ))}
      </Stack>
      <Text size="small" color="color.text.subtlest">
        Checked {formatLocal(evaluation.asOf, timeZone)} with the {policySource === 'project' ? 'project' : 'default'} policy.
        Times in the evidence are UTC.
      </Text>
    </Stack>
  );
};

const App = () => {
  const context = useProductContext();
  const [response, setResponse] = useState<PanelResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    if (!context) return;
    setLoading(true);
    invoke('getChangeEvidence', { siteUrl: context.siteUrl })
      .then(setResponse)
      .catch(() => setResponse({ ok: false, error: 'ChangeProof could not reach its backend. Try Refresh.' }))
      .finally(() => setLoading(false));
  }, [context]);

  useEffect(() => {
    load();
  }, [load]);

  if (!response || (loading && !response.ok)) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" label="Loading" />
        <Text>Reading the history of this work item…</Text>
      </Inline>
    );
  }
  if (!response.ok) {
    return (
      <SectionMessage appearance="error" title="ChangeProof could not check this work item">
        <Text>{response.error}</Text>
        <Button onClick={load}>Try again</Button>
      </SectionMessage>
    );
  }
  return (
    <Verdict
      evaluation={response.evaluation}
      policySource={response.policySource}
      timeZone={context?.timezone}
      onRefresh={load}
    />
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
