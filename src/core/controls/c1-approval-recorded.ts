/**
 * C1 Approval recorded: a person approved the change, by moving it into an approval
 * status or by an approval comment, and no later rework revoked that approval.
 */
import type { RejectedApproval } from '../approvals';
import type { ControlCheck } from '../context';
import { approvalLinks, controlResult, describeApproval, personName } from '../evidence';
import { joinOr } from '../text';
import { formatUtc } from '../time';

function describeRejection({ approval, reason, revokedBy }: RejectedApproval): string {
  if (reason === 'revoked' && revokedBy) {
    return (
      `Revoked: ${describeApproval(approval)}; ${personName(revokedBy.author)} moved the item back to ` +
      `"${revokedBy.to}" on ${formatUtc(revokedBy.atMs)}.`
    );
  }
  return `Ignored: ${describeApproval(approval)} is not a person.`;
}

export const checkApprovalRecorded: ControlCheck = ({ record, policy, approvals }) => {
  const { effective, valid, rejected } = approvals;
  const rejectedLines = rejected.map(describeRejection);

  if (effective) {
    const earlier = valid.slice(0, -1).map((a) => `Earlier approval: ${describeApproval(a)}.`);
    return controlResult(
      'C1',
      'PASS',
      `Approved by ${describeApproval(effective)}.`,
      [...earlier, ...rejectedLines],
      approvalLinks(record, effective)
    );
  }

  if (rejected.length === 0) {
    return controlResult(
      'C1',
      'FAIL',
      `No approval found: no move to ${joinOr(policy.approvalStatuses)} and no approval comment.`
    );
  }

  const anyRevoked = rejected.some((r) => r.reason === 'revoked');
  const evidence = anyRevoked
    ? 'No valid approval: the last approval was revoked by later rework.'
    : 'No valid approval: every approval was recorded by an app or an unknown user.';
  return controlResult('C1', 'FAIL', evidence, rejectedLines);
};
