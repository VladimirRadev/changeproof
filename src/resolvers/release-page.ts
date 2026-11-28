/**
 * "Release evidence" project page resolver logic, free of Forge imports: list versions,
 * evaluate one, seal it, check drift against a seal and export a pack. The project
 * key and the account id come from the Forge context, never from the page payload.
 */
import type { JiraProjectApi } from '../jira/api';
import { fetchCurrentUser, fetchSiteUrl } from '../jira/project';
import type { ReleaseService } from '../service/release-service';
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
  log: (message: string, detail?: unknown) => void;
}

export interface PageContext {
  projectKey: string | undefined;
  accountId: string | undefined;
  /** https origin sent by the page; '' when unknown. */
  siteUrl: string;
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

async function siteUrlOf(deps: ReleasePageDeps, ctx: PageContext): Promise<string> {
  return ctx.siteUrl || fetchSiteUrl(deps.jira);
}

async function view(deps: ReleasePageDeps, projectKey: string, versionId: string, siteUrl: string): Promise<ReleaseView> {
  const evidence = await deps.service.evaluate(projectKey, versionId, siteUrl);
  const seals = await deps.service.seals(projectKey, evidence.version.id);
  return {
    projectKey,
    version: evidence.version,
    policySource: evidence.policySource,
    release: evidence.release,
    sha256: evidence.sha256,
    evaluatedAt: evidence.evaluatedAt,
    elapsedMs: evidence.elapsedMs,
    seals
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
    view: await view(deps, projectKey, versionId, await siteUrlOf(deps, ctx))
  }));
}

export async function sealRelease(deps: ReleasePageDeps, ctx: PageContext, versionId: string): Promise<SealResponse> {
  const { projectKey, accountId } = ctx;
  if (!projectKey) return NO_PROJECT;
  const unknownCaller: Failure = { ok: false, error: 'ChangeProof could not confirm who you are, so it did not seal the pack.' };
  if (!accountId) return unknownCaller;
  return run(deps, `sealing ${projectKey} version ${versionId}`, async () => {
    const me = await fetchCurrentUser(deps.jira);
    if (me.accountId !== accountId) return unknownCaller;
    const siteUrl = await siteUrlOf(deps, ctx);
    const { seal } = await deps.service.seal(projectKey, versionId, siteUrl, me);
    return { ok: true as const, seal, view: await view(deps, projectKey, versionId, siteUrl) };
  });
}

export async function checkDrift(deps: ReleasePageDeps, ctx: PageContext, versionId: string, sealId?: string): Promise<DriftResponse> {
  const { projectKey } = ctx;
  if (!projectKey) return NO_PROJECT;
  return run(deps, `checking drift of ${projectKey} version ${versionId}`, async () => ({
    ok: true,
    report: await deps.service.drift(projectKey, versionId, await siteUrlOf(deps, ctx), sealId)
  }));
}

export async function exportPackFiles(deps: ReleasePageDeps, ctx: PageContext, versionId: string, sealId?: string): Promise<ExportResponse> {
  const { projectKey } = ctx;
  if (!projectKey) return NO_PROJECT;
  return run(deps, `exporting ${projectKey} version ${versionId}`, async () => {
    const { source, baseName, sha256, markdown, csv, json } = await deps.service.exportFiles(
      projectKey,
      versionId,
      await siteUrlOf(deps, ctx),
      sealId
    );
    return { ok: true as const, files: { source, baseName, sha256, markdown, csv, json } };
  });
}
