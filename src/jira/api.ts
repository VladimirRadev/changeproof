/**
 * The Jira operations the adapter needs, one method per REST endpoint. The Forge
 * implementation lives in `forge-client.ts`; tests use an in-memory one backed by
 * recorded responses.
 */
import type { CodeActivity } from '../core/types';
import type {
  RawChangelogPage,
  RawCommentPage,
  RawIssue,
  RawIssueTypeStatuses,
  RawMyPermissions,
  RawRemoteLink,
  RawSearchPage,
  RawServerInfo,
  RawStatus,
  RawTransition,
  RawUser,
  RawVersion
} from './raw-types';

export interface SearchRequest {
  jql: string;
  fields: readonly string[];
  maxResults: number;
  nextPageToken?: string;
}

export interface JiraApi {
  /** `GET /rest/api/3/issue/{key}?fields=...` */
  getIssue(key: string, fields: readonly string[]): Promise<RawIssue>;
  /** `GET /rest/api/3/issue/{key}/changelog?startAt&maxResults` */
  getChangelogPage(key: string, startAt: number, maxResults: number): Promise<RawChangelogPage>;
  /** `GET /rest/api/3/issue/{key}/comment?startAt&maxResults&orderBy=created` */
  getCommentPage(key: string, startAt: number, maxResults: number): Promise<RawCommentPage>;
  /** `GET /rest/api/3/issue/{key}/remotelink` */
  getRemoteLinks(key: string): Promise<RawRemoteLink[]>;
  /** `GET /rest/api/3/version/{id}` */
  getVersion(id: string): Promise<RawVersion>;
  /** `GET /rest/api/3/status` */
  getStatuses(): Promise<RawStatus[]>;
  /** `POST /rest/api/3/search/jql` (enhanced JQL search, token paging) */
  searchJql(request: SearchRequest): Promise<RawSearchPage>;
  /**
   * Teamwork Graph (`/graphql/twg`): pull requests and deployments linked to the work item with
   * this numeric id. Never throws. Absent where no signed-in user can call the graph. `attempts` > 1
   * retries the graph's "temporarily unavailable" answer.
   */
  getCodeActivity?(issueId: string, attempts: number): Promise<CodeActivity>;
}

/** Project-level and identity calls used by the release page, the settings page and the Rovo actions. */
export interface JiraProjectApi {
  /** `GET /rest/api/3/project/{key}/versions` */
  getProjectVersions(projectKey: string): Promise<RawVersion[]>;
  /** `GET /rest/api/3/myself` (scope `read:jira-user`) */
  getMyself(): Promise<RawUser>;
  /** `GET /rest/api/3/serverInfo` (no scope needed) */
  getServerInfo(): Promise<RawServerInfo>;
  /** `GET /rest/api/3/mypermissions?projectKey&permissions` */
  getMyPermissions(projectKey: string, permissions: readonly string[]): Promise<RawMyPermissions>;
  /**
   * One page of `POST /rest/api/3/search/jql` as the APP (ids only), reduced to a count: how
   * many work items match, whatever the viewer may see. Never returns content.
   */
  countIssuesAsApp(jql: string, nextPageToken?: string): Promise<IssueCountPage>;
}

/**
 * The only Jira writes ChangeProof makes: the settings page's "Create sample release",
 * which a project administrator starts. One instance acts as that administrator, one as
 * the ChangeProof app account.
 */
export interface JiraSampleApi {
  /** `GET /rest/api/3/myself` */
  getMyself(): Promise<RawUser>;
  /** `GET /rest/api/3/project/{key}` (the project id) */
  getProject(projectKey: string): Promise<{ id?: string }>;
  /** `GET /rest/api/3/project/{key}/statuses` */
  getProjectStatuses(projectKey: string): Promise<RawIssueTypeStatuses[]>;
  /** `GET /rest/api/3/user/assignable/search?project&accountId`: true when Jira lists the account. */
  isAssignable(projectKey: string, accountId: string): Promise<boolean>;
  /** `GET /rest/api/3/mypermissions?projectKey&permissions` */
  getMyPermissions(projectKey: string, permissions: readonly string[]): Promise<RawMyPermissions>;
  /** `POST /rest/api/3/version` */
  createVersion(version: { projectId: number; name: string; releaseDate: string; description: string }): Promise<RawVersion>;
  /** `POST /rest/api/3/issue`, returns the new key. */
  createIssue(fields: Record<string, unknown>): Promise<string>;
  /** `GET /rest/api/3/issue/{key}/transitions` */
  getTransitions(key: string): Promise<RawTransition[]>;
  /** `POST /rest/api/3/issue/{key}/transitions` */
  transition(key: string, transitionId: string): Promise<void>;
  /** `POST /rest/api/3/issue/{key}/comment` with an ADF body. */
  addComment(key: string, body: unknown): Promise<void>;
  /** `PUT /rest/api/3/issue/{key}/assignee` */
  assign(key: string, accountId: string): Promise<void>;
  /** `PUT /rest/api/3/issue/{key}` */
  editIssue(key: string, fields: Record<string, unknown>): Promise<void>;
}

export interface IssueCountPage {
  count: number;
  nextPageToken?: string;
  isLast?: boolean;
}

export class JiraApiError extends Error {
  constructor(
    readonly status: number,
    readonly operation: string,
    readonly detail: string
  ) {
    super(`Jira ${operation} failed with HTTP ${status}${detail ? `: ${detail}` : ''}`);
    this.name = 'JiraApiError';
  }
}
