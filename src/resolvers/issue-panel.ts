/**
 * Issue panel resolver logic, free of Forge imports so it can be tested with fakes:
 * read the policy, build the ChangeRecord as the viewing user, evaluate C1..C7.
 */
import { evaluateChange } from '../core/evaluate';
import { JiraApiError, type JiraApi } from '../jira/api';
import { fetchChangeRecord } from '../jira/fetch';
import type { PanelResponse } from '../shared/panel-contract';
import type { PolicyReader } from '../storage/policy-store';

export interface PanelDeps {
  jira: JiraApi;
  getPolicy: PolicyReader;
  /** Current instant as an ISO string. */
  now: () => string;
  log: (message: string, detail?: unknown) => void;
}

export interface PanelRequest {
  issueKey: string | undefined;
  projectKey: string | undefined;
  siteUrl: string;
}

/** The https origin of a site URL sent by the frontend, or '' (links then stay relative). */
export function safeSiteUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.origin : '';
  } catch {
    return '';
  }
}

function describeFailure(error: unknown): string {
  if (error instanceof JiraApiError) {
    if (error.status === 401 || error.status === 403) return 'You do not have permission to read the history of this work item.';
    if (error.status === 404) return 'This work item was not found, or you cannot see it.';
    return `Jira answered HTTP ${error.status} while ChangeProof read this work item. Try Refresh in a moment.`;
  }
  return 'ChangeProof could not evaluate this work item. Try Refresh; if it keeps failing, check the app logs.';
}

export async function loadChangeEvidence(deps: PanelDeps, request: PanelRequest): Promise<PanelResponse> {
  const { issueKey, projectKey } = request;
  if (!issueKey || !projectKey) return { ok: false, error: 'Open this panel on a Jira work item.' };
  try {
    const [{ policy, source }, record] = await Promise.all([
      deps.getPolicy(projectKey),
      fetchChangeRecord(deps.jira, issueKey, { siteUrl: request.siteUrl })
    ]);
    const evaluation = evaluateChange(record, policy, { asOf: deps.now() });
    return { ok: true, evaluation, policySource: source };
  } catch (error) {
    deps.log(`ChangeProof: evaluating ${issueKey} failed`, error instanceof Error ? `${error.name}: ${error.message}` : error);
    return { ok: false, error: describeFailure(error) };
  }
}
