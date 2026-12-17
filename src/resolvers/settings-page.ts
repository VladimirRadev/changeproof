/**
 * Project settings page resolver logic: read the project's policy, save a new one
 * (project administrators only, checked with Jira as the calling user) or reset it.
 */
import { resolvePolicy } from '../core/policy';
import type { JiraProjectApi } from '../jira/api';
import { canAdministerProject, fetchCurrentUser } from '../jira/project';
import type { PolicyForm, SaveSettingsResponse, SettingsResponse } from '../shared/settings-contract';
import type { PolicyStore } from '../storage/policy-store';
import type { ProjectStore } from '../storage/project-store';
import { describeError, errorDetail } from './errors';

export interface SettingsDeps {
  jira: JiraProjectApi;
  policies: PolicyStore;
  projects: ProjectStore;
  now: () => string;
  log: (message: string, detail?: unknown) => void;
}

export interface SettingsContext {
  projectKey: string | undefined;
  accountId: string | undefined;
}

type Failure = { ok: false; error: string };
const NO_PROJECT: Failure = { ok: false, error: 'Open this page from a Jira project.' };
const NOT_ADMIN: Failure = { ok: false, error: 'Only project administrators can change the ChangeProof policy.' };
const UNKNOWN_CALLER: Failure = { ok: false, error: 'ChangeProof could not confirm who you are.' };

async function run<T>(deps: SettingsDeps, what: string, work: () => Promise<T>): Promise<T | Failure> {
  try {
    return await work();
  } catch (error) {
    deps.log(`ChangeProof: ${what} failed`, errorDetail(error));
    return { ok: false, error: describeError(error) };
  }
}

async function view(deps: SettingsDeps, projectKey: string): Promise<SettingsResponse> {
  const [stored, canEdit, project] = await Promise.all([
    deps.policies.getPolicy(projectKey),
    canAdministerProject(deps.jira, projectKey),
    deps.projects.get(projectKey)
  ]);
  return {
    ok: true,
    view: {
      projectKey,
      policy: stored.policy,
      defaults: resolvePolicy(),
      source: stored.source,
      ...(stored.updatedAt ? { updatedAt: stored.updatedAt } : {}),
      ...(stored.updatedBy ? { updatedBy: stored.updatedBy } : {}),
      canEdit,
      enabled: project.enabled,
      ...(project.updatedAt && project.updatedBy ? { enabledChange: { at: project.updatedAt, by: project.updatedBy } } : {})
    }
  };
}

/** The calling user when Jira confirms the context account id and grants project admin; otherwise a failure. */
export async function editor(deps: SettingsDeps, ctx: SettingsContext, projectKey: string) {
  if (!ctx.accountId) return UNKNOWN_CALLER;
  const [me, admin] = await Promise.all([fetchCurrentUser(deps.jira), canAdministerProject(deps.jira, projectKey)]);
  if (me.accountId !== ctx.accountId) return UNKNOWN_CALLER;
  if (!admin) return NOT_ADMIN;
  return me;
}

export async function getSettings(deps: SettingsDeps, ctx: SettingsContext): Promise<SettingsResponse> {
  const { projectKey } = ctx;
  if (!projectKey) return NO_PROJECT;
  return run(deps, `reading the policy of ${projectKey}`, () => view(deps, projectKey));
}

export async function saveSettings(deps: SettingsDeps, ctx: SettingsContext, form: PolicyForm): Promise<SaveSettingsResponse> {
  const { projectKey } = ctx;
  if (!projectKey) return NO_PROJECT;
  return run(deps, `saving the policy of ${projectKey}`, async (): Promise<SaveSettingsResponse> => {
    const me = await editor(deps, ctx, projectKey);
    if ('ok' in me) return me;
    const saved = await deps.policies.savePolicy(projectKey, form, { by: me, at: deps.now() });
    if (!saved.ok) return { ok: false, error: 'Fix the highlighted fields.', errors: saved.errors };
    return view(deps, projectKey);
  });
}

export async function resetSettings(deps: SettingsDeps, ctx: SettingsContext): Promise<SettingsResponse> {
  const { projectKey } = ctx;
  if (!projectKey) return NO_PROJECT;
  return run(deps, `resetting the policy of ${projectKey}`, async () => {
    const me = await editor(deps, ctx, projectKey);
    if ('ok' in me) return me;
    await deps.policies.resetPolicy(projectKey);
    return view(deps, projectKey);
  });
}

/** Switches ChangeProof on or off for the project; project administrators only. */
export async function setProjectEnabled(deps: SettingsDeps, ctx: SettingsContext, enabled: boolean): Promise<SettingsResponse> {
  const { projectKey } = ctx;
  if (!projectKey) return NO_PROJECT;
  return run(deps, `${enabled ? 'enabling' : 'disabling'} ChangeProof for ${projectKey}`, async () => {
    const me = await editor(deps, ctx, projectKey);
    if ('ok' in me) return me;
    await deps.projects.setEnabled(projectKey, enabled === true, { by: me, at: deps.now() });
    return view(deps, projectKey);
  });
}
