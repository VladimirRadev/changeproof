/**
 * UI Kit building blocks shared by the issue panel, the issue context badge and the
 * release page: status lozenges, one row per control, and local time formatting.
 */
import React from 'react';
import { Inline, Link, List, ListItem, Lozenge, Stack, Strong, Text } from '@forge/react';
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
