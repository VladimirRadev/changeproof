/**
 * C1 Approval recorded: a person approved the change, by moving it into an approval
 * status or by an approval comment, and no later rework revoked that approval. An
 * approval comment that someone other than its author edited does not count and makes
 * the control warn, so a person checks what the approver really wrote.
 */
import type { RejectedApproval } from '../approvals';
import type { ControlCheck } from '../context';
import { approvalLinks, controlResult, describeApproval, personName } from '../evidence';
import { joinOr } from '../text';
import { formatUtc } from '../time';

function describeRejection({ approval, reason, revokedBy, editedBy }: RejectedApproval): string {
  if (reason === 'revoked' && revokedBy) {
    return (
      `Revoked: ${describeApproval(approval)}; ${personName(revokedBy.author)} moved the item back to ` +
      `"${revokedBy.to}" on ${formatUtc(revokedBy.atMs)}.`
    );
  }
  if (reason === 'edited-by-other') {
    return (
      `Not counted: the approval comment "${approval.detail}" by ${personName(approval.by)} was edited by ` +
      `${personName(editedBy)} on ${formatUtc(approval.atMs)}.`
    );
  }
  return `Ignored: ${describeApproval(approval)} is not a person.`;
}

export const checkApprovalRecorded: ControlCheck = ({ record, policy, approvals }) => {
  const { effective, valid, rejected } = approvals;
  const rejectedLines = rejected.map(describeRejection);
  const editedByOther = rejected.filter((r) => r.reason === 'edited-by-other').length;

  if (effective) {
    const others = valid.filter((a) => a !== effective).map((a) => `Other approval: ${describeApproval(a)}.`);
    const findings = [...others, ...rejectedLines];
    const links = approvalLinks(record, effective);
    if (editedByOther > 0) {
      return controlResult(
        'C1',
        'WARN',
        `Approved by ${describeApproval(effective)}, but an approval comment was edited by someone other than its author.`,
        findings,
        links
      );
    }
    return controlResult('C1', 'PASS', `Approved by ${describeApproval(effective)}.`, findings, links);
  }

  if (rejected.length === 0) {
    return controlResult(
      'C1',
      'FAIL',
      `No approval found: no move to ${joinOr(policy.approvalStatuses)} and no approval comment.`
    );
  }

  if (editedByOther > 0) {
    return controlResult(
      'C1',
      'WARN',
      'No valid approval: an approval comment was edited by someone other than its author; confirm the approval with the approver.',
      rejectedLines
    );
  }
  const anyRevoked = rejected.some((r) => r.reason === 'revoked');
  const evidence = anyRevoked
    ? 'No valid approval: the last approval was revoked by later rework.'
    : 'No valid approval: every approval was recorded by an app or an unknown user.';
  return controlResult('C1', 'FAIL', evidence, rejectedLines);
};
