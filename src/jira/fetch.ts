/**
 * Reads everything ChangeProof needs from Jira, through a JiraApi, and builds
 * ChangeRecords: issue fields, the full paged changelog, all comments, remote links,
 * version details and status categories. Release reads use the enhanced JQL search.
 */
import type { ChangeRecord, FixVersion, StatusCategory } from '../core/types';
import type { JiraApi, JiraProjectApi } from './api';
import { buildChangeRecord, mapStatusCategories, mapVersion } from './mapping';
import type { RawComment, RawHistory, RawIssue } from './raw-types';

/** Issue fields requested from Jira; nothing else is read. */
export const ISSUE_FIELDS: readonly string[] = [
  'summary',
  'status',
  'issuetype',
  'assignee',
  'reporter',
  'labels',
  'fixVersions',
  'issuelinks',
  'attachment',
  'description',
  'created',
  'project'
];

const PAGE_SIZE = 100;
const SEARCH_PAGE_SIZE = 50;
/** Hard stop against a misbehaving API: 200 pages x 100 entries. */
export const MAX_PAGES = 200;

/** Thrown instead of evaluating partial history when a paged read does not end within MAX_PAGES. */
export class PageLimitError extends Error {
  constructor(what: string) {
    super(`${what} more than ${MAX_PAGES} pages; ChangeProof stopped instead of reading part of it.`);
    this.name = 'PageLimitError';
  }
}

export interface FetchOptions {
  /** Site base URL, e.g. `https://acme.atlassian.net`, used for evidence links. */
  siteUrl: string;
}

/** Shared per request so that statuses and versions are read once per evaluation. */
interface FetchSession {
  api: JiraApi;
  siteUrl: string;
  statusCategories: Promise<Map<string, StatusCategory>>;
  versions: Map<string, Promise<FixVersion>>;
}

function openSession(api: JiraApi, siteUrl: string): FetchSession {
  return { api, siteUrl, statusCategories: api.getStatuses().then(mapStatusCategories), versions: new Map() };
}

async function readChangelog(api: JiraApi, key: string): Promise<RawHistory[]> {
  const all: RawHistory[] = [];
  let startAt = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await api.getChangelogPage(key, startAt, PAGE_SIZE);
    const values = result.values ?? [];
    all.push(...values);
    if (result.isLast === true || values.length === 0) return all;
    startAt += values.length;
    if (result.total !== undefined && startAt >= result.total) return all;
  }
  throw new PageLimitError(`The changelog of ${key} has`);
}

async function readComments(api: JiraApi, key: string): Promise<RawComment[]> {
  const all: RawComment[] = [];
  let startAt = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await api.getCommentPage(key, startAt, PAGE_SIZE);
    const comments = result.comments ?? [];
    all.push(...comments);
    startAt += comments.length;
    if (comments.length === 0 || result.total === undefined || startAt >= result.total) return all;
  }
  throw new PageLimitError(`The comments of ${key} have`);
}

function versionDetails(session: FetchSession, id: string): Promise<FixVersion> {
  let pending = session.versions.get(id);
  if (!pending) {
    pending = session.api.getVersion(id).then(mapVersion);
    session.versions.set(id, pending);
  }
  return pending;
}

/** `graphAttempts`: 3 for one work item (the panel may retry a busy Teamwork Graph), 1 per item of a release. */
async function recordFromIssue(session: FetchSession, issue: RawIssue, graphAttempts: number): Promise<ChangeRecord> {
  const key = issue.key ?? '';
  const versionIds = (issue.fields?.fixVersions ?? []).map((v) => String(v.id ?? '')).filter((id) => id !== '');
  const [histories, comments, remoteLinks, statusCategories, versions, codeActivity] = await Promise.all([
    readChangelog(session.api, key),
    readComments(session.api, key),
    session.api.getRemoteLinks(key),
    session.statusCategories,
    Promise.all(versionIds.map((id) => versionDetails(session, id))),
    session.api.getCodeActivity?.(String(issue.id ?? ''), graphAttempts)
  ]);
  const record = buildChangeRecord({
    siteUrl: session.siteUrl,
    issue,
    histories,
    comments,
    remoteLinks,
    versions: new Map(versions.map((v) => [v.id, v])),
    statusCategories
  });
  return codeActivity ? { ...record, codeActivity } : record;
}

/** Builds the ChangeRecord of one work item. */
export async function fetchChangeRecord(api: JiraApi, key: string, options: FetchOptions): Promise<ChangeRecord> {
  const session = openSession(api, options.siteUrl);
  // Avoid an unhandled rejection if the issue read fails before statuses are awaited.
  session.statusCategories.catch(() => undefined);
  const issue = await api.getIssue(key, ISSUE_FIELDS);
  return recordFromIssue(session, issue, 3);
}

export interface ReleaseSelector {
  projectKey: string;
  /** The version id (preferred) or its name. */
  version: { id?: string; name?: string };
}

const PROJECT_KEY = /^[A-Z][A-Z0-9_]*$/i;
const quoteJql = (value: string): string => `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** `project = "PAY" AND fixVersion = 10020 ORDER BY key ASC`. */
export function buildReleaseJql(projectKey: string, version: { id?: string; name?: string }): string {
  if (!PROJECT_KEY.test(projectKey)) throw new Error(`Invalid project key: ${JSON.stringify(projectKey)}`);
  let versionClause: string;
  if (version.id && /^\d+$/.test(version.id)) versionClause = version.id;
  else if (version.name) versionClause = quoteJql(version.name);
  else throw new Error('A version id or name is required');
  return `project = ${quoteJql(projectKey)} AND fixVersion = ${versionClause} ORDER BY key ASC`;
}

/** Runs `fn` over `items` with at most `limit` calls in flight; results keep the input order. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return results;
}

/**
 * Largest release ChangeProof evaluates in one request. Each work item costs three Jira
 * calls; on Jira Cloud 12 items took 1 to 3 s, so 100 stays well inside the 25 s limit
 * of a UI resolver instead of failing with a timeout.
 */
export const MAX_RELEASE_ISSUES = 100;

export class ReleaseTooLargeError extends Error {
  constructor(readonly limit: number) {
    super(
      `This version has more than ${limit} work items. ChangeProof evaluates releases of up to ${limit} work items; ` +
        'split the release into smaller versions.'
    );
    this.name = 'ReleaseTooLargeError';
  }
}

/** Builds the ChangeRecords of every work item in a project version. */
export async function fetchReleaseRecords(
  api: JiraApi,
  selector: ReleaseSelector,
  options: FetchOptions & { concurrency?: number }
): Promise<ChangeRecord[]> {
  const jql = buildReleaseJql(selector.projectKey, selector.version);
  const session = openSession(api, options.siteUrl);
  session.statusCategories.catch(() => undefined);

  const issues: RawIssue[] = [];
  let nextPageToken: string | undefined;
  for (let page = 0; ; page++) {
    if (page >= MAX_PAGES) throw new PageLimitError('The search for the work items of this version has');
    const result = await api.searchJql({
      jql,
      fields: ISSUE_FIELDS,
      maxResults: SEARCH_PAGE_SIZE,
      ...(nextPageToken ? { nextPageToken } : {})
    });
    issues.push(...(result.issues ?? []));
    if (issues.length > MAX_RELEASE_ISSUES) throw new ReleaseTooLargeError(MAX_RELEASE_ISSUES);
    nextPageToken = result.nextPageToken;
    if (result.isLast === true || !nextPageToken) break;
  }
  return mapLimit(issues, options.concurrency ?? 4, (issue) => recordFromIssue(session, issue, 1));
}

const KEYS_PAGE_SIZE = 100;

/**
 * The keys of the version's work items as the user behind `api` sees them now: the same
 * JQL as the release read (`project = X AND fixVersion = <id>`), run as that user and paged.
 * A deleted or hidden work item simply is not in the answer, so this never fails on a key
 * that no longer exists (a `key in (...)` query can be rejected for that).
 */
export async function releaseKeysAsViewer(api: JiraApi, selector: ReleaseSelector): Promise<Set<string>> {
  const jql = buildReleaseJql(selector.projectKey, selector.version);
  const keys = new Set<string>();
  let nextPageToken: string | undefined;
  for (let page = 0; ; page++) {
    if (page >= MAX_PAGES) throw new PageLimitError('The search for the work items of this version has');
    const result = await api.searchJql({ jql, fields: ['summary'], maxResults: KEYS_PAGE_SIZE, ...(nextPageToken ? { nextPageToken } : {}) });
    for (const issue of result.issues ?? []) if (issue.key) keys.add(issue.key);
    nextPageToken = result.nextPageToken;
    if (result.isLast === true || !nextPageToken) return keys;
  }
}

/**
 * How many work items the version holds as the APP sees them (a number only). The release
 * page compares it with what the viewer's own search returned, to say how many are hidden.
 */
export async function countReleaseIssuesAsApp(
  api: Pick<JiraProjectApi, 'countIssuesAsApp'>,
  selector: ReleaseSelector
): Promise<number> {
  const jql = buildReleaseJql(selector.projectKey, selector.version).replace(/ ORDER BY .*$/, '');
  let total = 0;
  let nextPageToken: string | undefined;
  for (let page = 0; ; page++) {
    if (page >= MAX_PAGES) throw new PageLimitError('The count of the work items of this version has');
    const result = await api.countIssuesAsApp(jql, nextPageToken);
    total += result.count;
    nextPageToken = result.nextPageToken;
    if (result.isLast === true || !nextPageToken) return total;
  }
}
