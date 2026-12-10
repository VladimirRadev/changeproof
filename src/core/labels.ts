/**
 * Exemption and evidence labels count only when the history shows them in place early
 * enough: `standard-change` and `tested` no later than the approval of record, and
 * `emergency-change` before the first move to Done (an emergency is declared before the
 * change ships, not afterwards). A label added later is no evidence: the controls judge
 * the change without it, and the affected control names who added the label and when.
 */
import type { ControlContext } from './context';
import { controlResult, personName, withRedaction } from './evidence';
import { firstDoneTransition, labelAddedAt } from './history';
import { hasLabel } from './text';
import { formatUtc } from './time';
import type { ControlId, ControlResult, Person } from './types';

export interface LateLabel {
  label: string;
  atMs: number;
  author: Person | null;
}

/** `absent`, `counts`, or the late addition of a label that is on the work item. */
export function labelStatus({ record, approvals }: ControlContext, label: string): 'absent' | 'counts' | LateLabel {
  if (!hasLabel(record.labels, label)) return 'absent';
  const added = labelAddedAt(record, label);
  const approval = approvals.effective;
  if (!added || !approval || added.atMs <= approval.atMs) return 'counts';
  return { label, atMs: added.atMs, author: added.author };
}

/** The emergency label: it counts only when it was on the work item before its first move to Done. */
export function emergencyLabelStatus({ record, policy }: ControlContext): 'absent' | 'counts' | LateLabel {
  const label = policy.emergencyLabel;
  if (!hasLabel(record.labels, label)) return 'absent';
  const added = labelAddedAt(record, label);
  const done = firstDoneTransition(record, policy);
  if (!added || !done || added.atMs < done.atMs) return 'counts';
  return { label, atMs: added.atMs, author: added.author };
}

/** `Label "tested" added after approval on <date> by <who>, so <consequence>.` */
export function lateLabelSentence(late: LateLabel, consequence: string, after = 'approval'): string {
  return `Label "${late.label}" added after ${after} on ${formatUtc(late.atMs)} by ${personName(late.author)}, so ${consequence}.`;
}

/** The control judged without the late label: a pass stays a pass, anything else warns about the label. */
export function withoutLateLabel(id: ControlId, late: LateLabel, consequence: string, without: ControlResult): ControlResult {
  if (without.status === 'PASS') return without;
  const evidence = lateLabelSentence(late, consequence);
  const result = controlResult(id, 'WARN', evidence, [`Without the label: ${without.evidence}`, ...without.findings], without.links);
  const redacted = without.redacted ?? without;
  const warned = withRedaction(result, { evidence, findings: [`Without the label: ${redacted.evidence}`, ...redacted.findings] }, without.userText ?? []);
  return { ...warned, withoutLabel: without.status };
}
