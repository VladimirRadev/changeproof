/**
 * C1 Approval recorded: a person approved the change, by moving it into an approval
 * status or by an approval comment, and no later rework revoked that approval. An
 * approval comment that someone other than its author edited does not count and makes
 * the control warn, so a person checks what the approver really wrote.
 */
import type { RejectedApproval } from '../approvals';
import type { ControlCheck } from '../context';
import { approvalLinks, controlResult, describeApproval, personName, withRedaction } from '../evidence';
import type { ControlResult } from '../types';
import { joinOr } from '../text';
import { formatUtc } from '../time';

function describeRejection({ approval, reason, revokedBy, editedBy }: RejectedApproval, redact: boolean): string {
  if (reason === 'revoked' && revokedBy) {
    return (
      `Revoked: ${describeApproval(approval, redact)}; ${personName(revokedBy.author)} moved the item back to ` +
      `"${revokedBy.to}" on ${formatUtc(revokedBy.atMs)}.`
    );
  }
  if (reason === 'edited-by-other') {
    const which = redact ? 'an approval comment' : `the approval comment "${approval.detail}"`;
    return `Not counted: ${which} by ${personName(approval.by)} was edited by ${personName(editedBy)} on ${formatUtc(approval.atMs)}.`;
  }
  return `Ignored: ${describeApproval(approval, redact)} is not a person.`;
}

/** C1 as people see it, plus the version without comment text for the Rovo actions. */
export const checkApprovalRecorded: ControlCheck = (context) => {
  const shown = approvalRecorded(context, false);
  const redacted = approvalRecorded(context, true);
  const comments = context.approvals.all.filter((a) => a.source === 'comment').map((a) => a.detail);
  return withRedaction(shown, { evidence: redacted.evidence, findings: redacted.findings }, comments);
};

function approvalRecorded({ record, policy, approvals }: Parameters<ControlCheck>[0], redact: boolean): ControlResult {
  const describe = (a: Parameters<typeof describeApproval>[0]) => describeApproval(a, redact);
  const { effective, valid, rejected } = approvals;
  const rejectedLines = rejected.map((r) => describeRejection(r, redact));
  const editedByOther = rejected.filter((r) => r.reason === 'edited-by-other').length;

  if (effective) {
    const others = valid.filter((a) => a !== effective).map((a) => `Other approval: ${describe(a)}.`);
    const findings = [...others, ...rejectedLines];
    const links = approvalLinks(record, effective);
    if (editedByOther > 0) {
      return controlResult(
        'C1',
        'WARN',
        `Approved by ${describe(effective)}, but an approval comment was edited by someone other than its author.`,
        findings,
        links
      );
    }
    return controlResult('C1', 'PASS', `Approved by ${describe(effective)}.`, findings, links);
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
}
