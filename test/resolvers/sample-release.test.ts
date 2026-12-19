import { describe, expect, it, vi } from 'vitest';
import { JiraApiError, type JiraSampleApi } from '../../src/jira/api';
import { adfToText } from '../../src/jira/adf';
import { createSampleItem, prepareSampleRelease, type SampleDeps } from '../../src/resolvers/sample-release';
import { SAMPLE_ITEMS } from '../../src/sample/plan';
import { createPolicyStore } from '../../src/storage/policy-store';
import { createProjectStore } from '../../src/storage/project-store';
import { fakeJira, type FakeJira } from '../helpers/fake-jira';
import { FIXTURE_ACCOUNT } from '../helpers/fixtures';
import { memoryKv } from '../helpers/memory-kv';

const APP = 'acc-app';
const flow = [
  { name: 'To Do', statusCategory: { key: 'new' } },
  { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
  { name: 'Done', statusCategory: { key: 'done' } }
];

/** One identity of the sample writer; every call is logged as `<identity> <what>` in a shared log, in order. */
function fakeWriter(as: 'user' | 'app', log: string[], overrides: Partial<JiraSampleApi> = {}): JiraSampleApi {
  return {
    getMyself: async () =>
      as === 'app' ? { accountId: APP, displayName: 'changeproof', accountType: 'app' } : { accountId: FIXTURE_ACCOUNT, accountType: 'atlassian' },
    getProject: async () => ({ id: '10000' }),
    getProjectStatuses: async () => [{ id: '10001', name: 'Task', subtask: false, statuses: flow }],
    isAssignable: async () => true,
    getMyPermissions: async (_key, permissions) => ({ permissions: Object.fromEntries(permissions.map((p) => [p, { havePermission: true }])) }),
    async createVersion(version) {
      log.push(`${as} version ${version.name} ${version.releaseDate} project ${version.projectId}`);
      return { id: '10100', name: version.name };
    },
    async createIssue(fields) {
      const assignee = (fields.assignee as { accountId: string }).accountId;
      log.push(`${as} create "${String(fields.summary)}" type ${JSON.stringify(fields.issuetype)} assignee ${assignee} labels ${String(fields.labels)} fixVersions ${JSON.stringify(fields.fixVersions)}`);
      return 'CPS-1';
    },
    getTransitions: async () => [
      { id: '21', to: flow[1] },
      { id: '31', to: flow[2] }
    ],
    transition: async (key, id) => void log.push(`${as} move ${key} ${id}`),
    addComment: async (key, body) => void log.push(`${as} comment ${key} ${adfToText(body).text}`),
    assign: async (key, accountId) => void log.push(`${as} assign ${key} ${accountId}`),
    editIssue: async (key, fields) => void log.push(`${as} edit ${key} ${String(fields.summary)}`),
    ...overrides
  };
}

function setup(options: { jira?: Partial<FakeJira>; user?: Partial<JiraSampleApi>; app?: Partial<JiraSampleApi> } = {}) {
  const log: string[] = [];
  const kv = memoryKv();
  const sleep = vi.fn(async () => {});
  const deps: SampleDeps = {
    jira: fakeJira({
      getProjectVersions: async () => [
        { id: '10000', name: '1.0' },
        { id: '10100', name: 'Sample 2.4' }
      ],
      ...options.jira
    }),
    policies: createPolicyStore(kv),
    projects: createProjectStore(kv),
    now: () => '2026-11-29T08:00:00.000Z',
    log: vi.fn(),
    user: fakeWriter('user', log, options.user),
    app: fakeWriter('app', log, options.app),
    sleep
  };
  return { deps, log, sleep };
}

const ctx = { projectKey: 'CPS', accountId: FIXTURE_ACCOUNT };
const notAdmin = { getMyPermissions: async () => ({ permissions: { ADMINISTER_PROJECTS: { havePermission: false } } }) };

describe('prepareSampleRelease', () => {
  it('creates the next free sample version, due in 14 days, and enables ChangeProof for the project', async () => {
    const { deps, log } = setup();
    expect(await prepareSampleRelease(deps, ctx)).toEqual({
      ok: true,
      versionId: '10100',
      versionName: 'Sample 2.4 (2)',
      issueTypeId: '10001',
      total: SAMPLE_ITEMS.length
    });
    expect(log).toEqual(['user version Sample 2.4 (2) 2026-12-13 project 10000']);
    expect(await deps.projects.isEnabled('CPS')).toBe(true);
  });

  it('writes nothing for someone who is not a project administrator', async () => {
    const { deps, log } = setup({ jira: notAdmin });
    expect(await prepareSampleRelease(deps, ctx)).toEqual({ ok: false, error: 'Only project administrators can change the ChangeProof policy.' });
    expect(log).toEqual([]);
    expect(await deps.projects.isEnabled('CPS')).toBe(false);
  });

  it('stops before writing when the app account cannot be assigned or no work item type fits', async () => {
    const unassignable = setup({ user: { isAssignable: async () => false } });
    const first = await prepareSampleRelease(unassignable.deps, ctx);
    expect(first.ok === false && first.error).toMatch(/^Jira does not let the ChangeProof app account \(changeproof\) be assigned in CPS/);
    expect(unassignable.log).toEqual([]);

    const noFlow = setup({ user: { getProjectStatuses: async () => [{ id: '1', name: 'Task', statuses: [flow[0]!, flow[2]!] }] } });
    const second = await prepareSampleRelease(noFlow.deps, ctx);
    expect(second.ok === false && second.error).toBe(
      'No work item type of CPS has a status named "In Progress" and a done status, and the sample moves work through both. Add the name of your in-progress status to Implementation statuses below, or use a project with Jira\'s default workflow.'
    );
    expect(noFlow.log).toEqual([]);
  });
  it('stops before writing when the app account lacks a permission the sample needs', async () => {
    const asked: string[] = [];
    const { deps, log } = setup({
      app: {
        getMyPermissions: async (key, permissions) => {
          asked.push(`${key} ${permissions.join(',')}`);
          return { permissions: { BROWSE_PROJECTS: { havePermission: true }, TRANSITION_ISSUES: { havePermission: false } } };
        }
      }
    });
    const result = await prepareSampleRelease(deps, ctx);
    expect(asked).toEqual(['CPS BROWSE_PROJECTS,TRANSITION_ISSUES,EDIT_ISSUES']);
    expect(result.ok === false && result.error).toBe(
      'The ChangeProof app account (changeproof) lacks the Transition work items and Edit work items permissions in CPS, so it cannot ' +
        'play the engineer in the sample. Grant them to the app in this project and try again.'
    );
    expect(log).toEqual([]);
  });
});

describe('createSampleItem', () => {
  const request = (index: number) => ({ versionId: '10100', issueTypeId: '10001', index });

  it('lets you start the work and approve it on the self-approval item', async () => {
    const { deps, log, sleep } = setup();
    const index = SAMPLE_ITEMS.findIndex((i) => i.summary.startsWith('Tokenize'));
    expect(await createSampleItem(deps, ctx, request(index))).toEqual({ ok: true, key: 'CPS-1' });
    expect(log).toEqual([
      `user create "Tokenize stored PANs with network tokens (VTS / MDES)" type {"id":"10001"} assignee ${APP} labels tested fixVersions [{"id":"10100"}]`,
      'user move CPS-1 21',
      'user comment CPS-1 Approved. Token vault design reviewed.'
    ]);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('has the app account start the work and edit it after your approval on the edit-after-approval item', async () => {
    const { deps, log } = setup();
    const index = SAMPLE_ITEMS.findIndex((i) => i.summary.startsWith('Move SEPA'));
    expect(await createSampleItem(deps, ctx, request(index))).toEqual({ ok: true, key: 'CPS-1' });
    expect(log.slice(1)).toEqual([
      'app move CPS-1 21',
      'user comment CPS-1 Approved. Cut-off change agreed with treasury.',
      'app edit CPS-1 Move SEPA batch settlement cut-off to 17:00 CET'
    ]);
  });

  it('refuses unknown items, versions that are not sample versions, and non-administrators', async () => {
    const { deps, log } = setup();
    expect(await createSampleItem(deps, ctx, request(SAMPLE_ITEMS.length))).toEqual({ ok: false, error: 'Unknown sample work item.' });
    expect(await createSampleItem(deps, ctx, { ...request(0), versionId: '10000' })).toEqual({
      ok: false,
      error: 'Sample work items go only into a sample version (Sample 2.4).'
    });
    const viewer = setup({ jira: notAdmin });
    expect((await createSampleItem(viewer.deps, ctx, request(0))).ok).toBe(false);
    expect([...log, ...viewer.log]).toEqual([]);
  });

  it('names the work item and the step that failed, with the reason Jira gave', async () => {
    const failing = setup({
      app: {
        transition: async () => {
          throw new JiraApiError(400, 'move CPS-1', '{"errorMessages":["You must specify a resolution."],"errors":{}}');
        }
      }
    });
    expect(await createSampleItem(failing.deps, ctx, request(0))).toEqual({
      ok: false,
      key: 'CPS-1',
      error: 'CPS-1 was created, but the move to "In Progress" failed: Jira answered HTTP 400: You must specify a resolution.'
    });

    const stuck = setup({ app: { getTransitions: async () => [] } });
    expect(await createSampleItem(stuck.deps, ctx, request(0))).toEqual({
      ok: false,
      key: 'CPS-1',
      error: 'CPS-1 was created, but the move to "In Progress" failed: the workflow offers no such move from the current status.'
    });
  });
});
