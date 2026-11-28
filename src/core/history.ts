/** Read the item's past from its changelog: status moves and who was assignee when. */
import type { Policy } from './policy';
import { inNames, sameName } from './text';
import { toMillis } from './time';
import type { ChangeRecord, HistoryEvent, Person, StatusCategory } from './types';

export interface StatusTransition {
  eventId: string;
  at: string;
  atMs: number;
  author: Person | null;
  from: string | null;
  to: string;
  toCategory: StatusCategory | undefined;
}

export interface AccountRef {
  accountId: string;
  displayName: string;
}

/** Changelog entries sorted oldest first (stable for equal times). */
export function sortedHistory(record: ChangeRecord): { event: HistoryEvent; atMs: number }[] {
  return record.history
    .map((event, index) => ({ event, atMs: toMillis(event.at), index }))
    .sort((a, b) => a.atMs - b.atMs || a.index - b.index)
    .map(({ event, atMs }) => ({ event, atMs }));
}

export function statusTransitions(record: ChangeRecord): StatusTransition[] {
  const result: StatusTransition[] = [];
  for (const { event, atMs } of sortedHistory(record)) {
    for (const change of event.changes) {
      if (sameName(change.fieldId ?? change.field, 'status') && change.toText) {
        result.push({
          eventId: event.id,
          at: event.at,
          atMs,
          author: event.author,
          from: change.fromText,
          to: change.toText,
          toCategory: change.toCategory
        });
      }
    }
  }
  return result;
}

/** Moves into an implementation status, optionally only those strictly before `beforeMs`. */
export function implementationTransitions(record: ChangeRecord, policy: Policy, beforeMs?: number): StatusTransition[] {
  return statusTransitions(record).filter(
    (t) => inNames(t.to, policy.implementationStatuses) && (beforeMs === undefined || t.atMs < beforeMs)
  );
}

/** A status counts as done by its category, or by name when Jira gave no category. */
export function isDoneStatus(name: string, category: StatusCategory | undefined, policy: Policy): boolean {
  if (category === 'done') return true;
  if (category === undefined || category === 'unknown') return inNames(name, policy.doneStatuses);
  return false;
}

export function isDoneTransition(t: StatusTransition, policy: Policy): boolean {
  return isDoneStatus(t.to, t.toCategory, policy);
}

export function firstDoneTransition(record: ChangeRecord, policy: Policy): StatusTransition | null {
  return statusTransitions(record).find((t) => isDoneTransition(t, policy)) ?? null;
}

interface AssigneeChange {
  atMs: number;
  from: AccountRef | null;
  to: AccountRef | null;
}

function ref(id: string | null, name: string | null): AccountRef | null {
  return id ? { accountId: id, displayName: name ?? id } : null;
}

function assigneeChanges(record: ChangeRecord): AssigneeChange[] {
  const changes: AssigneeChange[] = [];
  for (const { event, atMs } of sortedHistory(record)) {
    for (const change of event.changes) {
      if (sameName(change.fieldId ?? change.field, 'assignee')) {
        changes.push({ atMs, from: ref(change.from, change.fromText), to: ref(change.to, change.toText) });
      }
    }
  }
  return changes;
}

/** The assignee just before `atMs`; changes saved at that same instant are not yet applied. */
export function assigneeBefore(record: ChangeRecord, atMs: number): AccountRef | null {
  const changes = assigneeChanges(record);
  if (changes.length === 0) {
    return record.assignee ? { accountId: record.assignee.accountId, displayName: record.assignee.displayName } : null;
  }
  let current = changes[0]!.from;
  for (const change of changes) {
    if (change.atMs >= atMs) break;
    current = change.to;
  }
  return current;
}

const labelTokens = (text: string | null): string[] => (text ?? '').split(/\s+/).filter((t) => t !== '');

/**
 * When `label` was last added according to the changelog (Jira writes the label list as
 * space-separated text), or null when the changelog never shows it being added, which
 * means it was set when the work item was created.
 */
export function labelAddedAt(record: ChangeRecord, label: string): { atMs: number; author: Person | null } | null {
  let added: { atMs: number; author: Person | null } | null = null;
  for (const { event, atMs } of sortedHistory(record)) {
    for (const change of event.changes) {
      if (!sameName(change.fieldId ?? change.field, 'labels')) continue;
      if (inNames(label, labelTokens(change.toText)) && !inNames(label, labelTokens(change.fromText))) {
        added = { atMs, author: event.author };
      }
    }
  }
  return added;
}

/** Every distinct account that was assignee at some point before `atMs`, in order of first appearance. */
export function assigneesBefore(record: ChangeRecord, atMs: number): AccountRef[] {
  const changes = assigneeChanges(record);
  const seen = new Map<string, AccountRef>();
  const add = (person: AccountRef | null): void => {
    if (person && !seen.has(person.accountId)) seen.set(person.accountId, person);
  };
  if (changes.length === 0) {
    add(assigneeBefore(record, atMs));
  } else {
    add(changes[0]!.from);
    for (const change of changes) {
      if (change.atMs >= atMs) break;
      add(change.to);
    }
  }
  return [...seen.values()];
}
