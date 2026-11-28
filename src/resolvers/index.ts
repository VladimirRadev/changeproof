/** Forge resolvers: wire the Forge Jira client (as the viewing user) and Forge KVS into the resolver logic. */
import { makeResolver } from '@forge/resolver';
import { createForgeJiraApi } from '../jira/forge-client';
import { createReleaseService } from '../service/release-service';
import type { PanelDefs } from '../shared/panel-contract';
import type { ReleaseDefs } from '../shared/release-contract';
import type { SettingsDefs } from '../shared/settings-contract';
import { createForgeKvs } from '../storage/forge-kvs';
import { createPolicyStore } from '../storage/policy-store';
import { createSealStore } from '../storage/seal-store';
import { loadChangeEvidence, safeSiteUrl } from './issue-panel';
import { checkDrift, exportPackFiles, getRelease, listVersions, sealRelease, type PageContext } from './release-page';
import { getSettings, resetSettings, saveSettings } from './settings-page';

const kvs = createForgeKvs();
const policies = createPolicyStore(kvs);
const seals = createSealStore(kvs);
const now = () => new Date().toISOString();
const log = (message: string, detail?: unknown) => console.error(message, detail);

interface ForgeContext {
  accountId?: string;
  extension?: { issue?: { key?: string }; project?: { key?: string } };
}

const extensionOf = (context: unknown) => ((context as ForgeContext).extension ?? {}) as NonNullable<ForgeContext['extension']>;

/** A fresh Jira client per invocation: `asUser()` binds to the user of that invocation. */
function releaseDeps() {
  const jira = createForgeJiraApi();
  return { jira, log, service: createReleaseService({ jira, policies: policies.getPolicy, seals, now, clock: () => Date.now() }) };
}

function pageContext(context: unknown, siteUrl: unknown): PageContext {
  return {
    projectKey: extensionOf(context).project?.key,
    accountId: (context as ForgeContext).accountId,
    siteUrl: safeSiteUrl(siteUrl)
  };
}

export const issuePanelHandler = makeResolver<PanelDefs>({
  async getChangeEvidence({ payload, context }) {
    const extension = extensionOf(context);
    return loadChangeEvidence(
      { jira: createForgeJiraApi(), getPolicy: policies.getPolicy, now, log },
      { issueKey: extension.issue?.key, projectKey: extension.project?.key, siteUrl: safeSiteUrl(payload?.siteUrl) }
    );
  }
});

export const releasePageHandler = makeResolver<ReleaseDefs>({
  listVersions: ({ context }) => listVersions(releaseDeps(), pageContext(context, '')),
  getRelease: ({ payload, context }) => getRelease(releaseDeps(), pageContext(context, payload.siteUrl), String(payload.versionId)),
  sealRelease: ({ payload, context }) => sealRelease(releaseDeps(), pageContext(context, payload.siteUrl), String(payload.versionId)),
  checkDrift: ({ payload, context }) =>
    checkDrift(releaseDeps(), pageContext(context, payload.siteUrl), String(payload.versionId), payload.sealId || undefined),
  exportPack: ({ payload, context }) =>
    exportPackFiles(releaseDeps(), pageContext(context, payload.siteUrl), String(payload.versionId), payload.sealId || undefined)
});

function settingsDeps() {
  return { jira: createForgeJiraApi(), policies, now, log };
}

function settingsContext(context: unknown) {
  return { projectKey: extensionOf(context).project?.key, accountId: (context as ForgeContext).accountId };
}

export const settingsPageHandler = makeResolver<SettingsDefs>({
  getSettings: ({ context }) => getSettings(settingsDeps(), settingsContext(context)),
  saveSettings: ({ payload, context }) => saveSettings(settingsDeps(), settingsContext(context), payload.policy ?? {}),
  resetSettings: ({ context }) => resetSettings(settingsDeps(), settingsContext(context))
});
