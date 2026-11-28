import { describe, expect, it, vi } from 'vitest';
import { resolvePolicy } from '../../src/core/policy';
import { JiraApiError, type JiraApi, type JiraProjectApi } from '../../src/jira/api';
import type { RawChangelogPage, RawCommentPage, RawIssue, RawRemoteLink, RawStatus, RawVersion } from '../../src/jira/raw-types';
import { loadChangeEvidence } from '../../src/resolvers/issue-panel';
import { fixture, FIXTURE_SITE } from '../helpers/fixtures';

const jira: JiraApi & JiraProjectApi = {
  getIssue: async (key) => fixture<RawIssue>(`${key}.issue.json`),
  getChangelogPage: async (key, startAt) =>
    fixture<RawChangelogPage>(
      key === 'CPT-1' ? (startAt === 0 ? 'CPT-1.changelog.page0.json' : 'CPT-1.changelog.page1.json') : `${key}.changelog.json`
    ),
  getCommentPage: async (key) => fixture<RawCommentPage>(`${key}.comments.json`),
  getRemoteLinks: async (key) => fixture<RawRemoteLink[]>(`${key}.remotelinks.json`),
  getVersion: async () => fixture<RawVersion>('version.json'),
  getStatuses: async () => fixture<RawStatus[]>('statuses.json'),
  searchJql: async () => ({ issues: [] }),
  getProjectVersions: async () => [],
  getMyself: async () => ({ accountId: 'me' }),
  getServerInfo: async () => ({ baseUrl: FIXTURE_SITE }),
  getMyPermissions: async () => ({}),
  countIssuesAsApp: async () => ({ count: 0, isLast: true })
};

const deps = (overrides: Partial<Parameters<typeof loadChangeEvidence>[0]> = {}) => ({
  jira,
  isEnabled: async () => true,
  getPolicy: async () => ({ policy: resolvePolicy(), source: 'default' as const }),
  now: () => '2026-11-29T00:00:00.000Z',
  log: vi.fn(),
  ...overrides
});

const request = { issueKey: 'CPT-1', projectKey: 'CPT' };

describe('loadChangeEvidence', () => {
  it('evaluates the issue with the project policy at the current instant', async () => {
    const getPolicy = vi.fn(async () => ({ policy: resolvePolicy(), source: 'default' as const }));
    const response = await loadChangeEvidence(deps({ getPolicy }), request);
    expect(getPolicy).toHaveBeenCalledWith('CPT');
    expect(response.ok).toBe(true);
    if (!response.ok || !response.enabled) return;
    expect(response.policySource).toBe('default');
    expect(response.evaluation).toMatchObject({ issueKey: 'CPT-1', verdict: 'NOT_READY', asOf: '2026-11-29T00:00:00.000Z' });
    expect(response.evaluation.url).toBe(`${FIXTURE_SITE}/browse/CPT-1`);
  });

  it('takes the site URL from Jira, never from the page, so a forged URL cannot make foreign pages count (finding 5)', async () => {
    const forged = { ...request, siteUrl: 'https://evil.example' };
    const response = await loadChangeEvidence(deps(), forged);
    if (!response.ok || !response.enabled) throw new Error('not evaluated');
    expect(response.evaluation.url).toBe(`${FIXTURE_SITE}/browse/CPT-1`);
  });

  it('does not evaluate at all in a project where ChangeProof is not enabled (finding 19)', async () => {
    const getIssue = vi.fn(jira.getIssue);
    const response = await loadChangeEvidence(deps({ jira: { ...jira, getIssue }, isEnabled: async () => false }), request);
    expect(response).toEqual({ ok: true, enabled: false });
    expect(getIssue).not.toHaveBeenCalled();
  });

  it('honours a stricter project policy', async () => {
    const getPolicy = async () => ({ policy: resolvePolicy({ testedLabel: 'qa-passed' }), source: 'project' as const });
    const response = await loadChangeEvidence(deps({ getPolicy }), request);
    expect(response.ok && response.enabled && response.evaluation.controls.find((c) => c.id === 'C6')?.status).toBe('FAIL');
    expect(response.ok && response.enabled && response.policySource).toBe('project');
  });

  it('explains missing context', async () => {
    expect(await loadChangeEvidence(deps(), { ...request, issueKey: undefined })).toEqual({
      ok: false,
      error: 'Open this panel on a Jira work item.'
    });
  });

  it.each([
    [401, 'You do not have permission to read the history of this work item.'],
    [403, 'You do not have permission to read the history of this work item.'],
    [404, 'This work item was not found, or you cannot see it.'],
    [500, 'Jira answered HTTP 500 while ChangeProof read this work item. Try Refresh in a moment.']
  ])('turns HTTP %i from Jira into a readable message', async (status, error) => {
    const log = vi.fn();
    const failing: JiraApi & JiraProjectApi = { ...jira, getIssue: async () => { throw new JiraApiError(status, 'issue CPT-1', 'detail'); } };
    expect(await loadChangeEvidence(deps({ jira: failing, log }), request)).toEqual({ ok: false, error });
    expect(log).toHaveBeenCalledOnce();
  });

  it('says plainly when Jira rate-limits or a history is too long to read in full (finding 15)', async () => {
    const limited: JiraApi & JiraProjectApi = { ...jira, getIssue: async () => { throw new JiraApiError(429, 'issue CPT-1', ''); } };
    expect(await loadChangeEvidence(deps({ jira: limited }), request)).toEqual({
      ok: false,
      error: 'Jira is rate-limiting requests right now. Try Refresh in a minute.'
    });
    const endless: JiraApi & JiraProjectApi = {
      ...jira,
      getChangelogPage: async (_key, startAt) => ({ isLast: false, values: [{ id: String(startAt), created: '2026-11-05T10:00:00.000Z' }] })
    };
    expect(await loadChangeEvidence(deps({ jira: endless }), request)).toEqual({
      ok: false,
      error: 'The changelog of CPT-1 has more than 200 pages; ChangeProof stopped instead of reading part of it.'
    });
  });

  it('reports an unexpected failure without leaking internals', async () => {
    const failing: JiraApi & JiraProjectApi = { ...jira, getStatuses: async () => { throw new TypeError('x is undefined'); } };
    expect(await loadChangeEvidence(deps({ jira: failing }), request)).toEqual({
      ok: false,
      error: 'ChangeProof could not evaluate this work item. Try Refresh; if it keeps failing, check the app logs.'
    });
  });
});
