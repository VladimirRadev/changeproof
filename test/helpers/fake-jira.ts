import { JiraApiError, type JiraApi, type JiraProjectApi, type SearchRequest } from '../../src/jira/api';
import type { RawChangelogPage, RawCommentPage, RawIssue, RawRemoteLink, RawSearchPage, RawStatus, RawVersion } from '../../src/jira/raw-types';
import { fixture, FIXTURE_ACCOUNT } from './fixtures';

export type FakeJira = JiraApi & JiraProjectApi;

/**
 * Jira backed by the recorded fixtures: project CPT with version 1.0 (id 10000) holding
 * CPT-1 and CPT-2, plus an unreleased 2.0 (id 10001) with no work items.
 */
export function fakeJira(
  overrides: Partial<FakeJira> = {},
  /** Work items the viewer may see: `key in (...)` and the version search return only these. */
  visible: ReadonlySet<string> = new Set(['CPT-1', 'CPT-2']),
  /** Answer `key in (...)` with HTTP 400 when a key is unknown, as strict JQL validation does. */
  options: { rejectUnknownKeys?: boolean } = {}
): FakeJira & { calls: string[] } {
  const calls: string[] = [];
  const api: FakeJira = {
    getIssue: async (key) => fixture<RawIssue>(`${key}.issue.json`),
    getChangelogPage: async (key, startAt) =>
      fixture<RawChangelogPage>(
        key === 'CPT-1' ? (startAt === 0 ? 'CPT-1.changelog.page0.json' : 'CPT-1.changelog.page1.json') : `${key}.changelog.json`
      ),
    getCommentPage: async (key) => fixture<RawCommentPage>(`${key}.comments.json`),
    getRemoteLinks: async (key) => fixture<RawRemoteLink[]>(`${key}.remotelinks.json`),
    getVersion: async () => fixture<RawVersion>('version.json'),
    getStatuses: async () => fixture<RawStatus[]>('statuses.json'),
    async searchJql(request: SearchRequest) {
      calls.push(`search ${request.jql}`);
      const byKey = /^key in \(([^)]*)\)/.exec(request.jql);
      if (byKey) {
        const keys = byKey[1]!.split(',').map((k) => k.trim());
        const unknown = keys.find((k) => !visible.has(k));
        if (options.rejectUnknownKeys && unknown) throw new JiraApiError(400, 'JQL search', `An issue with key '${unknown}' does not exist`);
        return { issues: keys.filter((k) => visible.has(k)).map((key) => ({ key })), isLast: true };
      }
      if (!request.jql.includes('fixVersion = 10000')) return { issues: [], isLast: true };
      const page = fixture<RawSearchPage>(request.nextPageToken ? 'search.page1.json' : 'search.page0.json');
      return { ...page, issues: (page.issues ?? []).filter((i) => visible.has(i.key ?? '')) };
    },
    async getProjectVersions(projectKey) {
      calls.push(`versions ${projectKey}`);
      return [
        fixture<RawVersion>('version.json'),
        { id: '10001', name: '2.0', released: false, archived: false, releaseDate: '2027-01-15' }
      ];
    },
    getMyself: async () => ({ accountId: FIXTURE_ACCOUNT, displayName: 'Vladimir Radev', accountType: 'atlassian' }),
    getServerInfo: async () => ({ baseUrl: 'https://changeproof-test.atlassian.net' }),
    getMyPermissions: async () => ({ permissions: { ADMINISTER_PROJECTS: { havePermission: true } } }),
    async countIssuesAsApp(jql) {
      calls.push(`count-as-app ${jql}`);
      return { count: jql.includes('fixVersion = 10000') ? 2 : 0, isLast: true };
    },
    ...overrides
  };
  return Object.assign(api, { calls });
}
