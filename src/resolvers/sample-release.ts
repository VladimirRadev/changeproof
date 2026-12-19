/**
 * "Create sample release" on the project settings page: project administrators only. Step 1
 * checks the project and creates the sample version; step 2 runs once per sample work item
 * (the page calls it several at a time, so no call comes near the 25 s limit) and creates the
 * work item and its history through the Jira REST API, as the administrator or as the
 * ChangeProof app account (see sample/plan.ts). The verdicts come later, from the engine.
 */
import { joinAnd, joinOr } from '../core/text';
import { JiraApiError, type JiraSampleApi } from '../jira/api';
import { textToAdf } from '../jira/adf';
import { fetchProjectVersions } from '../jira/project';
import {
  approvalComment,
  chooseIssueType,
  isSampleVersionName,
  nextSampleVersionName,
  pickTransition,
  SAMPLE_ITEMS,
  SAMPLE_RELEASE_IN_DAYS,
  SAMPLE_VERSION,
  sampleLabels,
  type Actor,
  type SampleStep
} from '../sample/plan';
import type { SampleItemRequest, SampleItemResponse, SamplePrepareResponse } from '../shared/settings-contract';
import { errorDetail } from './errors';
import { editor, type SettingsContext, type SettingsDeps } from './settings-page';

export interface SampleDeps extends SettingsDeps {
  /** Writes as the administrator who pressed the button. */
  user: JiraSampleApi;
  /** Writes as the ChangeProof app account. */
  app: JiraSampleApi;
  sleep: (ms: number) => Promise<void>;
}

/** Pause before each history step, so every step gets its own Jira timestamp in the right order. */
const STEP_GAP_MS = 1000;
const DAY_MS = 86_400_000;

/** What the app account does in the sample: see the project, move work items and edit them. */
const APP_PERMISSIONS = { BROWSE_PROJECTS: 'Browse projects', TRANSITION_ISSUES: 'Transition work items', EDIT_ISSUES: 'Edit work items' };

const fail = (error: string) => ({ ok: false as const, error });
const NO_PROJECT = fail('Open this page from a Jira project.');

/** Runs `work`; a failure becomes "<what> failed: <Jira's reason>" for the administrator. */
async function attempt<T>(deps: SampleDeps, what: string, work: () => Promise<T>): Promise<T | ReturnType<typeof fail>> {
  try {
    return await work();
  } catch (error) {
    deps.log(`ChangeProof: ${what} failed`, errorDetail(error));
    return fail(`${what} failed: ${reason(error)}`);
  }
}

export async function prepareSampleRelease(deps: SampleDeps, ctx: SettingsContext): Promise<SamplePrepareResponse> {
  const { projectKey } = ctx;
  if (!projectKey) return NO_PROJECT;
  return attempt(deps, 'Creating the sample release', async (): Promise<SamplePrepareResponse> => {
    const me = await editor(deps, ctx, projectKey);
    if ('ok' in me) return me;
    const { policy } = await deps.policies.getPolicy(projectKey);
    if (approvalComment(policy, '') === null) {
      return fail('The project policy has no approval comment prefix or keyword, so the sample cannot record approvals.');
    }
    const [types, app, project, versions, appPermissions] = await Promise.all([
      deps.user.getProjectStatuses(projectKey),
      deps.app.getMyself(),
      deps.user.getProject(projectKey),
      fetchProjectVersions(deps.jira, projectKey),
      deps.app.getMyPermissions(projectKey, Object.keys(APP_PERMISSIONS))
    ]);
    const type = chooseIssueType(types, policy);
    if (!type) {
      const names = joinOr(policy.implementationStatuses);
      return fail(
        `No work item type of ${projectKey} has a status named ${names} and a done status, and the sample moves work through both. ` +
          "Add the name of your in-progress status to Implementation statuses below, or use a project with Jira's default workflow."
      );
    }
    if (!app.accountId || !(await deps.user.isAssignable(projectKey, app.accountId))) {
      return fail(
        `Jira does not let the ChangeProof app account (${app.displayName ?? 'unknown'}) be assigned in ${projectKey}, so the sample ` +
          'cannot show an engineer other than you. Grant the app the Assignable user permission in this project and try again.'
      );
    }
    const missing = Object.entries(APP_PERMISSIONS)
      .filter(([key]) => appPermissions.permissions?.[key]?.havePermission !== true)
      .map(([, label]) => label);
    if (missing.length > 0) {
      return fail(
        `The ChangeProof app account (${app.displayName ?? 'unknown'}) lacks the ${joinAnd(missing)} permission${missing.length > 1 ? 's' : ''} in ${projectKey}, ` +
          `so it cannot play the engineer in the sample. Grant ${missing.length > 1 ? 'them' : 'it'} to the app in this project and try again.`
      );
    }
    const name = nextSampleVersionName(versions.map((v) => v.name));
    const releaseDate = new Date(Date.parse(deps.now()) + SAMPLE_RELEASE_IN_DAYS * DAY_MS).toISOString().slice(0, 10);
    const version = await deps.user.createVersion({
      projectId: Number(project.id),
      name,
      releaseDate,
      description: `ChangeProof sample release, created by ${me.displayName} with Create sample release. The ChangeProof app account plays the engineer, ${me.displayName} the approver.`
    });
    if (!(await deps.projects.isEnabled(projectKey))) await deps.projects.setEnabled(projectKey, true, { by: me, at: deps.now() });
    return { ok: true, versionId: String(version.id), versionName: name, issueTypeId: type.id, total: SAMPLE_ITEMS.length };
  });
}

function describeStep(step: SampleStep, implementation: readonly string[]): string {
  switch (step.kind) {
    case 'start':
      return `the move to ${joinOr(implementation)}`;
    case 'finish':
      return 'the move to a done status';
    case 'approve':
      return 'the approval comment';
    case 'comment':
      return 'the comment';
    case 'assign':
      return 'the reassignment';
    case 'edit':
      return 'the edit after approval';
  }
}

class NoTransitionError extends Error {}

/** Jira's own error sentences, else the HTTP status. */
function reason(error: unknown): string {
  if (error instanceof NoTransitionError) return 'the workflow offers no such move from the current status.';
  if (!(error instanceof JiraApiError)) return 'ChangeProof could not complete it.';
  let messages: string[] = [];
  try {
    const body = JSON.parse(error.detail) as { errorMessages?: string[]; errors?: Record<string, string> };
    messages = [...(body.errorMessages ?? []), ...Object.values(body.errors ?? {})];
  } catch {
    // Not JSON: the status alone.
  }
  return `Jira answered HTTP ${error.status}${messages.length > 0 ? `: ${messages.join(' ')}` : '.'}`;
}

export async function createSampleItem(deps: SampleDeps, ctx: SettingsContext, request: SampleItemRequest): Promise<SampleItemResponse> {
  const { projectKey } = ctx;
  if (!projectKey) return NO_PROJECT;
  const item = Number.isInteger(request.index) ? SAMPLE_ITEMS[request.index] : undefined;
  if (!item) return fail('Unknown sample work item.');
  if (!/^\d+$/.test(String(request.issueTypeId))) return fail('Unknown work item type.');
  return attempt(deps, `Creating "${item.summary}"`, async (): Promise<SampleItemResponse> => {
    const [me, versions, stored, app] = await Promise.all([
      editor(deps, ctx, projectKey),
      fetchProjectVersions(deps.jira, projectKey),
      deps.policies.getPolicy(projectKey),
      deps.app.getMyself()
    ]);
    if ('ok' in me) return me;
    const version = versions.find((v) => v.id === String(request.versionId));
    if (!version || !isSampleVersionName(version.name)) return fail(`Sample work items go only into a sample version (${SAMPLE_VERSION}).`);
    const { policy } = stored;
    const account = (actor: Actor): string => (actor === 'app' ? (app.accountId ?? '') : me.accountId);
    const writer = (actor: Actor): JiraSampleApi => (actor === 'app' ? deps.app : deps.user);

    const key = await deps.user.createIssue({
      project: { key: projectKey },
      issuetype: { id: String(request.issueTypeId) },
      summary: item.summary,
      description: textToAdf(item.description),
      labels: sampleLabels(item, policy),
      fixVersions: [{ id: version.id }],
      assignee: { accountId: account(item.assignee) }
    });
    for (const step of item.steps) {
      try {
        await deps.sleep(STEP_GAP_MS);
        if (step.kind === 'start' || step.kind === 'finish') {
          const id = pickTransition(await writer(step.by).getTransitions(key), step.kind, policy);
          if (!id) throw new NoTransitionError();
          await writer(step.by).transition(key, id);
        } else if (step.kind === 'approve' || step.kind === 'comment') {
          const text = step.kind === 'approve' ? approvalComment(policy, step.text) : step.text;
          await deps.user.addComment(key, textToAdf(text ?? step.text));
        } else if (step.kind === 'assign') {
          await deps.user.assign(key, account(step.to));
        } else {
          await writer(step.by).editIssue(key, { summary: step.summary, description: textToAdf(step.description) });
        }
      } catch (error) {
        deps.log(`ChangeProof: sample step on ${key} failed`, errorDetail(error));
        return { ok: false, key, error: `${key} was created, but ${describeStep(step, policy.implementationStatuses)} failed: ${reason(error)}` };
      }
    }
    return { ok: true, key };
  });
}
