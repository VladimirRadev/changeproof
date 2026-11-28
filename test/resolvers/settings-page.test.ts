import { describe, expect, it, vi } from 'vitest';
import { resolvePolicy } from '../../src/core/policy';
import { getSettings, resetSettings, saveSettings, setProjectEnabled, type SettingsDeps } from '../../src/resolvers/settings-page';
import { createPolicyStore } from '../../src/storage/policy-store';
import { createProjectStore } from '../../src/storage/project-store';
import { FIXTURE_ACCOUNT } from '../helpers/fixtures';
import { fakeJira, type FakeJira } from '../helpers/fake-jira';
import { memoryKv } from '../helpers/memory-kv';

function setup(jiraOverrides: Partial<FakeJira> = {}) {
  const kv = memoryKv();
  const deps: SettingsDeps = {
    jira: fakeJira(jiraOverrides),
    policies: createPolicyStore(kv),
    projects: createProjectStore(kv),
    now: () => '2026-11-29T08:00:00.000Z',
    log: vi.fn()
  };
  return { deps, kv };
}

const ctx = { projectKey: 'CPT', accountId: FIXTURE_ACCOUNT };
const readOnly = { getMyPermissions: async () => ({ permissions: { ADMINISTER_PROJECTS: { havePermission: false } } }) };

describe('settings page resolver', () => {
  it('shows the default policy and whether the viewer may edit it', async () => {
    const { deps } = setup();
    expect(await getSettings(deps, ctx)).toEqual({
      ok: true,
      view: { projectKey: 'CPT', policy: resolvePolicy(), defaults: resolvePolicy(), source: 'default', canEdit: true, enabled: false }
    });
    const viewer = setup(readOnly);
    const response = await getSettings(viewer.deps, ctx);
    expect(response.ok && response.view.canEdit).toBe(false);
  });

  it('lets administrators switch ChangeProof on and off for the project (finding 19)', async () => {
    const { deps } = setup();
    const on = await setProjectEnabled(deps, ctx, true);
    if (!on.ok) throw new Error(on.error);
    expect(on.view).toMatchObject({
      enabled: true,
      enabledChange: { at: '2026-11-29T08:00:00.000Z', by: { accountId: FIXTURE_ACCOUNT, displayName: 'Vladimir Radev' } }
    });
    const off = await setProjectEnabled(deps, ctx, false);
    expect(off.ok && off.view.enabled).toBe(false);

    const viewer = setup(readOnly);
    expect(await setProjectEnabled(viewer.deps, ctx, true)).toEqual({
      ok: false,
      error: 'Only project administrators can change the ChangeProof policy.'
    });
    expect(await deps.projects.isEnabled('CPT')).toBe(false);
  });

  it('saves a valid policy with the editor and the time, and returns it', async () => {
    const { deps } = setup();
    const response = await saveSettings(deps, ctx, { testedLabel: 'qa-passed', approvalStatuses: 'Approved, CAB approved' });
    if (!response.ok) throw new Error(response.error);
    expect(response.view.source).toBe('project');
    expect(response.view.policy.approvalStatuses).toEqual(['Approved', 'CAB approved']);
    expect(response.view.updatedBy).toEqual({ accountId: FIXTURE_ACCOUNT, displayName: 'Vladimir Radev' });
    expect(response.view.updatedAt).toBe('2026-11-29T08:00:00.000Z');
  });

  it('returns the field errors of an invalid policy without saving', async () => {
    const { deps, kv } = setup();
    const response = await saveSettings(deps, ctx, { emergencyFollowUpDays: 'soon' });
    expect(response).toEqual({
      ok: false,
      error: 'Fix the highlighted fields.',
      errors: { emergencyFollowUpDays: 'Enter a whole number from 0 to 90.' }
    });
    expect(kv.writes).toEqual([]);
  });

  it('lets only project administrators save or reset', async () => {
    const { deps, kv } = setup(readOnly);
    const denied = 'Only project administrators can change the ChangeProof policy.';
    expect(await saveSettings(deps, ctx, { testedLabel: 'x' })).toEqual({ ok: false, error: denied });
    expect(await resetSettings(deps, ctx)).toEqual({ ok: false, error: denied });
    expect(kv.writes).toEqual([]);
  });

  it('refuses to save when the caller is not the user Jira reports', async () => {
    const { deps } = setup({ getMyself: async () => ({ accountId: 'someone-else' }) });
    expect(await saveSettings(deps, ctx, {})).toEqual({ ok: false, error: 'ChangeProof could not confirm who you are.' });
    expect(await saveSettings(setup().deps, { ...ctx, accountId: undefined }, {})).toEqual({
      ok: false,
      error: 'ChangeProof could not confirm who you are.'
    });
  });

  it('resets the project to the default policy', async () => {
    const { deps } = setup();
    await saveSettings(deps, ctx, { testedLabel: 'qa' });
    const response = await resetSettings(deps, ctx);
    expect(response.ok && response.view.source).toBe('default');
  });

  it('needs a project in context and explains failures', async () => {
    const { deps } = setup();
    expect(await getSettings(deps, { ...ctx, projectKey: undefined })).toEqual({ ok: false, error: 'Open this page from a Jira project.' });
    const broken = setup({
      getMyPermissions: async () => {
        throw new Error('network');
      }
    });
    expect(await getSettings(broken.deps, ctx)).toMatchObject({ ok: false, error: expect.stringContaining('could not complete') });
  });
});
