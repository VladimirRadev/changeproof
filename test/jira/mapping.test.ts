import { describe, expect, it } from 'vitest';
import { evaluateChange } from '../../src/core/evaluate';
import { DEFAULT_POLICY } from '../../src/core/policy';
import {
  buildChangeRecord,
  mapComment,
  mapHistory,
  mapIssueLink,
  mapPerson,
  mapStatusCategories,
  mapVersion,
  normalizeSiteUrl
} from '../../src/jira/mapping';
import type { RawHistory, RawIssueLink } from '../../src/jira/raw-types';
import { fixture, fixtureRecord, FIXTURE_ACCOUNT, FIXTURE_SITE } from '../helpers/fixtures';

describe('mapping recorded Jira responses', () => {
  it('builds the ChangeRecord of CPT-1 from issue, changelog pages, comments, remote links and version', () => {
    const record = fixtureRecord('CPT-1');
    expect(record).toMatchObject({
      key: 'CPT-1',
      id: '10000',
      projectKey: 'CPT',
      summary: 'Add rate limit to card authorisation API',
      url: `${FIXTURE_SITE}/browse/CPT-1`,
      siteUrl: FIXTURE_SITE,
      issueType: 'Task',
      status: 'In Progress',
      statusCategory: 'indeterminate',
      reporter: { accountId: FIXTURE_ACCOUNT, displayName: 'Vladimir Radev', accountType: 'atlassian' },
      assignee: { accountId: FIXTURE_ACCOUNT, displayName: 'Vladimir Radev', accountType: 'atlassian' },
      labels: ['tested'],
      description: 'Limit card authorisation calls to 100 per second per merchant.',
      descriptionLinks: [],
      fixVersions: [{ id: '10000', name: '1.0', released: false, releaseDate: '2026-12-15' }],
      issueLinks: [],
      attachments: [],
      remoteLinks: [
        { id: '10000', url: `${FIXTURE_SITE}/wiki/spaces/CPT/pages/1001/Risk+assessment+CPT-1`, title: 'Risk assessment CPT-1' }
      ]
    });
    expect(record.history.map((h) => h.changes.map((c) => c.field))).toEqual([['status'], ['RemoteWorkItemLink'], ['description']]);
    expect(record.history[0]?.changes[0]).toEqual({
      field: 'status',
      fieldId: 'status',
      from: '10002',
      fromText: 'Backlog',
      to: '3',
      toText: 'In Progress',
      toCategory: 'indeterminate'
    });
    expect(record.comments).toEqual([
      expect.objectContaining({ id: '10000', body: 'Approved for release 1.0\nRisk accepted.' })
    ]);
  });

  it('evaluates the recorded CPT-1 as a self-approved change edited after approval', () => {
    const evaluation = evaluateChange(fixtureRecord('CPT-1'), DEFAULT_POLICY, { asOf: '2026-11-29T00:00:00.000Z' });
    const statuses = Object.fromEntries(evaluation.controls.map((c) => [c.id, c.status]));
    expect(statuses).toEqual({ C1: 'PASS', C2: 'FAIL', C3: 'PASS', C4: 'FAIL', C5: 'PASS', C6: 'PASS', C7: 'NA', C8: 'NA' });
    expect(evaluation.verdict).toBe('NOT_READY');
    expect(evaluation.controls[1]?.evidence).toContain('Self-approval: Vladimir Radev');
    expect(evaluation.controls[3]?.findings).toEqual(['description edited by Vladimir Radev on 2026-11-28 11:11 UTC']);
  });

  it('evaluates the recorded CPT-2 as an emergency change awaiting its follow-up approval', () => {
    const open = evaluateChange(fixtureRecord('CPT-2'), DEFAULT_POLICY, { asOf: '2026-11-29T00:00:00.000Z' });
    expect(Object.fromEntries(open.controls.map((c) => [c.id, c.status]))).toEqual({
      C1: 'FAIL',
      C2: 'NA',
      C3: 'NA',
      C4: 'NA',
      C5: 'FAIL',
      C6: 'FAIL',
      C7: 'WARN',
      C8: 'NA'
    });
    const closed = evaluateChange(fixtureRecord('CPT-2'), DEFAULT_POLICY, { asOf: '2026-12-05T00:00:00.000Z' });
    expect(closed.controls[6]?.status).toBe('FAIL');
  });

  it('maps the status list to categories by status id', () => {
    const categories = mapStatusCategories(fixture('statuses.json'));
    expect(categories.get('3')).toBe('indeterminate');
    expect(categories.get('10001')).toBe('done');
    expect(categories.get('10002')).toBe('new');
  });

  it('maps version details', () => {
    expect(mapVersion(fixture('version.json'))).toEqual({ id: '10000', name: '1.0', released: false, releaseDate: '2026-12-15' });
    expect(mapVersion({ id: 7, name: '3.0' })).toEqual({ id: '7', name: '3.0', released: false, releaseDate: null });
  });
});

describe('mapping edge cases', () => {
  it('maps people, keeping the account type and tolerating missing data', () => {
    expect(mapPerson({ accountId: 'a', displayName: 'Automation for Jira', accountType: 'app' })).toEqual({
      accountId: 'a',
      displayName: 'Automation for Jira',
      accountType: 'app'
    });
    expect(mapPerson({ accountId: 'b', accountType: 'something-new' })).toEqual({
      accountId: 'b',
      displayName: 'Unknown user',
      accountType: 'unknown'
    });
    expect(mapPerson({ displayName: 'Former user' })).toBeNull();
    expect(mapPerson(null)).toBeNull();
    expect(mapPerson(undefined)).toBeNull();
  });

  it('maps a changelog entry without author and an unknown status id', () => {
    const raw: RawHistory = {
      id: 5,
      created: '2026-11-05T10:00:00.000+0000',
      items: [{ field: 'status', fieldId: 'status', from: '1', fromString: 'To Do', to: '999', toString: 'Approved' }]
    };
    const [event] = mapHistory([raw], new Map());
    expect(event).toEqual({
      id: '5',
      at: '2026-11-05T10:00:00.000+0000',
      author: null,
      changes: [{ field: 'status', fieldId: 'status', from: '1', fromText: 'To Do', to: '999', toText: 'Approved', toCategory: 'unknown' }]
    });
  });

  it('reads issue links from both directions', () => {
    const linkType = { name: 'Test', inward: 'is tested by', outward: 'tests' };
    const linked = { key: 'QA-1', fields: { summary: 'Regression', status: { name: 'Done', statusCategory: { key: 'done' } }, issuetype: { name: 'Test' } } };
    const inward: RawIssueLink = { id: '1', type: linkType, inwardIssue: linked };
    const outward: RawIssueLink = { id: '2', type: linkType, outwardIssue: linked };
    expect(mapIssueLink(inward)).toEqual({
      id: '1',
      type: 'Test',
      relation: 'is tested by',
      direction: 'inward',
      issue: { key: 'QA-1', summary: 'Regression', issueType: 'Test', status: 'Done', statusCategory: 'done' }
    });
    expect(mapIssueLink(outward)).toMatchObject({ relation: 'tests', direction: 'outward' });
    expect(mapIssueLink({ id: '3', type: linkType })).toBeNull();
  });

  it('maps an edited comment and keeps the edit time', () => {
    const comment = mapComment({
      id: '9',
      author: { accountId: 'b', displayName: 'Bob', accountType: 'atlassian' },
      created: '2026-11-05T10:00:00.000+0000',
      updated: '2026-11-06T10:00:00.000+0000',
      body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: '/approve' }] }] }
    });
    expect(comment).toEqual({
      id: '9',
      author: { accountId: 'b', displayName: 'Bob', accountType: 'atlassian' },
      created: '2026-11-05T10:00:00.000+0000',
      updated: '2026-11-06T10:00:00.000+0000',
      body: '/approve',
      updateAuthor: null
    });
  });

  it('keeps who last edited a comment', () => {
    const comment = mapComment({
      id: '10',
      author: { accountId: 'b', displayName: 'Bob', accountType: 'atlassian' },
      updateAuthor: { accountId: 'c', displayName: 'Carol', accountType: 'atlassian' },
      created: '2026-11-05T10:00:00.000+0000',
      updated: '2026-11-06T10:00:00.000+0000',
      body: 'Approved'
    });
    expect(comment.updateAuthor).toEqual({ accountId: 'c', displayName: 'Carol', accountType: 'atlassian' });
  });

  it('builds a record from a sparse issue with attachments and description links', () => {
    const record = buildChangeRecord({
      siteUrl: 'https://acme.atlassian.net/',
      issue: {
        id: '1',
        key: 'PAY-7',
        fields: {
          summary: 'Sparse',
          attachment: [{ id: 5, filename: 'unit-tests.xml', created: '2026-11-05T10:00:00.000+0000' }],
          description: {
            type: 'doc',
            version: 1,
            content: [{ type: 'paragraph', content: [{ type: 'inlineCard', attrs: { url: 'https://acme.atlassian.net/wiki/x/1' } }] }]
          }
        }
      },
      histories: [],
      comments: [],
      remoteLinks: [
        { id: 1, object: { url: 'https://example.com/pr/1' } },
        { id: 2, relationship: 'mentioned in', object: { url: 'https://acme.atlassian.net/wiki/x/2', title: 'Notes' } }
      ],
      versions: new Map(),
      statusCategories: new Map()
    });
    expect(record).toMatchObject({
      key: 'PAY-7',
      projectKey: 'PAY',
      url: 'https://acme.atlassian.net/browse/PAY-7',
      siteUrl: 'https://acme.atlassian.net',
      issueType: '',
      status: '',
      statusCategory: 'unknown',
      assignee: null,
      labels: [],
      descriptionLinks: ['https://acme.atlassian.net/wiki/x/1'],
      attachments: [{ id: '5', filename: 'unit-tests.xml', created: '2026-11-05T10:00:00.000+0000', author: null }],
      remoteLinks: [
        { id: '1', url: 'https://example.com/pr/1', title: 'https://example.com/pr/1' },
        { id: '2', url: 'https://acme.atlassian.net/wiki/x/2', title: 'Notes', relationship: 'mentioned in' }
      ]
    });
  });

  it('normalizes the site URL', () => {
    expect(normalizeSiteUrl('https://acme.atlassian.net/')).toBe('https://acme.atlassian.net');
    expect(normalizeSiteUrl('https://acme.atlassian.net')).toBe('https://acme.atlassian.net');
    expect(normalizeSiteUrl('')).toBe('');
  });
});
