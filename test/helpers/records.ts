import type {
  Attachment,
  ChangeRecord,
  FixVersion,
  HistoryEvent,
  IssueComment,
  IssueLink,
  Person,
  RemoteLink,
  StatusCategory
} from '../../src/core/types';

export const alice: Person = { accountId: 'acc-alice', displayName: 'Alice Author', accountType: 'atlassian' };
export const bob: Person = { accountId: 'acc-bob', displayName: 'Bob Approver', accountType: 'atlassian' };
export const carol: Person = { accountId: 'acc-carol', displayName: 'Carol Coder', accountType: 'atlassian' };
export const automation: Person = {
  accountId: 'acc-automation',
  displayName: 'Automation for Jira',
  accountType: 'app'
};

export const SITE = 'https://acme.atlassian.net';

let sequence = 0;
const nextId = (): string => String(++sequence);

const CATEGORY_BY_STATUS: Record<string, StatusCategory> = {
  'to do': 'new',
  backlog: 'new',
  'in progress': 'indeterminate',
  'in review': 'indeterminate',
  approved: 'indeterminate',
  'ready for release': 'indeterminate',
  done: 'done',
  closed: 'done'
};

export function categoryOf(status: string): StatusCategory {
  return CATEGORY_BY_STATUS[status.toLowerCase()] ?? 'unknown';
}

/** Status change; pass an explicit `undefined` category to simulate Jira giving none. */
export function transition(
  at: string,
  author: Person | null,
  from: string,
  to: string,
  ...category: [StatusCategory | undefined] | []
): HistoryEvent {
  const toCategory = category.length === 0 ? categoryOf(to) : category[0];
  return {
    id: nextId(),
    at,
    author,
    changes: [
      {
        field: 'status',
        fieldId: 'status',
        from: `id-${from}`,
        fromText: from,
        to: `id-${to}`,
        toText: to,
        ...(toCategory === undefined ? {} : { toCategory })
      }
    ]
  };
}

export function edit(
  at: string,
  author: Person | null,
  field: string,
  fromText: string | null,
  toText: string | null,
  fieldId?: string
): HistoryEvent {
  return {
    id: nextId(),
    at,
    author,
    changes: [{ field, ...(fieldId ? { fieldId } : {}), from: null, fromText, to: null, toText }]
  };
}

export function assign(at: string, author: Person | null, from: Person | null, to: Person | null): HistoryEvent {
  return {
    id: nextId(),
    at,
    author,
    changes: [
      {
        field: 'assignee',
        fieldId: 'assignee',
        from: from?.accountId ?? null,
        fromText: from?.displayName ?? null,
        to: to?.accountId ?? null,
        toText: to?.displayName ?? null
      }
    ]
  };
}

export function comment(at: string, author: Person | null, body: string, updated: string | null = null): IssueComment {
  return { id: nextId(), author, created: at, updated, body };
}

export function issueLink(
  type: string,
  relation: string,
  key: string,
  issueType: string,
  status: string,
  statusCategory: StatusCategory = categoryOf(status)
): IssueLink {
  return {
    id: nextId(),
    type,
    relation,
    direction: 'inward',
    issue: { key, summary: `${issueType} ${key}`, issueType, status, statusCategory }
  };
}

export function remoteLink(url: string, title = 'Linked page', relationship?: string): RemoteLink {
  return { id: nextId(), url, title, ...(relationship ? { relationship } : {}) };
}

export function attachment(filename: string, at = '2026-11-04T10:00:00.000Z'): Attachment {
  return { id: nextId(), filename, created: at, author: alice };
}

export function version(name: string, releaseDate: string | null, released = false): FixVersion {
  return { id: `v-${name}`, name, released, releaseDate };
}

/** A bare work item with no history. */
export function record(overrides: Partial<ChangeRecord> = {}): ChangeRecord {
  return {
    key: 'PAY-1',
    id: '10001',
    projectKey: 'PAY',
    summary: 'Add rate limit to card authorisation API',
    url: `${SITE}/browse/PAY-1`,
    siteUrl: SITE,
    issueType: 'Story',
    status: 'To Do',
    statusCategory: 'new',
    created: '2026-11-01T09:00:00.000Z',
    reporter: alice,
    assignee: alice,
    labels: [],
    description: '',
    descriptionLinks: [],
    fixVersions: [],
    history: [],
    comments: [],
    issueLinks: [],
    remoteLinks: [],
    attachments: [],
    ...overrides
  };
}

/**
 * A change that passes every control: Alice implements, Bob approves before the
 * 2.4 release date, a Confluence risk page is linked and a test issue is done.
 */
export function auditReadyRecord(overrides: Partial<ChangeRecord> = {}): ChangeRecord {
  return record({
    status: 'Done',
    statusCategory: 'done',
    fixVersions: [version('2.4', '2026-11-20')],
    history: [
      transition('2026-11-02T08:00:00.000Z', alice, 'To Do', 'In Progress'),
      transition('2026-11-04T16:00:00.000Z', alice, 'In Progress', 'In Review'),
      transition('2026-11-05T10:00:00.000Z', bob, 'In Review', 'Approved'),
      transition('2026-11-06T09:30:00.000Z', alice, 'Approved', 'Done')
    ],
    remoteLinks: [remoteLink(`${SITE}/wiki/spaces/PAY/pages/123/Risk+assessment`, 'Risk assessment PAY-1')],
    issueLinks: [issueLink('Test', 'is tested by', 'PAY-90', 'Test', 'Done')],
    ...overrides
  });
}

/** Fixed evaluation instant used by most tests. */
export const AS_OF = '2026-11-28T12:00:00.000Z';
