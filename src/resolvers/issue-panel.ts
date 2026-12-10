/**
 * Issue panel resolver logic, free of Forge imports so it can be tested with fakes:
 * read the policy, build the ChangeRecord as the viewing user, evaluate C1..C7. The site
 * URL comes from Jira (serverInfo), never from the page: C5 trusts it to tell this site's
 * Confluence pages from any other host.
 */
import { evaluateChange } from '../core/evaluate';
import { JiraApiError, type JiraApi, type JiraProjectApi } from '../jira/api';
import { fetchChangeRecord, PageLimitError } from '../jira/fetch';
import { canAdministerProject, fetchCurrentUser, fetchSiteUrl, NOT_ADMIN_ENABLE } from '../jira/project';
import type { PanelResponse } from '../shared/panel-contract';
import type { PolicyReader } from '../storage/policy-store';
import type { ProjectStore } from '../storage/project-store';
import { describeError } from './errors';

export interface PanelDeps {
  jira: JiraApi & JiraProjectApi;
  /** Whether a project administrator enabled ChangeProof for the project. */
  isEnabled: (projectKey: string) => Promise<boolean>;
  getPolicy: PolicyReader;
  /** Current instant as an ISO string. */
  now: () => string;
  log: (message: string, detail?: unknown) => void;
}

export interface PanelRequest {
  issueKey: string | undefined;
  projectKey: string | undefined;
}

function describeFailure(error: unknown): string {
  if (error instanceof JiraApiError) {
    if (error.status === 401 || error.status === 403) return 'You do not have permission to read the history of this work item.';
    if (error.status === 404) return 'This work item was not found, or you cannot see it.';
    if (error.status === 429) return 'Jira is rate-limiting requests right now. Try Refresh in a minute.';
    return `Jira answered HTTP ${error.status} while ChangeProof read this work item. Try Refresh in a moment.`;
  }
  if (error instanceof PageLimitError) return error.message;
  return 'ChangeProof could not evaluate this work item. Try Refresh; if it keeps failing, check the app logs.';
}

export async function loadChangeEvidence(deps: PanelDeps, request: PanelRequest): Promise<PanelResponse> {
  const { issueKey, projectKey } = request;
  if (!issueKey || !projectKey) return { ok: false, error: 'Open this panel on a Jira work item.' };
  try {
    // A project that has not enabled ChangeProof evaluates nothing; Jira is asked only whether the viewer may enable it.
    if (!(await deps.isEnabled(projectKey))) {
      const canEnable = await canAdministerProject(deps.jira, projectKey).catch(() => false);
      return { ok: true, enabled: false, canEnable };
    }
    const [{ policy, source }, record] = await Promise.all([
      deps.getPolicy(projectKey),
      fetchSiteUrl(deps.jira).then((siteUrl) => fetchChangeRecord(deps.jira, issueKey, { siteUrl }))
    ]);
    const evaluation = evaluateChange(record, policy, { asOf: deps.now() });
    return { ok: true, enabled: true, evaluation, policySource: source };
  } catch (error) {
    deps.log(`ChangeProof: evaluating ${issueKey} failed`, error instanceof Error ? `${error.name}: ${error.message}` : error);
    return { ok: false, error: describeFailure(error) };
  }
}

const WHO = 'ChangeProof could not confirm who you are.';

/** The work item's Enable button: project or Jira administrators only, checked as the calling user. */
export async function enableFromWorkItem(
  deps: PanelDeps & { setEnabled: ProjectStore['setEnabled'] },
  request: PanelRequest & { accountId: string | undefined }
): Promise<PanelResponse> {
  const { projectKey, accountId } = request;
  if (!request.issueKey || !projectKey) return { ok: false, error: 'Open this panel on a Jira work item.' };
  if (!accountId) return { ok: false, error: WHO };
  try {
    const [me, admin] = await Promise.all([fetchCurrentUser(deps.jira), canAdministerProject(deps.jira, projectKey)]);
    if (me.accountId !== accountId) return { ok: false, error: WHO };
    if (!admin) return { ok: false, error: NOT_ADMIN_ENABLE };
    await deps.setEnabled(projectKey, true, { by: me, at: deps.now() });
  } catch (error) {
    deps.log(`ChangeProof: enabling ${projectKey} failed`, error instanceof Error ? `${error.name}: ${error.message}` : error);
    return { ok: false, error: describeError(error) };
  }
  return loadChangeEvidence(deps, request);
}
