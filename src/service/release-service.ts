/**
 * Release-level use cases shared by the project page resolvers and the Rovo actions:
 * evaluate a version, seal its evidence, compare a seal with the current evidence and
 * export a pack. Free of Forge imports; Jira, the policy and the seal store are injected.
 */
import { summarizeDrift, type DriftSummary } from '../core/drift';
import { evaluateRelease } from '../core/evaluate';
import { exportPack, type ExportFiles } from '../core/export';
import { checkProjectKey } from '../core/ids';
import { buildPackSnapshot, diffPacks, filterPack, fingerprintPack, type PackSnapshot, type PackSummary } from '../core/pack';
import type { Policy } from '../core/policy';
import type { ReleaseEvaluation } from '../core/types';
import type { JiraApi, JiraProjectApi } from '../jira/api';
import { countReleaseIssuesAsApp, fetchReleaseRecords, releaseKeysAsViewer } from '../jira/fetch';
import { fetchProjectVersions, findVersion, type ProjectVersion } from '../jira/project';
import type { PolicySource } from '../shared/panel-contract';
import type { PolicyReader } from '../storage/policy-store';
import type { LoadedSeal, SealMeta, SealPerson, SealStore } from '../storage/seal-store';

export interface ReleaseServiceDeps {
  jira: JiraApi & JiraProjectApi;
  policies: PolicyReader;
  seals: SealStore;
  /** Current instant as an ISO string. */
  now: () => string;
  /** Milliseconds for measuring how long an evaluation took. */
  clock: () => number;
  /** Work items read from Jira in parallel. */
  concurrency?: number;
}

export interface ReleaseEvidence {
  projectKey: string;
  version: ProjectVersion;
  policy: Policy;
  policySource: PolicySource;
  release: ReleaseEvaluation;
  snapshot: PackSnapshot;
  /** Fingerprint the evidence would get if it were sealed now. */
  sha256: string;
  evaluatedAt: string;
  elapsedMs: number;
  /** Work items of the version the viewer cannot see (a count only), or null when it could not be counted. */
  hiddenCount: number | null;
}

export interface DriftReport {
  seal: SealMeta;
  verified: boolean;
  problem?: string;
  /** True for a first-schema seal, whose fingerprint does not cover who sealed it and when. */
  legacy?: boolean;
  drift: DriftSummary | null;
  /** Evidence-only fingerprints, comparable with each other: the sealed evidence (as the viewer may see it) and the current one. */
  sealedEvidenceSha256?: string;
  /** Sealed work items the viewer cannot see in this version now (hidden, deleted or moved); left out of the comparison. */
  hiddenCount?: number;
  currentSha256: string;
  current: PackSummary;
  evaluatedAt: string;
  elapsedMs: number;
}

export type ExportResult = ExportFiles & { source: 'current' | 'sealed'; seal: SealMeta | null };

export class NoSealError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NoSealError';
  }
}

export class SealIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SealIntegrityError';
  }
}

/** Default number of work items read in parallel: each one makes 3 Jira calls and 1 Teamwork Graph call at once. */
export const DEFAULT_CONCURRENCY = 6;

export function createReleaseService(deps: ReleaseServiceDeps) {
  async function version(projectKey: string, ref: string): Promise<ProjectVersion> {
    const key = checkProjectKey(projectKey);
    return findVersion(await fetchProjectVersions(deps.jira, key), key, ref);
  }

  async function evaluateVersion(projectKey: string, target: ProjectVersion, siteUrl: string): Promise<ReleaseEvidence> {
    const started = deps.clock();
    const selector = { projectKey, version: { id: target.id } };
    const [{ policy, source }, records, appCount] = await Promise.all([
      deps.policies(projectKey),
      fetchReleaseRecords(deps.jira, selector, { siteUrl, concurrency: deps.concurrency ?? DEFAULT_CONCURRENCY }),
      countReleaseIssuesAsApp(deps.jira, selector).catch(() => null)
    ]);
    const evaluatedAt = deps.now();
    const release = evaluateRelease(records, policy, { asOf: evaluatedAt });
    const snapshot = buildPackSnapshot({
      projectKey,
      version: { id: target.id, name: target.name, releaseDate: target.releaseDate },
      policy,
      release
    });
    return {
      projectKey,
      version: target,
      policy,
      policySource: source,
      release,
      snapshot,
      sha256: fingerprintPack(snapshot),
      evaluatedAt,
      elapsedMs: deps.clock() - started,
      hiddenCount: appCount === null ? null : Math.max(0, appCount - records.length)
    };
  }

  /**
   * The sealed pack restricted to the sealed work items the viewer still finds in the version
   * (their own search of it), and how many were left out: hidden from them, deleted, or moved.
   */
  async function asViewerSees(snapshot: PackSnapshot): Promise<{ snapshot: PackSnapshot; hiddenCount: number }> {
    const visible = await releaseKeysAsViewer(deps.jira, { projectKey: snapshot.projectKey, version: { id: snapshot.version.id } });
    const shown = filterPack(snapshot, visible);
    return { snapshot: shown, hiddenCount: snapshot.changes.length - shown.changes.length };
  }

  async function loadSeal(projectKey: string, target: ProjectVersion, sealId: string | undefined): Promise<LoadedSeal> {
    const id = sealId ?? (await deps.seals.latest(projectKey, target.id))?.sealId;
    if (!id) throw new NoSealError(`Version ${target.name} of ${projectKey} has no sealed evidence pack yet.`);
    const loaded = await deps.seals.load(projectKey, target.id, id);
    if (!loaded) throw new NoSealError(`No seal ${id} exists for version ${target.name} of ${projectKey}.`);
    return loaded;
  }

  return {
    versions: (projectKey: string) => fetchProjectVersions(deps.jira, projectKey),

    version,

    async evaluate(projectKey: string, ref: string, siteUrl: string): Promise<ReleaseEvidence> {
      const key = checkProjectKey(projectKey);
      return evaluateVersion(key, await version(key, ref), siteUrl);
    },

    async seal(projectKey: string, ref: string, siteUrl: string, sealedBy: SealPerson) {
      const key = checkProjectKey(projectKey);
      const evidence = await evaluateVersion(key, await version(key, ref), siteUrl);
      const seal = await deps.seals.save({
        snapshot: evidence.snapshot,
        sealedBy,
        sealedAt: evidence.evaluatedAt,
        policySource: evidence.policySource
      });
      return { seal, evidence };
    },

    async seals(projectKey: string, ref: string): Promise<SealMeta[]> {
      const key = checkProjectKey(projectKey);
      return deps.seals.list(key, (await version(key, ref)).id);
    },

    async drift(projectKey: string, ref: string, siteUrl: string, sealId?: string): Promise<DriftReport> {
      const key = checkProjectKey(projectKey);
      const target = await version(key, ref);
      const [loaded, evidence] = await Promise.all([loadSeal(key, target, sealId), evaluateVersion(key, target, siteUrl)]);
      const base = {
        seal: loaded.meta,
        currentSha256: evidence.sha256,
        current: evidence.snapshot.summary,
        evaluatedAt: evidence.evaluatedAt,
        elapsedMs: evidence.elapsedMs
      };
      if (!loaded.verified) return { ...base, verified: false, problem: loaded.problem, drift: null };
      const sealed = await asViewerSees(loaded.snapshot);
      return {
        ...base,
        verified: true,
        legacy: loaded.legacy,
        hiddenCount: sealed.hiddenCount,
        sealedEvidenceSha256: fingerprintPack(sealed.snapshot),
        drift: summarizeDrift(diffPacks(sealed.snapshot, evidence.snapshot))
      };
    },

    async exportFiles(projectKey: string, ref: string, siteUrl: string, sealId?: string): Promise<ExportResult> {
      const key = checkProjectKey(projectKey);
      const target = await version(key, ref);
      if (sealId === undefined) {
        const evidence = await evaluateVersion(key, target, siteUrl);
        return { ...exportPack({ snapshot: evidence.snapshot, seal: null, generatedAt: evidence.evaluatedAt, siteUrl }), source: 'current', seal: null };
      }
      const loaded = await loadSeal(key, target, sealId);
      if (!loaded.verified) throw new SealIntegrityError(loaded.problem);
      const { meta } = loaded;
      const shown = await asViewerSees(loaded.snapshot);
      const files = exportPack({
        snapshot: shown.snapshot,
        seal: { sealId: meta.sealId, sha256: meta.sha256, sealedAt: meta.sealedAt, sealedBy: meta.sealedBy },
        generatedAt: deps.now(),
        siteUrl,
        // Only a complete pack is the exact sealed text; a filtered one is new canonical JSON with its own SHA-256.
        ...(shown.hiddenCount === 0 ? { sealedJson: loaded.json } : { hiddenCount: shown.hiddenCount })
      });
      return { ...files, source: 'sealed', seal: meta };
    }
  };
}

export type ReleaseService = ReturnType<typeof createReleaseService>;
