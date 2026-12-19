import { describe, expect, it } from 'vitest';
import { JiraApiError, type JiraApi, type SearchRequest } from '../../src/jira/api';
import {
  buildReleaseJql,
  fetchChangeRecord,
  fetchReleaseRecords,
  ISSUE_FIELDS,
  mapLimit,
  MAX_RELEASE_ISSUES,
  countReleaseIssuesAsApp,
  PageLimitError,
  releaseKeysAsViewer,
  ReleaseTooLargeError
} from '../../src/jira/fetch';
import type { RawChangelogPage, RawCommentPage, RawIssue, RawRemoteLink, RawSearchPage, RawStatus, RawVersion } from '../../src/jira/raw-types';
import { fixture, fixtureRecord, FIXTURE_SITE } from '../helpers/fixtures';

/** In-memory Jira backed by the recorded fixtures; records every call. */
function recordedJira(overrides: Partial<JiraApi> = {}) {
  const calls: string[] = [];
  const api: JiraApi = {
    async getIssue(key, fields) {
      calls.push(`issue ${key} ${fields.join(',')}`);
      return fixture<RawIssue>(`${key}.issue.json`);
    },
    async getChangelogPage(key, startAt, maxResults) {
      calls.push(`changelog ${key} ${startAt} ${maxResults}`);
      if (key === 'CPT-1') {
        // Serve the two recorded pages (page size 2) whatever page size was asked for.
        return fixture<RawChangelogPage>(startAt === 0 ? 'CPT-1.changelog.page0.json' : 'CPT-1.changelog.page1.json');
      }
      return fixture<RawChangelogPage>(`${key}.changelog.json`);
    },
    async getCommentPage(key, startAt, maxResults) {
      calls.push(`comments ${key} ${startAt} ${maxResults}`);
      return fixture<RawCommentPage>(`${key}.comments.json`);
    },
    async getRemoteLinks(key) {
      calls.push(`remotelinks ${key}`);
      return fixture<RawRemoteLink[]>(`${key}.remotelinks.json`);
    },
    async getVersion(id) {
      calls.push(`version ${id}`);
      return fixture<RawVersion>('version.json');
    },
    async getStatuses() {
      calls.push('statuses');
      return fixture<RawStatus[]>('statuses.json');
    },
    async searchJql(request: SearchRequest) {
      calls.push(`search ${request.jql} ${request.nextPageToken ?? '-'} ${request.maxResults}`);
      return fixture<RawSearchPage>(request.nextPageToken ? 'search.page1.json' : 'search.page0.json');
    },
    ...overrides
  };
  return { api, calls };
}

describe('fetchChangeRecord', () => {
  it('reads every changelog page and produces the same record as the recorded responses', async () => {
    const { api, calls } = recordedJira();
    const record = await fetchChangeRecord(api, 'CPT-1', { siteUrl: `${FIXTURE_SITE}/` });
    expect(record).toEqual(fixtureRecord('CPT-1'));
    expect(calls.filter((c) => c.startsWith('changelog'))).toEqual(['changelog CPT-1 0 100', 'changelog CPT-1 2 100']);
    expect(calls).toContain(`issue CPT-1 ${ISSUE_FIELDS.join(',')}`);
    expect(calls).toContain('version 10000');
    expect(calls).toContain('statuses');
  });

  it('adds the Teamwork Graph code activity of the work item id when the client can read it', async () => {
    const code = { ok: true as const, pullRequests: [], deployments: [] };
    const asked: [string, number][] = [];
    const { api } = recordedJira({ getCodeActivity: async (id, attempts) => (asked.push([id, attempts]), code) });
    const record = await fetchChangeRecord(api, 'CPT-1', { siteUrl: FIXTURE_SITE });
    expect(record).toEqual({ ...fixtureRecord('CPT-1'), codeActivity: code });
    // One work item (the panel) may retry a busy graph; a release read of up to 100 items asks once per item.
    expect(asked).toEqual([[fixtureRecord('CPT-1').id, 3]]);
    asked.length = 0;
    await fetchReleaseRecords(api, { projectKey: 'CPT', version: { id: '10000' } }, { siteUrl: FIXTURE_SITE });
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every(([, attempts]) => attempts === 1)).toBe(true);
  });

  it('pages through comments until the total is reached', async () => {
    const page = (startAt: number, ids: string[]): RawCommentPage => ({
      startAt,
      maxResults: 2,
      total: 3,
      comments: ids.map((id) => ({ id, created: '2026-11-05T10:00:00.000+0000', body: `comment ${id}` }))
    });
    const starts: number[] = [];
    const { api } = recordedJira({
      async getCommentPage(_key, startAt) {
        starts.push(startAt);
        return startAt === 0 ? page(0, ['1', '2']) : page(2, ['3']);
      }
    });
    const record = await fetchChangeRecord(api, 'CPT-2', { siteUrl: FIXTURE_SITE });
    expect(starts).toEqual([0, 2]);
    expect(record.comments.map((c) => c.body)).toEqual(['comment 1', 'comment 2', 'comment 3']);
  });

  it('stops paging when a page comes back empty even if the totals disagree', async () => {
    let calls = 0;
    const { api } = recordedJira({
      async getChangelogPage() {
        calls += 1;
        return { startAt: 0, maxResults: 100, total: 500, isLast: false, values: [] };
      }
    });
    const record = await fetchChangeRecord(api, 'CPT-2', { siteUrl: FIXTURE_SITE });
    expect(calls).toBe(1);
    expect(record.history).toEqual([]);
  });

  it('throws a clear error instead of silently stopping at the page limit (finding 15)', async () => {
    const endless = recordedJira({
      async getChangelogPage(_key, startAt) {
        return { startAt, maxResults: 100, isLast: false, values: [{ id: String(startAt), created: '2026-11-05T10:00:00.000Z', items: [] }] };
      }
    });
    await expect(fetchChangeRecord(endless.api, 'CPT-2', { siteUrl: FIXTURE_SITE })).rejects.toThrow(PageLimitError);
    await expect(fetchChangeRecord(endless.api, 'CPT-2', { siteUrl: FIXTURE_SITE })).rejects.toThrow(
      'The changelog of CPT-2 has more than 200 pages; ChangeProof stopped instead of reading part of it.'
    );
    const comments = recordedJira({
      async getCommentPage(_key, startAt) {
        return { startAt, total: 1_000_000, comments: [{ id: String(startAt), created: '2026-11-05T10:00:00.000Z', body: 'x' }] };
      }
    });
    await expect(fetchChangeRecord(comments.api, 'CPT-2', { siteUrl: FIXTURE_SITE })).rejects.toThrow('The comments of CPT-2 have more than 200 pages');
  });

  it('passes a Jira error through with its status', async () => {
    const { api } = recordedJira({
      async getIssue() {
        throw new JiraApiError(404, 'issue NOPE-1', 'Issue does not exist or you do not have permission to see it.');
      }
    });
    await expect(fetchChangeRecord(api, 'NOPE-1', { siteUrl: FIXTURE_SITE })).rejects.toMatchObject({ status: 404 });
  });
});

describe('fetchReleaseRecords', () => {
  it('pages the JQL search and builds one record per issue, fetching statuses and versions once', async () => {
    const { api, calls } = recordedJira();
    const records = await fetchReleaseRecords(api, { projectKey: 'CPT', version: { id: '10000' } }, { siteUrl: FIXTURE_SITE });
    expect(records.map((r) => r.key)).toEqual(['CPT-1', 'CPT-2']);
    expect(records[0]).toEqual(fixtureRecord('CPT-1'));
    expect(records[1]).toEqual(fixtureRecord('CPT-2'));
    const searches = calls.filter((c) => c.startsWith('search'));
    expect(searches).toHaveLength(2);
    expect(searches[0]).toBe('search project = "CPT" AND fixVersion = 10000 ORDER BY key ASC - 50');
    expect(calls.filter((c) => c === 'statuses')).toHaveLength(1);
    expect(calls.filter((c) => c === 'version 10000')).toHaveLength(1);
    expect(calls.some((c) => c.startsWith('issue '))).toBe(false);
  });

  it('throws a clear error when the search never ends', async () => {
    let page = 0;
    const { api } = recordedJira({
      async searchJql() {
        page += 1;
        return { issues: [], nextPageToken: `t${page}`, isLast: false };
      }
    });
    await expect(fetchReleaseRecords(api, { projectKey: 'CPT', version: { id: '10000' } }, { siteUrl: FIXTURE_SITE })).rejects.toThrow(
      'The search for the work items of this version has more than 200 pages'
    );
  });

  it('stops with a clear error instead of reading a release larger than the limit', async () => {
    let pages = 0;
    const { api, calls } = recordedJira({
      async searchJql() {
        pages += 1;
        const issues = Array.from({ length: 50 }, (_, i) => ({ key: `BIG-${pages * 50 + i}` }));
        return { issues, nextPageToken: `page-${pages}`, isLast: false };
      }
    });
    const read = fetchReleaseRecords(api, { projectKey: 'BIG', version: { id: '1' } }, { siteUrl: FIXTURE_SITE });
    await expect(read).rejects.toThrow(ReleaseTooLargeError);
    await expect(read).rejects.toThrow(`more than ${MAX_RELEASE_ISSUES} work items`);
    expect(pages).toBe(Math.ceil((MAX_RELEASE_ISSUES + 1) / 50));
    expect(calls.some((c) => c.startsWith('changelog'))).toBe(false);
  });
});

describe('buildReleaseJql', () => {
  it('uses the version id when it is numeric', () => {
    expect(buildReleaseJql('PAY', { id: '10020', name: '2.4' })).toBe('project = "PAY" AND fixVersion = 10020 ORDER BY key ASC');
  });

  it('quotes and escapes a version name', () => {
    expect(buildReleaseJql('PAY', { name: 'Release "2.4" \\ final' })).toBe(
      'project = "PAY" AND fixVersion = "Release \\"2.4\\" \\\\ final" ORDER BY key ASC'
    );
  });

  it('rejects an invalid project key or a missing version', () => {
    expect(() => buildReleaseJql('PAY" OR project = "X', { id: '1' })).toThrow(/project key/i);
    expect(() => buildReleaseJql('PAY', {})).toThrow(/version/i);
  });
});

describe('mapLimit', () => {
  it('keeps the order of results and never runs more than the limit at once', async () => {
    let running = 0;
    let peak = 0;
    const results = await mapLimit([5, 1, 4, 2, 3], 2, async (n) => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, n));
      running -= 1;
      return n * 10;
    });
    expect(results).toEqual([50, 10, 40, 20, 30]);
    expect(peak).toBe(2);
  });

  it('rejects when one task fails', async () => {
    await expect(mapLimit([1, 2], 2, async (n) => {
      if (n === 2) throw new Error('boom');
      return n;
    })).rejects.toThrow('boom');
  });
});

describe('countReleaseIssuesAsApp (finding 16)', () => {
  it('counts the work items of a version as the app, page by page, without reading their content', async () => {
    const asked: (string | undefined)[] = [];
    const count = await countReleaseIssuesAsApp(
      {
        async countIssuesAsApp(jql, nextPageToken) {
          asked.push(nextPageToken);
          expect(jql).toBe('project = "PAY" AND fixVersion = 10020');
          return nextPageToken ? { count: 3, isLast: true } : { count: 1000, nextPageToken: 'p2' };
        }
      },
      { projectKey: 'PAY', version: { id: '10020' } }
    );
    expect(count).toBe(1003);
    expect(asked).toEqual([undefined, 'p2']);
  });

  it('throws at the page limit instead of returning part of the count', async () => {
    const api = { countIssuesAsApp: async () => ({ count: 1000, nextPageToken: 'again' }) };
    await expect(countReleaseIssuesAsApp(api, { projectKey: 'PAY', version: { id: '1' } })).rejects.toThrow(PageLimitError);
  });
});

describe('releaseKeysAsViewer (finding 10, defect A)', () => {
  it('pages through the version as the viewer and returns only keys', async () => {
    const queries: SearchRequest[] = [];
    const { api } = recordedJira({
      async searchJql(request) {
        queries.push(request);
        return request.nextPageToken
          ? { issues: [{ key: 'PAY-3' }, {}], isLast: true }
          : { issues: [{ key: 'PAY-1' }, { key: 'PAY-2' }], nextPageToken: 'p2' };
      }
    });
    expect(await releaseKeysAsViewer(api, { projectKey: 'PAY', version: { id: '10020' } })).toEqual(new Set(['PAY-1', 'PAY-2', 'PAY-3']));
    expect(queries.map((q) => q.jql)).toEqual([
      'project = "PAY" AND fixVersion = 10020 ORDER BY key ASC',
      'project = "PAY" AND fixVersion = 10020 ORDER BY key ASC'
    ]);
    expect(queries.every((q) => q.jql.indexOf('key in') === -1 && q.maxResults === 100)).toBe(true);
  });

  it('throws at the page limit instead of returning part of the keys', async () => {
    const { api } = recordedJira({ searchJql: async () => ({ issues: [], nextPageToken: 'again' }) });
    await expect(releaseKeysAsViewer(api, { projectKey: 'PAY', version: { id: '1' } })).rejects.toThrow(PageLimitError);
  });
});
