/**
 * C4 No change after approval: no frozen field (summary, description, Fix Version and
 * any configured code field) was edited after the approval of record. Only the time
 * decides: edits saved at the instant of the approval (the same changelog entry) are
 * part of it; every later edit counts, even when a later extra approval followed it.
 */
import type { ControlCheck } from '../context';
import { controlResult, personName } from '../evidence';
import { sortedHistory } from '../history';
import { listOr, sameName } from '../text';
import { formatUtc } from '../time';
import type { FieldChange, Person } from '../types';

const MAX_VALUE = 80;

function describeEdit(change: FieldChange, author: Person | null, atMs: number): string {
  const base = `${change.field} edited by ${personName(author)} on ${formatUtc(atMs)}`;
  const isDescription = sameName(change.fieldId ?? change.field, 'description');
  const from = change.fromText ?? '';
  const to = change.toText ?? '';
  if (isDescription || from.length > MAX_VALUE || to.length > MAX_VALUE) return base;
  return `${base}: "${from}" -> "${to}"`;
}

export const checkNoChangeAfterApproval: ControlCheck = ({ record, policy, approvals }) => {
  const approval = approvals.effective;
  if (!approval) {
    return controlResult('C4', 'NA', 'No valid approval to check (see C1).');
  }
  const when = formatUtc(approval.atMs);
  const isFrozen = (change: FieldChange): boolean =>
    policy.frozenFields.some((f) => sameName(f, change.field) || sameName(f, change.fieldId));

  const edits: string[] = [];
  for (const { event, atMs } of sortedHistory(record)) {
    if (atMs <= approval.atMs) continue;
    for (const change of event.changes) {
      if (isFrozen(change)) edits.push(describeEdit(change, event.author, atMs));
    }
  }

  if (edits.length === 0) {
    return controlResult('C4', 'PASS', `No edits to ${listOr(policy.frozenFields)} after the approval on ${when}.`);
  }
  const noun = edits.length === 1 ? 'edit' : 'edits';
  return controlResult('C4', 'FAIL', `${edits.length} ${noun} after the approval on ${when}.`, edits);
};
