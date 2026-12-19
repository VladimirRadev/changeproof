import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkCodeReviewed } from '../../../src/core/controls/c8-code-reviewed';
import type { CodeActivity, PullRequest } from '../../../src/core/types';
import { readCodeActivity } from '../../../src/twg/teamwork-graph';
import { record } from '../../helpers/records';
import { run } from '../../helpers/run-control';

const body = JSON.parse(readFileSync(new URL('../../fixtures/twg/CPS-8.response.json', import.meta.url), 'utf8')) as unknown;
const cps8 = () => readCodeActivity(async () => ({ ok: true, status: 200, json: async () => body }), 'cloud', '66502');

const dev = { id: 'ari:dev', name: 'Dana Dev' };
const rev = { id: 'ari:rev', name: 'Remy Reviewer' };
const pr = (overrides: Partial<PullRequest> = {}): PullRequest => ({
  number: '#7',
  title: 'Add retries',
  status: 'MERGED',
  url: 'https://github.com/acme/pay/pull/7',
  author: dev,
  reviewers: [],
  ...overrides
});
const withCode = (codeActivity: CodeActivity) => run(checkCodeReviewed, record({ codeActivity }));

describe('C8 code reviewed by someone else', () => {
  it('PASS: a linked pull request was approved by someone other than its author', () => {
    const result = withCode({
      ok: true,
      pullRequests: [pr({ reviewers: [{ ...dev, approvalStatus: 'APPROVED' }, { ...rev, approvalStatus: 'APPROVED' }] })],
      deployments: []
    });
    expect(result).toMatchObject({ id: 'C8', title: 'Code reviewed by someone else', status: 'PASS' });
    expect(result.evidence).toBe('Pull request #7 was approved by Remy Reviewer, who is not its author Dana Dev.');
    expect(result.links).toEqual([{ label: 'Pull request #7', url: 'https://github.com/acme/pay/pull/7' }]);
  });

  it('FAIL on CPS-8: the only reviewer is the author and did not approve', async () => {
    const result = run(checkCodeReviewed, record({ codeActivity: await cps8() }));
    expect(result.status).toBe('FAIL');
    expect(result.evidence).toBe('No linked pull request was approved by someone other than its author (1 pull request checked).');
    expect(result.findings).toEqual([
      'Pull request #1 "CPS-8 Retry merchant webhooks with exponential backoff" (OPEN) by Vladimir Radev; reviewers: Vladimir Radev UNAPPROVED.',
      'Deployment to staging (STAGING): SUCCESSFUL, 2026-12-19 01:10 UTC.',
      'Deployment to production (PRODUCTION): SUCCESSFUL, 2026-12-19 01:11 UTC.'
    ]);
    // The Rovo actions get the version without the PR title and environment names, which third parties typed.
    expect(result.redacted?.findings[0]).toBe('Pull request #1 (OPEN) by Vladimir Radev; reviewers: Vladimir Radev UNAPPROVED.');
    expect(result.redacted?.findings[1]).toBe('Deployment (STAGING): SUCCESSFUL, 2026-12-19 01:10 UTC.');
    expect(result.userText).toEqual(['CPS-8 Retry merchant webhooks with exponential backoff', 'staging', 'production']);
  });

  it('FAIL: the author approving their own pull request does not count', () => {
    const result = withCode({ ok: true, pullRequests: [pr({ reviewers: [{ ...dev, approvalStatus: 'APPROVED' }] })], deployments: [] });
    expect(result.status).toBe('FAIL');
  });

  it('N/A: no pull request is linked', () => {
    const result = withCode({ ok: true, pullRequests: [], deployments: [] });
    expect(result.status).toBe('NA');
    expect(result.evidence).toBe(
      'Teamwork Graph shows no pull request linked to this work item (or the graph scopes are not granted).'
    );
  });

  it('N/A: Teamwork Graph gave no data, with the reason', () => {
    const result = withCode({ ok: false, reason: 'Teamwork Graph answered HTTP 403.' });
    expect(result).toMatchObject({ status: 'NA', evidence: 'No Teamwork Graph data: Teamwork Graph answered HTTP 403.' });
  });

  it('N/A: the graph was not read, because it needs a signed-in user', () => {
    const result = run(checkCodeReviewed, record());
    expect(result).toMatchObject({ status: 'NA', evidence: 'Teamwork Graph needs a signed-in user; it was not read here.' });
  });
});
