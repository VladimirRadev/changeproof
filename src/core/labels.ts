/**
 * Exemption and evidence labels (emergency change, standard change, tested) count only
 * when they were set at creation or added no later than the approval of record. A label
 * added afterwards is no evidence: the controls then judge the change without it, and a
 * control that would not pass without it warns and names who added the label and when.
 */
import type { ControlContext } from './context';
import { controlResult, personName } from './evidence';
import { labelAddedAt } from './history';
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

/** `Label "tested" added after approval on <date> by <who>, so <consequence>.` */
export function lateLabelSentence(late: LateLabel, consequence: string): string {
  return `Label "${late.label}" added after approval on ${formatUtc(late.atMs)} by ${personName(late.author)}, so ${consequence}.`;
}

/** The control judged without the late label: a pass stays a pass, anything else warns about the label. */
export function withoutLateLabel(id: ControlId, late: LateLabel, consequence: string, without: ControlResult): ControlResult {
  if (without.status === 'PASS') return without;
  return controlResult(
    id,
    'WARN',
    lateLabelSentence(late, consequence),
    [`Without the label: ${without.evidence}`, ...without.findings],
    without.links
  );
}
