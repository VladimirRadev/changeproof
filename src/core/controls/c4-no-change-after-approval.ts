/**
 * C4 No change after approval: no frozen field (summary, description, Fix Version and
 * any configured code field) was edited after the approval of record. Only the time
 * decides: edits saved at the instant of the approval (the same changelog entry) are
 * part of it; every later edit counts, even when a later extra approval followed it.
 */
import type { ControlCheck } from '../context';
import { controlResult, personName, withRedaction } from '../evidence';
import { sortedHistory } from '../history';
import { listOr, sameName } from '../text';
import { formatUtc } from '../time';
import type { FieldChange, Person } from '../types';

const MAX_VALUE = 80;

/** The edit line people see, the same line without the edited values, and the values it quotes. */
function describeEdit(change: FieldChange, author: Person | null, atMs: number): { shown: string; redacted: string; quoted: string[] } {
  const base = `${change.field} edited by ${personName(author)} on ${formatUtc(atMs)}`;
  const isDescription = sameName(change.fieldId ?? change.field, 'description');
  const from = change.fromText ?? '';
  const to = change.toText ?? '';
  if (isDescription || from.length > MAX_VALUE || to.length > MAX_VALUE) return { shown: base, redacted: base, quoted: [] };
  return { shown: `${base}: "${from}" -> "${to}"`, redacted: base, quoted: [from, to].filter((v) => v !== '') };
}

export const checkNoChangeAfterApproval: ControlCheck = ({ record, policy, approvals }) => {
  const approval = approvals.effective;
  if (!approval) {
    return controlResult('C4', 'NA', 'No valid approval to check (see C1).');
  }
  const when = formatUtc(approval.atMs);
  const isFrozen = (change: FieldChange): boolean =>
    policy.frozenFields.some((f) => sameName(f, change.field) || sameName(f, change.fieldId));

  const lines: ReturnType<typeof describeEdit>[] = [];
  for (const { event, atMs } of sortedHistory(record)) {
    if (atMs <= approval.atMs) continue;
    for (const change of event.changes) {
      if (isFrozen(change)) lines.push(describeEdit(change, event.author, atMs));
    }
  }
  const edits = lines.map((l) => l.shown);

  if (edits.length === 0) {
    return controlResult('C4', 'PASS', `No edits to ${listOr(policy.frozenFields)} after the approval on ${when}.`);
  }
  const noun = edits.length === 1 ? 'edit' : 'edits';
  const result = controlResult('C4', 'FAIL', `${edits.length} ${noun} after the approval on ${when}.`, edits);
  return withRedaction(result, { evidence: result.evidence, findings: lines.map((l) => l.redacted) }, lines.flatMap((l) => l.quoted));
};
