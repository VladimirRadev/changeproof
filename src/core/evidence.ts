/** Builders for control results and the human-readable evidence text. */
import { formatUtc } from './time';
import type { Approval, ChangeRecord, ControlId, ControlResult, ControlStatus, EvidenceLink, Person } from './types';

export const CONTROL_TITLES: Readonly<Record<ControlId, string>> = Object.freeze({
  C1: 'Approval recorded',
  C2: 'Independent approver',
  C3: 'Approved before release',
  C4: 'No change after approval',
  C5: 'Risk assessment linked',
  C6: 'Test evidence',
  C7: 'Emergency change follow-up'
});

export function controlResult(
  id: ControlId,
  status: ControlStatus,
  evidence: string,
  findings: string[] = [],
  links: EvidenceLink[] = []
): ControlResult {
  return { id, title: CONTROL_TITLES[id], status, evidence, findings, links };
}

export function personName(person: { displayName: string } | null | undefined): string {
  return person?.displayName ?? 'an unknown user';
}

/** `Bob Approver on 2026-11-05 10:00 UTC (moved to "Approved")`. */
export function describeApproval(approval: Approval): string {
  const how = approval.source === 'transition' ? `moved to "${approval.detail}"` : `comment "${approval.detail}"`;
  return `${personName(approval.by)} on ${formatUtc(approval.atMs)} (${how})`;
}

export function sameAccount(a: Pick<Person, 'accountId'> | null | undefined, b: Pick<Person, 'accountId'> | null | undefined): boolean {
  return Boolean(a && b && a.accountId === b.accountId);
}

export function browseUrl(record: ChangeRecord, key: string): string {
  return `${record.siteUrl}/browse/${key}`;
}

export function commentUrl(record: ChangeRecord, commentId: string): string {
  return `${record.url}?focusedCommentId=${commentId}`;
}

export function versionUrl(record: ChangeRecord, versionId: string): string {
  return `${record.siteUrl}/projects/${record.projectKey}/versions/${versionId}`;
}

/** Link to the evidence of an approval: the comment, or nothing for a transition (it lives in the history tab). */
export function approvalLinks(record: ChangeRecord, approval: Approval): EvidenceLink[] {
  return approval.source === 'comment' ? [{ label: 'Approval comment', url: commentUrl(record, approval.ref) }] : [];
}
