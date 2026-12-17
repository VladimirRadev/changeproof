/** Forge resolvers: wire the Forge Jira client (as the viewing user) and Forge KVS into the resolver logic. */
import { makeResolver } from '@forge/resolver';
import { createForgeJiraApi, createForgeSampleApi } from '../jira/forge-client';
import { createReleaseService } from '../service/release-service';
import type { PanelDefs } from '../shared/panel-contract';
import type { ReleaseDefs } from '../shared/release-contract';
import type { SettingsDefs } from '../shared/settings-contract';
import { createForgeKvs } from '../storage/forge-kvs';
import { createPolicyStore } from '../storage/policy-store';
import { createProjectStore } from '../storage/project-store';
import { createSealStore } from '../storage/seal-store';
import { enableFromWorkItem, loadChangeEvidence } from './issue-panel';
import { checkDrift, enableProject, exportPackFiles, getRelease, listVersions, sealRelease, type PageContext } from './release-page';
import { createSampleItem, prepareSampleRelease } from './sample-release';
import { getSettings, resetSettings, saveSettings, setProjectEnabled } from './settings-page';

const kvs = createForgeKvs();
const policies = createPolicyStore(kvs);
const seals = createSealStore(kvs);
const projects = createProjectStore(kvs);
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
  return { jira, log, projects, now, service: createReleaseService({ jira, policies: policies.getPolicy, seals, now, clock: () => Date.now() }) };
}

function pageContext(context: unknown): PageContext {
  return { projectKey: extensionOf(context).project?.key, accountId: (context as ForgeContext).accountId };
}

function panelDeps() {
  return { jira: createForgeJiraApi(), isEnabled: projects.isEnabled, getPolicy: policies.getPolicy, now, log };
}

function panelRequest(context: unknown) {
  const extension = extensionOf(context);
  return { issueKey: extension.issue?.key, projectKey: extension.project?.key };
}

export const issuePanelHandler = makeResolver<PanelDefs>({
  getChangeEvidence: ({ context }) => loadChangeEvidence(panelDeps(), panelRequest(context)),
  enableProject: ({ context }) =>
    enableFromWorkItem(
      { ...panelDeps(), setEnabled: projects.setEnabled },
      { ...panelRequest(context), accountId: (context as ForgeContext).accountId }
    )
});

export const releasePageHandler = makeResolver<ReleaseDefs>({
  listVersions: ({ context }) => listVersions(releaseDeps(), pageContext(context)),
  getRelease: ({ payload, context }) => getRelease(releaseDeps(), pageContext(context), String(payload.versionId)),
  sealRelease: ({ payload, context }) => sealRelease(releaseDeps(), pageContext(context), String(payload.versionId)),
  checkDrift: ({ payload, context }) =>
    checkDrift(releaseDeps(), pageContext(context), String(payload.versionId), payload.sealId || undefined),
  exportPack: ({ payload, context }) =>
    exportPackFiles(releaseDeps(), pageContext(context), String(payload.versionId), payload.sealId || undefined),
  enableProject: ({ payload, context }) => enableProject(releaseDeps(), pageContext(context), String(payload.versionId))
});

function settingsDeps() {
  return { jira: createForgeJiraApi(), policies, projects, now, log };
}

/** The settings deps plus the sample-release writers: as the calling administrator and as the app account. */
function sampleDeps() {
  const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  return { ...settingsDeps(), user: createForgeSampleApi('user'), app: createForgeSampleApi('app'), sleep };
}

function settingsContext(context: unknown) {
  return { projectKey: extensionOf(context).project?.key, accountId: (context as ForgeContext).accountId };
}

export const settingsPageHandler = makeResolver<SettingsDefs>({
  getSettings: ({ context }) => getSettings(settingsDeps(), settingsContext(context)),
  saveSettings: ({ payload, context }) => saveSettings(settingsDeps(), settingsContext(context), payload.policy ?? {}),
  resetSettings: ({ context }) => resetSettings(settingsDeps(), settingsContext(context)),
  setEnabled: ({ payload, context }) => setProjectEnabled(settingsDeps(), settingsContext(context), payload.enabled === true),
  prepareSampleRelease: ({ context }) => prepareSampleRelease(sampleDeps(), settingsContext(context)),
  createSampleItem: ({ payload, context }) =>
    createSampleItem(sampleDeps(), settingsContext(context), {
      versionId: String(payload.versionId),
      issueTypeId: String(payload.issueTypeId),
      index: Number(payload.index)
    })
});
