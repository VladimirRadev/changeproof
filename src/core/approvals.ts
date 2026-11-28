/**
 * Finds approvals in an item's history and decides which one is the approval of record.
 *
 * An approval is a move into an approval status, or a comment whose first line starts
 * with an approval prefix ("Approved") or that contains an approval keyword ("/approve").
 * It is valid when a person (not an app, not an unknown user) recorded it and no later
 * rework (a move back into an implementation status) revoked it. The latest valid
 * approval is the approval of record.
 */
import { implementationTransitions, sortedHistory, type StatusTransition } from './history';
import type { Policy } from './policy';
import { firstLine, inNames, sameName } from './text';
import { toMillis } from './time';
import type { Approval, ChangeRecord, IssueComment } from './types';

export interface RejectedApproval {
  approval: Approval;
  reason: 'not-a-person' | 'revoked';
  /** For `revoked`: the rework that revoked it. */
  revokedBy?: StatusTransition;
}

export interface ApprovalAnalysis {
  /** Every approval found, oldest first. */
  all: Approval[];
  /** Approvals that count, oldest first. */
  valid: Approval[];
  rejected: RejectedApproval[];
  /** The latest valid approval: the approval of record. */
  effective: Approval | null;
}

const MAX_DETAIL = 80;

function shorten(text: string): string {
  return text.length > MAX_DETAIL ? `${text.slice(0, MAX_DETAIL - 1)}…` : text;
}

function isApprovalComment(comment: IssueComment, policy: Policy): boolean {
  const head = firstLine(comment.body).toLowerCase();
  const body = comment.body.toLowerCase();
  const prefixHit = policy.approvalCommentPrefixes.some((p) => p.trim() !== '' && head.startsWith(p.trim().toLowerCase()));
  const keywordHit = policy.approvalCommentKeywords.some((k) => k.trim() !== '' && body.includes(k.trim().toLowerCase()));
  return prefixHit || keywordHit;
}

/** The time an approval comment says what it says now: its last edit, if any. */
function commentTime(comment: IssueComment): string {
  if (comment.updated && toMillis(comment.updated) > toMillis(comment.created)) return comment.updated;
  return comment.created;
}

export function findApprovals(record: ChangeRecord, policy: Policy): Approval[] {
  const found: { approval: Approval; order: number }[] = [];
  let order = 0;
  for (const { event, atMs } of sortedHistory(record)) {
    for (const change of event.changes) {
      if (sameName(change.fieldId ?? change.field, 'status') && inNames(change.toText, policy.approvalStatuses)) {
        found.push({
          approval: { source: 'transition', by: event.author, at: event.at, atMs, ref: event.id, detail: change.toText ?? '' },
          order: order++
        });
      }
    }
  }
  for (const comment of record.comments) {
    if (isApprovalComment(comment, policy)) {
      const at = commentTime(comment);
      found.push({
        approval: { source: 'comment', by: comment.author, at, atMs: toMillis(at), ref: comment.id, detail: shorten(firstLine(comment.body)) },
        order: order++
      });
    }
  }
  return found.sort((a, b) => a.approval.atMs - b.approval.atMs || a.order - b.order).map((f) => f.approval);
}

export function analyzeApprovals(record: ChangeRecord, policy: Policy): ApprovalAnalysis {
  const all = findApprovals(record, policy);
  const rework = policy.reworkRevokesApproval ? implementationTransitions(record, policy) : [];
  const valid: Approval[] = [];
  const rejected: RejectedApproval[] = [];
  for (const approval of all) {
    if (approval.by?.accountType !== 'atlassian') {
      rejected.push({ approval, reason: 'not-a-person' });
      continue;
    }
    const revokedBy = rework.find((t) => t.atMs > approval.atMs);
    if (revokedBy) {
      rejected.push({ approval, reason: 'revoked', revokedBy });
      continue;
    }
    valid.push(approval);
  }
  return { all, valid, rejected, effective: valid[valid.length - 1] ?? null };
}
