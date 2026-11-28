/**
 * JiraApi over Forge: every call runs as the viewing user (`api.asUser()`), so Jira
 * applies that user's permissions. Paths are built with `route` so parameters are
 * escaped and `forge lint` can check the scopes of each endpoint. Every call is retried
 * on HTTP 429 and 503 (see retry.ts).
 */
import api, { route, type APIResponse } from '@forge/api';
import { JiraApiError, type JiraApi, type JiraProjectApi } from './api';
import { withRetry } from './retry';
import type {
  RawChangelogPage,
  RawCommentPage,
  RawIssue,
  RawMyPermissions,
  RawRemoteLink,
  RawSearchPage,
  RawServerInfo,
  RawStatus,
  RawUser,
  RawVersion
} from './raw-types';

async function readJson<T>(response: APIResponse, operation: string): Promise<T> {
  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 300);
    throw new JiraApiError(response.status, operation, detail);
  }
  return (await response.json()) as T;
}

const JSON_HEADERS = { Accept: 'application/json' };

/** Ids only, as many per page as Jira allows for an id-only search. */
const COUNT_PAGE_SIZE = 1000;

export function createForgeJiraApi(): JiraApi & JiraProjectApi {
  const app = api.asApp();
  const user = api.asUser();
  const jira = { requestJira: (...args: Parameters<typeof user.requestJira>) => withRetry(() => user.requestJira(...args)) };
  return {
    async getIssue(key, fields) {
      const response = await jira.requestJira(route`/rest/api/3/issue/${key}?fields=${fields.join(',')}`, {
        headers: JSON_HEADERS
      });
      return readJson<RawIssue>(response, `issue ${key}`);
    },
    async getChangelogPage(key, startAt, maxResults) {
      const response = await jira.requestJira(
        route`/rest/api/3/issue/${key}/changelog?startAt=${startAt}&maxResults=${maxResults}`,
        { headers: JSON_HEADERS }
      );
      return readJson<RawChangelogPage>(response, `changelog ${key}`);
    },
    async getCommentPage(key, startAt, maxResults) {
      const response = await jira.requestJira(
        route`/rest/api/3/issue/${key}/comment?startAt=${startAt}&maxResults=${maxResults}&orderBy=created`,
        { headers: JSON_HEADERS }
      );
      return readJson<RawCommentPage>(response, `comments ${key}`);
    },
    async getRemoteLinks(key) {
      const response = await jira.requestJira(route`/rest/api/3/issue/${key}/remotelink`, { headers: JSON_HEADERS });
      return readJson<RawRemoteLink[]>(response, `remote links ${key}`);
    },
    async getVersion(id) {
      const response = await jira.requestJira(route`/rest/api/3/version/${id}`, { headers: JSON_HEADERS });
      return readJson<RawVersion>(response, `version ${id}`);
    },
    async getStatuses() {
      const response = await jira.requestJira(route`/rest/api/3/status`, { headers: JSON_HEADERS });
      return readJson<RawStatus[]>(response, 'statuses');
    },
    async searchJql(request) {
      const response = await jira.requestJira(route`/rest/api/3/search/jql`, {
        method: 'POST',
        headers: { ...JSON_HEADERS, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jql: request.jql,
          fields: request.fields,
          maxResults: request.maxResults,
          ...(request.nextPageToken ? { nextPageToken: request.nextPageToken } : {})
        })
      });
      return readJson<RawSearchPage>(response, 'JQL search');
    },
    async getProjectVersions(projectKey) {
      const response = await jira.requestJira(route`/rest/api/3/project/${projectKey}/versions`, { headers: JSON_HEADERS });
      return readJson<RawVersion[]>(response, `versions of ${projectKey}`);
    },
    async getMyself() {
      const response = await jira.requestJira(route`/rest/api/3/myself`, { headers: JSON_HEADERS });
      return readJson<RawUser>(response, 'current user');
    },
    async getServerInfo() {
      const response = await jira.requestJira(route`/rest/api/3/serverInfo`, { headers: JSON_HEADERS });
      return readJson<RawServerInfo>(response, 'server info');
    },
    async countIssuesAsApp(jql, nextPageToken) {
      const response = await withRetry(() =>
        app.requestJira(route`/rest/api/3/search/jql`, {
          method: 'POST',
          headers: { ...JSON_HEADERS, 'Content-Type': 'application/json' },
          // No fields: Jira returns only issue ids, and only their number leaves this function.
          body: JSON.stringify({ jql, maxResults: COUNT_PAGE_SIZE, ...(nextPageToken ? { nextPageToken } : {}) })
        })
      );
      const page = await readJson<RawSearchPage>(response, 'JQL count');
      return { count: page.issues?.length ?? 0, ...(page.nextPageToken ? { nextPageToken: page.nextPageToken } : {}), ...(page.isLast !== undefined ? { isLast: page.isLast } : {}) };
    },
    async getMyPermissions(projectKey, permissions) {
      const response = await jira.requestJira(
        route`/rest/api/3/mypermissions?projectKey=${projectKey}&permissions=${permissions.join(',')}`,
        { headers: JSON_HEADERS }
      );
      return readJson<RawMyPermissions>(response, `permissions in ${projectKey}`);
    }
  };
}
