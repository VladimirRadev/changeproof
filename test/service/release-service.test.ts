import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { resolvePolicy } from '../../src/core/policy';
import { VersionNotFoundError } from '../../src/jira/project';
import { createReleaseService, NoSealError, SealIntegrityError, type ReleaseServiceDeps } from '../../src/service/release-service';
import { createSealStore } from '../../src/storage/seal-store';
import { FIXTURE_SITE } from '../helpers/fixtures';
import { fakeJira } from '../helpers/fake-jira';
import { memoryKv } from '../helpers/memory-kv';

const sealer = { accountId: 'acc-ivy', displayName: 'Ivy Auditor' };

function setup(overrides: Partial<ReleaseServiceDeps> = {}) {
  const kv = memoryKv();
  let tick = 0;
  const deps: ReleaseServiceDeps = {
    jira: fakeJira(),
    policies: async () => ({ policy: resolvePolicy(), source: 'default' }),
    seals: createSealStore(kv),
    now: () => '2026-11-29T00:00:00.000Z',
    clock: () => (tick += 1500),
    ...overrides
  };
  return { kv, deps, service: createReleaseService(deps) };
}

describe('sealed packs for a viewer who cannot see every sealed work item (finding 10)', () => {
  async function sealedThenViewedBy(visible: string[]) {
    const kv = memoryKv();
    const seals = createSealStore(kv);
    const common = { policies: async () => ({ policy: resolvePolicy(), source: 'default' as const }), seals, now: () => '2026-11-29T00:00:00.000Z', clock: () => 0 };
    const admin = createReleaseService({ ...common, jira: fakeJira() });
    const { seal } = await admin.seal('CPT', '1.0', FIXTURE_SITE, sealer);
    // The viewer's JQL search over the version returns only what they may see, too.
    const viewerJira = fakeJira(
      {
        async searchJql(request) {
          const byKey = /^key in \(([^)]*)\)/.exec(request.jql);
          if (byKey) return { issues: byKey[1]!.split(', ').filter((k) => visible.includes(k)).map((key) => ({ key })), isLast: true };
          const page = await fakeJira().searchJql(request);
          return { ...page, issues: (page.issues ?? []).filter((i) => visible.includes(i.key ?? '')) };
        }
      },
      new Set(visible)
    );
    return { seal, viewer: createReleaseService({ ...common, jira: viewerJira }) };
  }

  it('drift compares only visible work items and says how many sealed ones are hidden', async () => {
    const { seal, viewer } = await sealedThenViewedBy(['CPT-1']);
    const report = await viewer.drift('CPT', '1.0', FIXTURE_SITE, seal.sealId);
    expect(report.hiddenCount).toBe(1);
    expect(report.drift).toMatchObject({ identical: true, removed: [] });
  });

  it('a sealed export leaves out hidden work items and says its SHA-256 differs from the seal', async () => {
    const { seal, viewer } = await sealedThenViewedBy(['CPT-1']);
    const files = await viewer.exportFiles('CPT', '1.0', FIXTURE_SITE, seal.sealId);
    expect(files.hiddenCount).toBe(1);
    expect(files.json).not.toContain('CPT-2');
    expect(files.csv).not.toContain('CPT-2');
    expect(files.markdown).not.toContain('CPT-2');
    expect(files.markdown).toContain(
      `1 sealed work item is hidden from you or no longer in this version, and left out of this export, so its SHA-256 differs from the seal fingerprint ${seal.sha256}.`
    );
    expect(files.sha256).not.toBe(seal.sha256);
  });

  it('a sealed work item that was deleted since never breaks drift or export (defect A)', async () => {
    const kv = memoryKv();
    const seals = createSealStore(kv);
    const common = { policies: async () => ({ policy: resolvePolicy(), source: 'default' as const }), seals, now: () => '2026-11-29T00:00:00.000Z', clock: () => 0 };
    const { seal } = await createReleaseService({ ...common, jira: fakeJira() }).seal('CPT', '1.0', FIXTURE_SITE, sealer);
    // CPT-2 is deleted afterwards: strict JQL rejects any query that names it.
    const later = createReleaseService({ ...common, jira: fakeJira({}, new Set(['CPT-1']), { rejectUnknownKeys: true }) });
    const report = await later.drift('CPT', '1.0', FIXTURE_SITE, seal.sealId);
    expect(report.hiddenCount).toBe(1);
    expect(report.drift?.removed).toEqual([]);
    const files = await later.exportFiles('CPT', '1.0', FIXTURE_SITE, seal.sealId);
    expect(files.hiddenCount).toBe(1);
    expect(files.json).not.toContain('CPT-2');
  });

  it('a viewer who sees everything gets the exact sealed text', async () => {
    const { seal, viewer } = await sealedThenViewedBy(['CPT-1', 'CPT-2']);
    const files = await viewer.exportFiles('CPT', '1.0', FIXTURE_SITE, seal.sealId);
    expect(files.hiddenCount).toBe(0);
    expect(files.sha256).toBe(seal.sha256);
  });
});

describe('release service', () => {
  it('lists the versions of a project in picker order', async () => {
    const { service } = setup();
    expect((await service.versions('CPT')).map((v) => v.name)).toEqual(['1.0', '2.0']);
  });

  it('evaluates every change of a version found by name, with timing and the current fingerprint', async () => {
    const { service } = setup();
    const evidence = await service.evaluate('CPT', '1.0', FIXTURE_SITE);
    expect(evidence.version).toMatchObject({ id: '10000', name: '1.0' });
    expect(evidence.release.changes.map((c) => c.issueKey)).toEqual(['CPT-1', 'CPT-2']);
    expect(evidence.release.changes[0]?.url).toBe(`${FIXTURE_SITE}/browse/CPT-1`);
    expect(evidence.snapshot.projectKey).toBe('CPT');
    expect(evidence.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(evidence.elapsedMs).toBe(1500);
    expect(evidence.evaluatedAt).toBe('2026-11-29T00:00:00.000Z');
    expect(evidence.policySource).toBe('default');
  });

  it('counts the work items of the version the viewer cannot see, as a number only (finding 16)', async () => {
    const { service } = setup();
    expect((await service.evaluate('CPT', '1.0', FIXTURE_SITE)).hiddenCount).toBe(0);

    const more = setup({ jira: fakeJira({ countIssuesAsApp: async () => ({ count: 5, isLast: true }) }) });
    expect((await more.service.evaluate('CPT', '1.0', FIXTURE_SITE)).hiddenCount).toBe(3);

    const failing = setup({
      jira: fakeJira({
        countIssuesAsApp: async () => {
          throw new Error('app has no access');
        }
      })
    });
    expect((await failing.service.evaluate('CPT', '1.0', FIXTURE_SITE)).hiddenCount).toBeNull();
  });

  it('reports a version that does not exist', async () => {
    const { service } = setup();
    await expect(service.evaluate('CPT', '9.9', FIXTURE_SITE)).rejects.toThrow(VersionNotFoundError);
  });

  it('seals the current evidence and lists the seal', async () => {
    const { service } = setup();
    const { seal, evidence } = await service.seal('CPT', '10000', FIXTURE_SITE, sealer);
    expect(seal).toMatchObject({ projectKey: 'CPT', versionId: '10000', versionName: '1.0', sealedBy: sealer });
    // The seal fingerprint also covers who sealed and when, so it differs from the evidence-only fingerprint.
    expect(seal.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(seal.sha256).not.toBe(evidence.sha256);
    expect(seal.sealedAt).toBe('2026-11-29T00:00:00.000Z');
    expect((await service.seals('CPT', '1.0')).map((s) => s.sealId)).toEqual([seal.sealId]);
  });

  it('finds no drift right after sealing, and drift after the policy changed', async () => {
    let policy = resolvePolicy();
    const { service } = setup({ policies: async () => ({ policy, source: 'project' }) });
    const { seal } = await service.seal('CPT', '1.0', FIXTURE_SITE, sealer);

    const clean = await service.drift('CPT', '1.0', FIXTURE_SITE);
    expect(clean).toMatchObject({ seal: { sealId: seal.sealId }, verified: true, drift: { identical: true } });
    expect(clean.sealedEvidenceSha256).toBe(clean.currentSha256);
    expect(clean.legacy).toBe(false);

    policy = resolvePolicy({ testedLabel: 'never-used-label' });
    const drifted = await service.drift('CPT', '1.0', FIXTURE_SITE, seal.sealId);
    expect(drifted.verified).toBe(true);
    expect(drifted.drift?.identical).toBe(false);
    expect(drifted.drift?.policyChanged).toBe(true);
    expect(drifted.currentSha256).not.toBe(drifted.sealedEvidenceSha256);
  });

  it('refuses to compare with a seal that failed its integrity check', async () => {
    const { service, kv } = setup();
    const { seal } = await service.seal('CPT', '1.0', FIXTURE_SITE, sealer);
    const key = `sealchunk:CPT:10000:${seal.sealId}:0`;
    kv.data.set(key, `${kv.data.get(key) as string} `);
    const report = await service.drift('CPT', '1.0', FIXTURE_SITE, seal.sealId);
    expect(report).toMatchObject({ verified: false, drift: null, problem: 'The stored pack no longer matches its SHA-256 fingerprint.' });
    await expect(service.exportFiles('CPT', '1.0', FIXTURE_SITE, seal.sealId)).rejects.toThrow(SealIntegrityError);
  });

  it('explains that a version has no seal yet, or that a seal id is unknown', async () => {
    const { service } = setup();
    await expect(service.drift('CPT', '1.0', FIXTURE_SITE)).rejects.toThrow(NoSealError);
    await expect(service.drift('CPT', '1.0', FIXTURE_SITE, '0000000000001-00000000')).rejects.toThrow('No seal 0000000000001-00000000');
    await expect(service.exportFiles('CPT', '1.0', FIXTURE_SITE, '0000000000001-00000000')).rejects.toThrow(NoSealError);
  });

  it('exports the current evidence, or a sealed pack whose JSON hashes to the seal fingerprint', async () => {
    const { service } = setup();
    const current = await service.exportFiles('CPT', '1.0', FIXTURE_SITE);
    expect(current.source).toBe('current');
    expect(current.baseName).toBe('changeproof-CPT-1.0-current');

    const { seal } = await service.seal('CPT', '1.0', FIXTURE_SITE, sealer);
    const sealed = await service.exportFiles('CPT', '1.0', FIXTURE_SITE, seal.sealId);
    expect(sealed.source).toBe('sealed');
    expect(sealed.markdown).toContain('Sealed 2026-11-29 00:00 UTC by Ivy Auditor');
    expect(createHash('sha256').update(sealed.json, 'utf8').digest('hex')).toBe(seal.sha256);
  });
});
