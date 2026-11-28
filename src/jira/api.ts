/**
 * The Jira operations the adapter needs, one method per REST endpoint. The Forge
 * implementation lives in `forge-client.ts`; tests use an in-memory one backed by
 * recorded responses.
 */
import type { RawChangelogPage, RawCommentPage, RawIssue, RawRemoteLink, RawSearchPage, RawStatus, RawVersion } from './raw-types';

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
