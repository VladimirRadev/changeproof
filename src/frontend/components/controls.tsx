/**
 * UI Kit building blocks shared by the issue panel, the issue context badge and the
 * release page: status lozenges, one row per control, and local time formatting.
 */
import React from 'react';
import { Button, Inline, Link, List, ListItem, Lozenge, Stack, Text } from '@forge/react';
import type { ChangeEvaluation, ControlResult, ControlStatus } from '../../core/types';

export type LozengeAppearance = 'success' | 'removed' | 'moved' | 'default';

export const STATUS_STYLE: Record<ControlStatus, { appearance: LozengeAppearance; label: string }> = {
  PASS: { appearance: 'success', label: 'Pass' },
  FAIL: { appearance: 'removed', label: 'Fail' },
  WARN: { appearance: 'moved', label: 'Warn' },
  NA: { appearance: 'default', label: 'N/A' }
};

export function formatLocal(iso: string, timeZone: string | undefined): string {
  try {
    return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', ...(timeZone ? { timeZone } : {}) }).format(
      new Date(iso)
    );
  } catch {
    return iso;
  }
}

/** Where an administrator switches ChangeProof on; shown wherever it is still off. */
export const ENABLE_HOW =
  'A project administrator can turn it on in Space settings (project settings) → Apps → ChangeProof → "Enable ChangeProof for this project".';

/**
 * The short, neutral note shown on a work item of a project that has not enabled ChangeProof;
 * administrators (onEnable set) get a button that switches it on right here.
 */
export const NotEnabledNote = ({ onEnable, busy = false }: { onEnable?: () => void; busy?: boolean }) => (
  <Stack space="space.100">
    <Text size="small">ChangeProof is not enabled for this project.</Text>
    {onEnable ? (
      <Inline>
        <Button appearance="primary" onClick={onEnable} isDisabled={busy}>
          {busy ? 'Enabling…' : 'Enable ChangeProof for this project'}
        </Button>
      </Inline>
    ) : (
      <Text size="small" color="color.text.subtle">
        {ENABLE_HOW}
      </Text>
    )}
  </Stack>
);

export const StatusLozenge = ({ status }: { status: ControlStatus }) => {
  const style = STATUS_STYLE[status];
  return <Lozenge appearance={style.appearance}>{style.label}</Lozenge>;
};

export const VerdictLozenge = ({ ready }: { ready: boolean }) => (
  <Lozenge appearance={ready ? 'success' : 'removed'} isBold>
    {ready ? 'Audit-ready' : 'Not audit-ready'}
  </Lozenge>
);

export const ControlRow = ({ control }: { control: ControlResult }) => (
  // The lozenge sits on the short title line so long evidence text can never squeeze it.
  <Stack space="space.050">
    <Inline space="space.100" alignBlock="center">
      <StatusLozenge status={control.status} />
      <Text weight="bold">
        {control.id} {control.title}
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
      {control.nextStep && <NextStep text={control.nextStep} />}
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

/** "Next step: ..." under a failing or warning control. */
export const NextStep = ({ text }: { text: string }) => (
  <Text size="small" color="color.text.subtle">
    Next step: {text}
  </Text>
);

export const ControlList = ({ controls }: { controls: readonly ControlResult[] }) => (
  <Stack space="space.150">
    {controls.map((control) => (
      <ControlRow key={control.id} control={control} />
    ))}
  </Stack>
);

/** Counts for the compact verdict line. */
export function verdictCounts(evaluation: ChangeEvaluation) {
  const applicable = evaluation.controls.filter((c) => c.status !== 'NA');
  return {
    applicable: applicable.length,
    passed: applicable.filter((c) => c.status === 'PASS').length,
    failed: applicable.filter((c) => c.status === 'FAIL').length,
    warned: applicable.filter((c) => c.status === 'WARN').length
  };
}

/** `2 controls fail, 1 warns` / `1 control fails` / `1 control warns`. */
export function gapSentence(failed: number, warned: number): string {
  const parts: string[] = [];
  if (failed > 0) parts.push(`${failed} ${failed === 1 ? 'control fails' : 'controls fail'}`);
  if (warned > 0) parts.push(`${warned} ${failed > 0 ? (warned === 1 ? 'warns' : 'warn') : warned === 1 ? 'control warns' : 'controls warn'}`);
  return parts.join(', ');
}
