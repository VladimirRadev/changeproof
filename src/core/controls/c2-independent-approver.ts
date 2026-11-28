/**
 * C2 Independent approver (segregation of duties): the approver of record is neither
 * the assignee at approval time nor a person who moved the change into implementation
 * before the approval. The assignee is reconstructed from the changelog, so a later
 * reassignment does not hide a self-approval.
 */
import type { ControlCheck } from '../context';
import { controlResult, personName, sameAccount } from '../evidence';
import { assigneeBefore, assigneesBefore, implementationTransitions } from '../history';
import { joinAnd, joinOr } from '../text';
import { formatUtc } from '../time';

export const checkIndependentApprover: ControlCheck = ({ record, policy, approvals }) => {
  const approval = approvals.effective;
  if (!approval) {
    return controlResult('C2', 'NA', 'No valid approval to check (see C1).');
  }

  const approver = approval.by;
  const name = personName(approver);
  const when = formatUtc(approval.atMs);
  const assignee = assigneeBefore(record, approval.atMs);
  const implementation = implementationTransitions(record, policy, approval.atMs);

  if (sameAccount(assignee, approver)) {
    return controlResult('C2', 'FAIL', `Self-approval: ${name} approved on ${when} while being the assignee.`);
  }

  const own = implementation.find((t) => sameAccount(t.author, approver));
  if (own) {
    return controlResult(
      'C2',
      'FAIL',
      `Self-approval: ${name} approved on ${when} after moving the item to "${own.to}" on ${formatUtc(own.atMs)}.`
    );
  }

  if (assigneesBefore(record, approval.atMs).some((p) => sameAccount(p, approver))) {
    return controlResult(
      'C2',
      'WARN',
      `${name} approved but was an earlier assignee of this change; confirm they did not implement it.`
    );
  }

  if (!assignee && implementation.length === 0) {
    return controlResult(
      'C2',
      'WARN',
      `${name} approved, but the change had no assignee and no move to ${joinOr(policy.implementationStatuses)} ` +
        'before the approval, so independence cannot be shown.'
    );
  }

  const parts = [assignee ? `the assignee at approval time was ${assignee.displayName}` : 'there was no assignee at approval time'];
  if (implementation.length > 0) {
    const implementers = [...new Set(implementation.map((t) => personName(t.author)))];
    parts.push(`the implementation was moved to "${implementation[0]!.to}" by ${joinAnd(implementers)}`);
  }
  return controlResult('C2', 'PASS', `${name} approved; ${parts.join(' and ')}.`);
};
