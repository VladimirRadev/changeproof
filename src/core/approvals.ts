/**
 * Finds approvals in an item's history and decides which one is the approval of record.
 *
 * An approval is a move into an approval status, or a comment that states an approval:
 * its first line outside quoted text starts with an approval word ("Approved", "LGTM")
 * as a statement (not a question, not "not approved"), or one of its lines outside
 * quoted text is a standalone approval command ("/approve"). It is valid when a person
 * (not an app, not an unknown user) recorded it, nobody else edited the comment, and no
 * later rework (a move back into an implementation status) revoked it.
 *
 * The approval of record is the earliest valid approval whose approver is independent
 * (see `assessIndependence`); when no valid approval is independent, the earliest valid
 * approval. Later extra approvals therefore never change the verdict.
 */
import { implementationTransitions, sortedHistory, type StatusTransition } from './history';
import { assessIndependence, type Independence } from './independence';
import type { Policy } from './policy';
import { inNames, sameName } from './text';
import { toMillis } from './time';
import type { Approval, ChangeRecord, IssueComment, Person } from './types';

export interface RejectedApproval {
  approval: Approval;
  reason: 'not-a-person' | 'edited-by-other' | 'revoked';
  /** For `revoked`: the rework that revoked it. */
  revokedBy?: StatusTransition;
  /** For `edited-by-other`: who last edited the approval comment. */
  editedBy?: Person;
}

export interface ApprovalAnalysis {
  /** Every approval found, oldest first. */
  all: Approval[];
  /** Approvals that count, oldest first. */
  valid: Approval[];
  rejected: RejectedApproval[];
  /** The approval of record: the earliest independent valid approval, else the earliest valid one. */
  effective: Approval | null;
  /** Segregation-of-duties result for the approval of record (C2). */
  independence: Independence | null;
}

const MAX_DETAIL = 80;

function shorten(text: string): string {
  return text.length > MAX_DETAIL ? `${text.slice(0, MAX_DETAIL - 1)}…` : text;
}

/** Comment lines that are not quoted: `{quote}…{quote}` blocks and lines starting with `>` are dropped. */
export function unquotedLines(body: string): string[] {
  return body
    .replace(/\{quote\}[\s\S]*?(?:\{quote\}|$)/gi, '\n')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('>'));
}

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const words = (list: readonly string[]): string[] => list.map((w) => w.trim()).filter((w) => w !== '');

/** True when `line` starts with `prefix` as a statement: a whole word, not a question, not "not approved". */
function isStatement(line: string, prefix: string): boolean {
  if (!new RegExp(`^${escapeRegExp(prefix)}(?![\\p{L}\\p{N}])`, 'iu').test(line)) return false;
  const firstSentence = line.split(/[.!;]/)[0] ?? '';
  if (firstSentence.includes('?')) return false;
  return !new RegExp(`\\bnot\\s+(?:yet\\s+)?${escapeRegExp(prefix)}`, 'i').test(line);
}

/** A standalone command: the whole line, with nothing but `.` or `!` after it. */
function isCommand(line: string, command: string): boolean {
  return new RegExp(`^${escapeRegExp(command)}[.!]*$`, 'i').test(line);
}

/** The comment line that records an approval, or null when the comment is no approval. */
export function approvalLine(body: string, policy: Policy): string | null {
  const lines = unquotedLines(body);
  const first = lines[0];
  if (first !== undefined && words(policy.approvalCommentPrefixes).some((p) => isStatement(first, p))) return first;
  const commands = words(policy.approvalCommentKeywords);
  return lines.find((line) => commands.some((c) => isCommand(line, c))) ?? null;
}

/** The time an approval comment says what it says now: its last edit, if any. */
function commentTime(comment: IssueComment): string {
  if (comment.updated && toMillis(comment.updated) > toMillis(comment.created)) return comment.updated;
  return comment.created;
}

/** The person who edited the comment when that is someone other than its author, else null. */
function otherEditor(comment: IssueComment): Person | null {
  const editor = comment.updateAuthor;
  if (!editor || !comment.updated || toMillis(comment.updated) <= toMillis(comment.created)) return null;
  return editor.accountId !== comment.author?.accountId ? editor : null;
}

interface Found {
  approval: Approval;
  editedBy: Person | null;
}

function findAll(record: ChangeRecord, policy: Policy): Found[] {
  const found: (Found & { order: number })[] = [];
  let order = 0;
  for (const { event, atMs } of sortedHistory(record)) {
    for (const change of event.changes) {
      if (sameName(change.fieldId ?? change.field, 'status') && inNames(change.toText, policy.approvalStatuses)) {
        found.push({
          approval: { source: 'transition', by: event.author, at: event.at, atMs, ref: event.id, detail: change.toText ?? '' },
          editedBy: null,
          order: order++
        });
      }
    }
  }
  for (const comment of record.comments) {
    const line = approvalLine(comment.body, policy);
    if (line !== null) {
      const at = commentTime(comment);
      found.push({
        approval: { source: 'comment', by: comment.author, at, atMs: toMillis(at), ref: comment.id, detail: shorten(line) },
        editedBy: otherEditor(comment),
        order: order++
      });
    }
  }
  return found.sort((a, b) => a.approval.atMs - b.approval.atMs || a.order - b.order).map(({ approval, editedBy }) => ({ approval, editedBy }));
}

export function findApprovals(record: ChangeRecord, policy: Policy): Approval[] {
  return findAll(record, policy).map((f) => f.approval);
}

export function analyzeApprovals(record: ChangeRecord, policy: Policy): ApprovalAnalysis {
  const found = findAll(record, policy);
  const rework = policy.reworkRevokesApproval ? implementationTransitions(record, policy) : [];
  const valid: Approval[] = [];
  const rejected: RejectedApproval[] = [];
  for (const { approval, editedBy } of found) {
    if (approval.by?.accountType !== 'atlassian') {
      rejected.push({ approval, reason: 'not-a-person' });
      continue;
    }
    if (editedBy) {
      rejected.push({ approval, reason: 'edited-by-other', editedBy });
      continue;
    }
    const revokedBy = rework.find((t) => t.atMs > approval.atMs);
    if (revokedBy) {
      rejected.push({ approval, reason: 'revoked', revokedBy });
      continue;
    }
    valid.push(approval);
  }

  const assessed = valid.map((approval) => ({ approval, independence: assessIndependence(record, policy, approval) }));
  const ofRecord = assessed.find((a) => a.independence.status === 'PASS') ?? assessed[0] ?? null;
  return {
    all: found.map((f) => f.approval),
    valid,
    rejected,
    effective: ofRecord?.approval ?? null,
    independence: ofRecord?.independence ?? null
  };
}
