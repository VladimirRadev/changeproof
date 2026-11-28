/**
 * "Release evidence" project page resolver logic, free of Forge imports: list versions,
 * evaluate one, seal it, check drift against a seal and export a pack. The project
 * key and the account id come from the Forge context and the site URL from Jira, never
 * from the page payload.
 */
import type { JiraProjectApi } from '../jira/api';
import { canAdministerProject, fetchCurrentUser, fetchSiteUrl, NOT_ADMIN_SEAL } from '../jira/project';
import type { ReleaseEvidence, ReleaseService } from '../service/release-service';
import type { ProjectStore } from '../storage/project-store';
import type {
  DriftResponse,
  ExportResponse,
  Failure,
  ReleaseResponse,
  ReleaseView,
  SealResponse,
  VersionsResponse
} from '../shared/release-contract';
import { describeError, errorDetail } from './errors';

export interface ReleasePageDeps {
  service: ReleaseService;
  jira: JiraProjectApi;
  projects: ProjectStore;
  now: () => string;
  log: (message: string, detail?: unknown) => void;
}

export interface PageContext {
  projectKey: string | undefined;
  accountId: string | undefined;
}

const NO_PROJECT: Failure = { ok: false, error: 'Open this page from a Jira project.' };

async function run<T>(deps: ReleasePageDeps, what: string, work: () => Promise<T>): Promise<T | Failure> {
  try {
    return await work();
  } catch (error) {
    deps.log(`ChangeProof: ${what} failed`, errorDetail(error));
    return { ok: false, error: describeError(error) };
  }
}

/** The site's own https origin from Jira (serverInfo), which C5 trusts. */
async function siteUrlOf(deps: ReleasePageDeps): Promise<string> {
  return fetchSiteUrl(deps.jira);
}

async function view(deps: ReleasePageDeps, projectKey: string, versionId: string, siteUrl: string): Promise<ReleaseView> {
  return viewOf(deps, await deps.service.evaluate(projectKey, versionId, siteUrl));
}

/** The page view of evidence already read from Jira: adds the seals and whether the viewer may seal. */
async function viewOf(deps: ReleasePageDeps, evidence: ReleaseEvidence): Promise<ReleaseView> {
  const { projectKey } = evidence;
  const [seals, canSeal, enabled] = await Promise.all([
    deps.service.seals(projectKey, evidence.version.id),
    canAdministerProject(deps.jira, projectKey),
    deps.projects.isEnabled(projectKey)
  ]);
  return {
    projectKey,
    version: evidence.version,
    policySource: evidence.policySource,
    releaseTimeZone: evidence.policy.releaseTimeZone,
    release: evidence.release,
    sha256: evidence.sha256,
    evaluatedAt: evidence.evaluatedAt,
    elapsedMs: evidence.elapsedMs,
    seals,
    canSeal,
    hiddenCount: evidence.hiddenCount,
    enabled
  };
}

export async function listVersions(deps: ReleasePageDeps, ctx: PageContext): Promise<VersionsResponse> {
  const { projectKey } = ctx;
  if (!projectKey) return NO_PROJECT;
  return run(deps, `listing versions of ${projectKey}`, async () => ({ ok: true, versions: await deps.service.versions(projectKey) }));
}

export async function getRelease(deps: ReleasePageDeps, ctx: PageContext, versionId: string): Promise<ReleaseResponse> {
  const { projectKey } = ctx;
  if (!projectKey) return NO_PROJECT;
  return run(deps, `evaluating ${projectKey} version ${versionId}`, async () => ({
    ok: true,
    view: await view(deps, projectKey, versionId, await siteUrlOf(deps))
  }));
}

export async function sealRelease(deps: ReleasePageDeps, ctx: PageContext, versionId: string): Promise<SealResponse> {
  const { projectKey, accountId } = ctx;
  if (!projectKey) return NO_PROJECT;
  const unknownCaller: Failure = { ok: false, error: 'ChangeProof could not confirm who you are, so it did not seal the pack.' };
  if (!accountId) return unknownCaller;
  return run(deps, `sealing ${projectKey} version ${versionId}`, async () => {
    const [me, admin] = await Promise.all([fetchCurrentUser(deps.jira), canAdministerProject(deps.jira, projectKey)]);
    if (me.accountId !== accountId) return unknownCaller;
    if (!admin) return { ok: false as const, error: NOT_ADMIN_SEAL };
    const siteUrl = await siteUrlOf(deps);
    // The view is built from the evidence that was sealed: one read of the release, and the page shows exactly that.
    const { seal, evidence } = await deps.service.seal(projectKey, versionId, siteUrl, me);
    return { ok: true as const, seal, view: await viewOf(deps, evidence) };
  });
}

export async function checkDrift(deps: ReleasePageDeps, ctx: PageContext, versionId: string, sealId?: string): Promise<DriftResponse> {
  const { projectKey } = ctx;
  if (!projectKey) return NO_PROJECT;
  return run(deps, `checking drift of ${projectKey} version ${versionId}`, async () => ({
    ok: true,
    report: await deps.service.drift(projectKey, versionId, await siteUrlOf(deps), sealId)
  }));
}

export async function exportPackFiles(deps: ReleasePageDeps, ctx: PageContext, versionId: string, sealId?: string): Promise<ExportResponse> {
  const { projectKey } = ctx;
  if (!projectKey) return NO_PROJECT;
  return run(deps, `exporting ${projectKey} version ${versionId}`, async () => {
    const { source, baseName, sha256, hiddenCount, markdown, csv, json } = await deps.service.exportFiles(
      projectKey,
      versionId,
      await siteUrlOf(deps),
      sealId
    );
    return { ok: true as const, files: { source, baseName, sha256, hiddenCount, markdown, csv, json } };
  });
}

const NOT_ADMIN_ENABLE: Failure = {
  ok: false,
  error: 'Only project administrators can enable ChangeProof. Ask one of them to turn it on in Space settings → Apps → ChangeProof.'
};

/** The banner's Enable button: project or Jira administrators only, checked as the calling user. */
export async function enableProject(deps: ReleasePageDeps, ctx: PageContext, versionId: string): Promise<ReleaseResponse> {
  const { projectKey, accountId } = ctx;
  if (!projectKey) return NO_PROJECT;
  if (!accountId) return { ok: false, error: 'ChangeProof could not confirm who you are.' };
  return run(deps, `enabling ChangeProof for ${projectKey}`, async (): Promise<ReleaseResponse> => {
    const [me, admin] = await Promise.all([fetchCurrentUser(deps.jira), canAdministerProject(deps.jira, projectKey)]);
    if (me.accountId !== accountId) return { ok: false, error: 'ChangeProof could not confirm who you are.' };
    if (!admin) return NOT_ADMIN_ENABLE;
    await deps.projects.setEnabled(projectKey, true, { by: me, at: deps.now() });
    return { ok: true, view: await view(deps, projectKey, versionId, await siteUrlOf(deps)) };
  });
}
