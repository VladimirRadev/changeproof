/**
 * Segregation of duties for one approval: the approver must be neither the assignee at
 * approval time nor a person who moved the change into implementation before the
 * approval. The assignee is reconstructed from the changelog, so a later reassignment
 * does not hide a self-approval. Used to pick the approval of record and by C2.
 */
import { personName, sameAccount } from './evidence';
import { assigneeBefore, assigneesBefore, implementationTransitions } from './history';
import type { Policy } from './policy';
import { joinAnd, joinOr } from './text';
import { formatUtc } from './time';
import type { Approval, ChangeRecord } from './types';

export interface Independence {
  status: 'PASS' | 'FAIL' | 'WARN';
  evidence: string;
}

export function assessIndependence(record: ChangeRecord, policy: Policy, approval: Approval): Independence {
  const approver = approval.by;
  const name = personName(approver);
  const when = formatUtc(approval.atMs);
  const assignee = assigneeBefore(record, approval.atMs);
  const implementation = implementationTransitions(record, policy, approval.atMs);

  if (sameAccount(assignee, approver)) {
    return { status: 'FAIL', evidence: `Self-approval: ${name} approved on ${when} while being the assignee.` };
  }

  const own = implementation.find((t) => sameAccount(t.author, approver));
  if (own) {
    return {
      status: 'FAIL',
      evidence: `Self-approval: ${name} approved on ${when} after moving the item to "${own.to}" on ${formatUtc(own.atMs)}.`
    };
  }

  if (assigneesBefore(record, approval.atMs).some((p) => sameAccount(p, approver))) {
    return { status: 'WARN', evidence: `${name} approved but was an earlier assignee of this change; confirm they did not implement it.` };
  }

  if (!assignee && implementation.length === 0) {
    return {
      status: 'WARN',
      evidence:
        `${name} approved, but the change had no assignee and no move to ${joinOr(policy.implementationStatuses)} ` +
        'before the approval, so independence cannot be shown.'
    };
  }

  const parts = [assignee ? `the assignee at approval time was ${assignee.displayName}` : 'there was no assignee at approval time'];
  if (implementation.length > 0) {
    const implementers = [...new Set(implementation.map((t) => personName(t.author)))];
    parts.push(`the implementation was moved to "${implementation[0]!.to}" by ${joinAnd(implementers)}`);
  }
  return { status: 'PASS', evidence: `${name} approved; ${parts.join(' and ')}.` };
}
