import { describe, expect, it, vi } from 'vitest';
import { resolvePolicy } from '../../src/core/policy';
import { JiraApiError } from '../../src/jira/api';
import { checkDrift, enableProject, exportPackFiles, getRelease, listVersions, sealRelease, type ReleasePageDeps } from '../../src/resolvers/release-page';
import { createProjectStore } from '../../src/storage/project-store';
import { createReleaseService } from '../../src/service/release-service';
import { createSealStore } from '../../src/storage/seal-store';
import { FIXTURE_ACCOUNT } from '../helpers/fixtures';
import { fakeJira, type FakeJira } from '../helpers/fake-jira';
import { memoryKv } from '../helpers/memory-kv';

function setup(jiraOverrides: Partial<FakeJira> = {}, policy = resolvePolicy()) {
  const jira = fakeJira(jiraOverrides);
  const service = createReleaseService({
    jira,
    policies: async () => ({ policy, source: 'default' }),
    seals: createSealStore(memoryKv()),
    now: () => '2026-11-29T00:00:00.000Z',
    clock: () => 0
  });
  const deps: ReleasePageDeps = { service, jira, projects: createProjectStore(memoryKv()), now: () => '2026-11-29T00:00:00.000Z', log: vi.fn() };
  return { deps, jira };
}

const ctx = { projectKey: 'CPT', accountId: FIXTURE_ACCOUNT };

describe('release page resolver', () => {
  it('lists versions of the project in context', async () => {
    const { deps } = setup();
    const response = await listVersions(deps, ctx);
    expect(response.ok && response.versions.map((v) => v.id)).toEqual(['10000', '10001']);
  });

  it('tells the page in which time zone release days end (finding 13)', async () => {
    const utc = await getRelease(setup().deps, ctx, '10000');
    expect(utc.ok && utc.view.releaseTimeZone).toBe('UTC');
    const sofia = await getRelease(setup({}, resolvePolicy({ releaseTimeZone: 'Europe/Sofia' })).deps, ctx, '10000');
    expect(sofia.ok && sofia.view.releaseTimeZone).toBe('Europe/Sofia');
  });

  it('shows whether ChangeProof is enabled and lets an administrator enable it (finding 19)', async () => {
    const { deps } = setup();
    const before = await getRelease(deps, ctx, '10000');
    expect(before.ok && before.view.enabled).toBe(false);
    const enabled = await enableProject(deps, ctx, '10000');
    expect(enabled.ok && enabled.view.enabled).toBe(true);
    expect(await deps.projects.isEnabled('CPT')).toBe(true);

    const viewer = setup({ getMyPermissions: async () => ({ permissions: {} }) });
    expect(await enableProject(viewer.deps, ctx, '10000')).toEqual({
      ok: false,
      error: 'Only project administrators can enable ChangeProof. Ask one of them to turn it on in Space settings → Apps → ChangeProof.'
    });
  });

  it('needs a project in context', async () => {
    const { deps } = setup();
    expect(await listVersions(deps, { ...ctx, projectKey: undefined })).toEqual({ ok: false, error: 'Open this page from a Jira project.' });
    expect(await getRelease(deps, { ...ctx, projectKey: undefined }, '10000')).toMatchObject({ ok: false });
  });

  it('returns the evaluated release with its seals', async () => {
    const { deps } = setup({ countIssuesAsApp: async () => ({ count: 4, isLast: true }) });
    const response = await getRelease(deps, ctx, '10000');
    if (!response.ok) throw new Error(response.error);
    expect(response.view.hiddenCount).toBe(2);
    expect(response.view.release.total).toBe(2);
    expect(response.view.seals).toEqual([]);
    expect(response.view.version.name).toBe('1.0');
  });

  it('takes the site URL from Jira, never from the page (finding 5)', async () => {
    const { deps } = setup();
    const forged = { ...ctx, siteUrl: 'https://evil.example' };
    const response = await getRelease(deps, forged, '10000');
    expect(response.ok && response.view.release.changes[0]?.url).toBe('https://changeproof-test.atlassian.net/browse/CPT-1');
  });

  it('seals as the calling user and lists the new seal', async () => {
    const { deps } = setup();
    const response = await sealRelease(deps, ctx, '10000');
    if (!response.ok) throw new Error(response.error);
    expect(response.seal.sealedBy).toEqual({ accountId: FIXTURE_ACCOUNT, displayName: 'Vladimir Radev' });
    expect(response.view.seals.map((s) => s.sealId)).toEqual([response.seal.sealId]);
  });

  it('reads the release from Jira once when sealing and builds the page from that same evidence (finding 9)', async () => {
    const once = setup();
    await getRelease(once.deps, ctx, '10000');
    const searchesPerRead = once.jira.calls.filter((c) => c.startsWith('search')).length;

    const { deps, jira } = setup();
    const response = await sealRelease(deps, ctx, '10000');
    if (!response.ok) throw new Error(response.error);
    expect(jira.calls.filter((c) => c.startsWith('search'))).toHaveLength(searchesPerRead);
    expect(response.view.evaluatedAt).toBe(response.seal.sealedAt);
    expect(response.view.seals.map((s) => s.sealId)).toEqual([response.seal.sealId]);
  });

  it('seals only for project or Jira administrators, and tells the page who may seal (finding 3)', async () => {
    const { deps } = setup({ getMyPermissions: async () => ({ permissions: { ADMINISTER_PROJECTS: { havePermission: false } } }) });
    expect(await sealRelease(deps, ctx, '10000')).toEqual({
      ok: false,
      error: 'Only project administrators or Jira administrators can seal an evidence pack. Ask one of them to seal this release.'
    });
    const view = await getRelease(deps, ctx, '10000');
    expect(view.ok && view.view.canSeal).toBe(false);
    expect(view.ok && view.view.seals).toEqual([]);
    const admin = await getRelease(setup().deps, ctx, '10000');
    expect(admin.ok && admin.view.canSeal).toBe(true);
  });

  it('refuses to seal when the caller cannot be identified', async () => {
    const { deps } = setup();
    expect(await sealRelease(deps, { ...ctx, accountId: undefined }, '10000')).toEqual({
      ok: false,
      error: 'ChangeProof could not confirm who you are, so it did not seal the pack.'
    });
    const other = setup({ getMyself: async () => ({ accountId: 'someone-else', displayName: 'X' }) });
    expect(await sealRelease(other.deps, ctx, '10000')).toMatchObject({ ok: false, error: expect.stringContaining('could not confirm') });
  });

  it('checks drift against the latest seal and exports a sealed pack', async () => {
    const { deps } = setup();
    const sealed = await sealRelease(deps, ctx, '10000');
    if (!sealed.ok) throw new Error(sealed.error);
    const drift = await checkDrift(deps, ctx, '10000');
    expect(drift.ok && drift.report.drift?.identical).toBe(true);
    const files = await exportPackFiles(deps, ctx, '10000', sealed.seal.sealId);
    expect(files.ok && files.files.source).toBe('sealed');
    expect(files.ok && files.files).not.toHaveProperty('seal');
    const current = await exportPackFiles(deps, ctx, '10000');
    expect(current.ok && current.files.source).toBe('current');
  });

  it('explains errors in plain words and logs them', async () => {
    const { deps } = setup();
    expect(await checkDrift(deps, ctx, '10000')).toEqual({ ok: false, error: 'Version 1.0 of CPT has no sealed evidence pack yet.' });
    expect(await getRelease(deps, ctx, '424242')).toMatchObject({ ok: false, error: expect.stringContaining('was not found in CPT') });

    const denied = setup({
      searchJql: async () => {
        throw new JiraApiError(403, 'JQL search', 'forbidden');
      }
    });
    expect(await getRelease(denied.deps, ctx, '10000')).toEqual({
      ok: false,
      error: 'You do not have permission to read this project in Jira.'
    });
    expect(denied.deps.log).toHaveBeenCalled();

    const huge = setup({
      searchJql: async () => ({ issues: Array.from({ length: 101 }, (_, i) => ({ key: `CPT-${i + 1}` })), isLast: true })
    });
    expect(await getRelease(huge.deps, ctx, '10000')).toEqual({
      ok: false,
      error:
        'This version has more than 100 work items. ChangeProof evaluates releases of up to 100 work items; split the release into smaller versions.'
    });

    const broken = setup({
      getProjectVersions: async () => {
        throw new TypeError('boom');
      }
    });
    expect(await listVersions(broken.deps, ctx)).toEqual({
      ok: false,
      error: 'ChangeProof could not complete this request. Try again; if it keeps failing, check the app logs.'
    });
  });
});
