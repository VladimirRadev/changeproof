/** Pure mapping from Jira Cloud REST v3 JSON to the engine's ChangeRecord. */
import type {
  AccountType,
  Attachment,
  ChangeRecord,
  FixVersion,
  HistoryEvent,
  IssueComment,
  IssueLink,
  Person,
  RemoteLink,
  StatusCategory
} from '../core/types';
import { adfToText } from './adf';
import type {
  RawAttachment,
  RawComment,
  RawHistory,
  RawIssue,
  RawIssueLink,
  RawRemoteLink,
  RawStatus,
  RawUser,
  RawVersion
} from './raw-types';

const ACCOUNT_TYPES: readonly AccountType[] = ['atlassian', 'app', 'customer'];
const CATEGORIES: readonly StatusCategory[] = ['new', 'indeterminate', 'done'];

export function normalizeSiteUrl(siteUrl: string): string {
  return siteUrl.replace(/\/+$/, '');
}

export function mapPerson(raw: RawUser | null | undefined): Person | null {
  if (!raw?.accountId) return null;
  const type = ACCOUNT_TYPES.find((t) => t === raw.accountType) ?? 'unknown';
  return { accountId: raw.accountId, displayName: raw.displayName ?? 'Unknown user', accountType: type };
}

export function mapCategory(key: string | undefined): StatusCategory {
  return CATEGORIES.find((c) => c === key) ?? 'unknown';
}

/** Status id -> category, from `GET /rest/api/3/status`. */
export function mapStatusCategories(statuses: readonly RawStatus[]): Map<string, StatusCategory> {
  const map = new Map<string, StatusCategory>();
  for (const status of statuses) {
    if (status.id !== undefined) map.set(String(status.id), mapCategory(status.statusCategory?.key));
  }
  return map;
}

export function mapVersion(raw: RawVersion): FixVersion {
  return {
    id: String(raw.id ?? ''),
    name: raw.name ?? '',
    released: raw.released === true,
    releaseDate: raw.releaseDate ?? null
  };
}

export function mapHistory(histories: readonly RawHistory[], statusCategories: ReadonlyMap<string, StatusCategory>): HistoryEvent[] {
  return histories.map((history) => ({
    id: String(history.id ?? ''),
    at: history.created ?? '',
    author: mapPerson(history.author),
    changes: (history.items ?? []).map((item) => {
      const isStatus = (item.fieldId ?? item.field) === 'status';
      return {
        field: item.field ?? item.fieldId ?? '',
        ...(item.fieldId ? { fieldId: item.fieldId } : {}),
        from: item.from ?? null,
        fromText: item.fromString ?? null,
        to: item.to ?? null,
        toText: item.toString ?? null,
        ...(isStatus ? { toCategory: (item.to ? statusCategories.get(item.to) : undefined) ?? 'unknown' } : {})
      };
    })
  }));
}

export function mapComment(raw: RawComment): IssueComment {
  return {
    id: String(raw.id ?? ''),
    author: mapPerson(raw.author),
    created: raw.created ?? '',
    updated: raw.updated ?? null,
    body: adfToText(raw.body).text,
    updateAuthor: mapPerson(raw.updateAuthor)
  };
}

export function mapIssueLink(raw: RawIssueLink): IssueLink | null {
  const inward = raw.inwardIssue;
  const linked = inward ?? raw.outwardIssue;
  if (!linked?.key) return null;
  const fields = linked.fields ?? {};
  return {
    id: String(raw.id ?? ''),
    type: raw.type?.name ?? '',
    relation: (inward ? raw.type?.inward : raw.type?.outward) ?? raw.type?.name ?? '',
    direction: inward ? 'inward' : 'outward',
    issue: {
      key: linked.key,
      summary: fields.summary ?? '',
      issueType: fields.issuetype?.name ?? '',
      status: fields.status?.name ?? '',
      statusCategory: mapCategory(fields.status?.statusCategory?.key)
    }
  };
}

export function mapRemoteLink(raw: RawRemoteLink): RemoteLink | null {
  const url = raw.object?.url;
  if (!url) return null;
  return { id: String(raw.id ?? ''), url, title: raw.object?.title || url, ...(raw.relationship ? { relationship: raw.relationship } : {}) };
}

export function mapAttachment(raw: RawAttachment): Attachment {
  return {
    id: String(raw.id ?? ''),
    filename: raw.filename ?? '',
    created: raw.created ?? '',
    author: mapPerson(raw.author)
  };
}

export interface ChangeRecordParts {
  siteUrl: string;
  issue: RawIssue;
  histories: readonly RawHistory[];
  comments: readonly RawComment[];
  remoteLinks: readonly RawRemoteLink[];
  /** Version details by id (`GET /rest/api/3/version/{id}`); they override the issue's copy. */
  versions: ReadonlyMap<string, FixVersion>;
  statusCategories: ReadonlyMap<string, StatusCategory>;
}

const notNull = <T>(value: T | null): value is T => value !== null;

export function buildChangeRecord(parts: ChangeRecordParts): ChangeRecord {
  const siteUrl = normalizeSiteUrl(parts.siteUrl);
  const fields = parts.issue.fields ?? {};
  const key = parts.issue.key ?? '';
  const description = adfToText(fields.description);
  return {
    key,
    id: String(parts.issue.id ?? ''),
    projectKey: fields.project?.key ?? key.split('-')[0] ?? '',
    summary: fields.summary ?? '',
    url: `${siteUrl}/browse/${key}`,
    siteUrl,
    issueType: fields.issuetype?.name ?? '',
    status: fields.status?.name ?? '',
    statusCategory: mapCategory(fields.status?.statusCategory?.key),
    created: fields.created ?? '',
    reporter: mapPerson(fields.reporter),
    assignee: mapPerson(fields.assignee),
    labels: [...(fields.labels ?? [])],
    description: description.text,
    descriptionLinks: description.links,
    fixVersions: (fields.fixVersions ?? []).map((raw) => {
      const version = mapVersion(raw);
      return parts.versions.get(version.id) ?? version;
    }),
    history: mapHistory(parts.histories, parts.statusCategories),
    comments: parts.comments.map(mapComment),
    issueLinks: (fields.issuelinks ?? []).map(mapIssueLink).filter(notNull),
    remoteLinks: parts.remoteLinks.map(mapRemoteLink).filter(notNull),
    attachments: (fields.attachment ?? []).map(mapAttachment)
  };
}
