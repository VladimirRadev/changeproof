/**
 * JiraApi over Forge: every call runs as the viewing user (`api.asUser()`), so Jira
 * applies that user's permissions. Paths are built with `route` so parameters are
 * escaped and `forge lint` can check the scopes of each endpoint. Every call is retried
 * on HTTP 429 and 503 (see retry.ts), except that a sample-release POST is retried on 429 only.
 */
import api, { __getRuntime, getAppContext, route, type APIResponse } from '@forge/api';
import { readCodeActivity } from '../twg/teamwork-graph';
import { JiraApiError, type JiraApi, type JiraProjectApi, type JiraSampleApi } from './api';
import { withRetry } from './retry';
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

/** Jira's errorMessages and errors from the whole body, before any cut; other bodies are cut to 300 characters. */
async function errorBody(response: APIResponse): Promise<string> {
  const text = await response.text().catch(() => '');
  try {
    const { errorMessages, errors } = JSON.parse(text) as { errorMessages?: unknown; errors?: unknown };
    if (errorMessages !== undefined || errors !== undefined) return JSON.stringify({ errorMessages, errors });
  } catch {
    // Not JSON.
  }
  return text.slice(0, 300);
}

async function readJson<T>(response: APIResponse, operation: string): Promise<T> {
  if (!response.ok) throw new JiraApiError(response.status, operation, await errorBody(response));
  return (await response.json()) as T;
}

const JSON_HEADERS = { Accept: 'application/json' };
const POST_RETRY_STATUSES: ReadonlySet<number> = new Set([429]);

/** Ids only, as many per page as Jira allows for an id-only search. */
const COUNT_PAGE_SIZE = 1000;

/** The cloud id of the Jira site this invocation runs for; Teamwork Graph needs it in its query context. */
function siteCloudId(): string | undefined {
  try {
    const fromInstall = getAppContext().installation?.contexts.find((c) => c.cloudId)?.cloudId;
    return fromInstall ?? /site\/([0-9a-f-]+)$/i.exec(__getRuntime().contextAri ?? '')?.[1];
  } catch {
    return undefined;
  }
}

export function createForgeJiraApi(): JiraApi & JiraProjectApi {
  const app = api.asApp();
  const user = api.asUser();
  const jira = { requestJira: (...args: Parameters<typeof user.requestJira>) => withRetry(() => user.requestJira(...args)) };
  return {
    // Teamwork Graph exists only on asUser(); scopes read:graph:issue:jira, read:graph:pull-request:external, read:graph:deployment:external.
    getCodeActivity: (issueId, attempts) =>
      readCodeActivity(
        (query, variables, operationName, headers) =>
          withRetry(() => user.requestTeamworkGraph(query, variables, operationName, undefined, headers)),
        siteCloudId(),
        issueId,
        attempts
      ),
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

/**
 * The sample-release writes (see JiraSampleApi) as the calling administrator (`user`) or as
 * the ChangeProof app account (`app`). Nothing else in ChangeProof writes to Jira.
 */
export function createForgeSampleApi(as: 'user' | 'app'): JiraSampleApi {
  const client = as === 'app' ? api.asApp() : api.asUser();
  const request = (...args: Parameters<typeof client.requestJira>) =>
    // A 503 can come after Jira saved a POST, and a second POST would create a second item: POST retries only 429.
    withRetry(() => client.requestJira(...args), args[1]?.method === 'POST' ? { retryOn: POST_RETRY_STATUSES } : {});
  const send = async (operation: string, path: ReturnType<typeof route>, method: string, body: unknown): Promise<APIResponse> => {
    const response = await request(path, {
      method,
      headers: { ...JSON_HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!response.ok) throw new JiraApiError(response.status, operation, await errorBody(response));
    return response;
  };
  const get = async <T>(operation: string, path: ReturnType<typeof route>): Promise<T> =>
    readJson<T>(await request(path, { headers: JSON_HEADERS }), operation);
  return {
    getMyself: () => get<RawUser>('current user', route`/rest/api/3/myself`),
    getProject: (projectKey) => get<{ id?: string }>(`project ${projectKey}`, route`/rest/api/3/project/${projectKey}`),
    getProjectStatuses: (projectKey) =>
      get<RawIssueTypeStatuses[]>(`statuses of ${projectKey}`, route`/rest/api/3/project/${projectKey}/statuses`),
    async isAssignable(projectKey, accountId) {
      const users = await get<RawUser[]>(
        'assignable users',
        route`/rest/api/3/user/assignable/search?project=${projectKey}&accountId=${accountId}`
      );
      return users.some((u) => u.accountId === accountId);
    },
    getMyPermissions: (projectKey, permissions) =>
      get<RawMyPermissions>(
        `permissions in ${projectKey}`,
        route`/rest/api/3/mypermissions?projectKey=${projectKey}&permissions=${permissions.join(',')}`
      ),
    async createVersion(version) {
      return (await send('create version', route`/rest/api/3/version`, 'POST', version)).json() as Promise<RawVersion>;
    },
    async createIssue(fields) {
      const created = (await (await send('create work item', route`/rest/api/3/issue`, 'POST', { fields })).json()) as { key?: string };
      if (!created.key) throw new JiraApiError(500, 'create work item', 'Jira returned no key');
      return created.key;
    },
    async getTransitions(key) {
      return (await get<{ transitions?: RawTransition[] }>(`transitions of ${key}`, route`/rest/api/3/issue/${key}/transitions`)).transitions ?? [];
    },
    async transition(key, transitionId) {
      await send(`move ${key}`, route`/rest/api/3/issue/${key}/transitions`, 'POST', { transition: { id: transitionId } });
    },
    async addComment(key, body) {
      await send(`comment on ${key}`, route`/rest/api/3/issue/${key}/comment`, 'POST', { body });
    },
    async assign(key, accountId) {
      await send(`assign ${key}`, route`/rest/api/3/issue/${key}/assignee`, 'PUT', { accountId });
    },
    async editIssue(key, fields) {
      await send(`edit ${key}`, route`/rest/api/3/issue/${key}`, 'PUT', { fields });
    }
  };
}
