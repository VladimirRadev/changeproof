/**
 * Teamwork Graph client, free of Forge imports: one GraphQL request with the two curated
 * queries for a work item (linked pull requests and linked deployments), mapped to plain
 * objects. It never throws: GraphQL errors, an HTTP error or a failed call become
 * `{ ok: false, reason }`, so the panel still shows C1..C7. The Forge binding
 * (`api.asUser().requestTeamworkGraph`) lives in `src/jira/forge-client.ts`.
 *
 * Found on a live site (19 Dec 2026): the operation must be named `<company>_<operation>`,
 * the request needs `X-Query-Context: ari:cloud:platform::site/<cloudId>`, and `id` is the
 * work item ARI (the issue key is rejected).
 */
import type { CodeActivity, CodePerson, Deployment, PullRequest } from '../core/types';

export type TwgRequest = (
  query: string,
  variables: Record<string, unknown>,
  operationName: string,
  headers: Record<string, string>
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export const issueAri = (cloudId: string, issueId: string): string => `ari:cloud:jira:${cloudId}:issue/${issueId}`;

const OPERATION = 'changeproof_codeActivity';

// `first` is capped at 25 by the API; a work item with more links is read in part.
export const CODE_ACTIVITY_QUERY = `query ${OPERATION}($id: ID!) {
  prs: jiraWorkItemLinkedExternalPullRequests(id: $id, first: 25) {
    edges { node { ... on ExternalPullRequest {
      displayId title status url
      author { id name }
      reviewers { approvalStatus user { id name } }
    } } }
  }
  deps: jiraWorkItemLinkedExternalDeployments(id: $id, first: 25) {
    edges { node { ... on ExternalDeployment {
      state url lastUpdatedAt
      environment { displayName type }
    } } }
  }
}`;

type Raw = Record<string, unknown> | null | undefined;
const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const obj = (value: unknown): Raw => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null);
const nodes = (connection: unknown): Raw[] =>
  Array.isArray(obj(connection)?.edges)
    ? (obj(connection)!.edges as unknown[])
        .map((e) => obj(obj(e)?.node))
        // A node of another union member comes back as {}.
        .filter((n) => n && Object.keys(n).length > 0)
    : [];
const person = (value: unknown): CodePerson | null => {
  const raw = obj(value);
  return raw ? { id: str(raw.id), name: str(raw.name) || 'an unknown user' } : null;
};

function pullRequest(node: Raw): PullRequest {
  return {
    number: str(node?.displayId),
    title: str(node?.title),
    status: str(node?.status) || 'UNKNOWN',
    url: str(node?.url) || null,
    author: person(node?.author),
    reviewers: (Array.isArray(node?.reviewers) ? (node.reviewers as unknown[]) : []).map((r) => ({
      ...(person(obj(r)?.user) ?? { id: '', name: 'an unknown user' }),
      approvalStatus: str(obj(r)?.approvalStatus) || 'UNKNOWN'
    }))
  };
}

function deployment(node: Raw): Deployment {
  const environment = obj(node?.environment);
  return {
    environment: str(environment?.displayName),
    environmentType: str(environment?.type) || 'UNMAPPED',
    state: str(node?.state) || 'UNKNOWN',
    at: str(node?.lastUpdatedAt) || null,
    url: str(node?.url) || null
  };
}

const MAX_REASON = 200;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The pull requests and deployments Teamwork Graph links to the work item, as the calling user may see them; never throws. */
export async function readCodeActivity(
  request: TwgRequest,
  cloudId: string | undefined,
  issueId: string,
  sleep: (ms: number) => Promise<void> = wait
): Promise<CodeActivity> {
  // Teamwork Graph sometimes answers "Permission checks are temporarily unavailable. Please retry after a short delay."
  let result = await readOnce(request, cloudId, issueId);
  for (let attempt = 1; attempt < 3 && !result.ok && /temporarily unavailable/i.test(result.reason); attempt++) {
    await sleep(400 * attempt);
    result = await readOnce(request, cloudId, issueId);
  }
  return result;
}

async function readOnce(request: TwgRequest, cloudId: string | undefined, issueId: string): Promise<CodeActivity> {
  if (!cloudId || !issueId) return { ok: false, reason: 'the Jira site or work item id is unknown.' };
  try {
    const response = await request(CODE_ACTIVITY_QUERY, { id: issueAri(cloudId, issueId) }, OPERATION, {
      'X-Query-Context': `ari:cloud:platform::site/${cloudId}`
    });
    if (!response.ok) return { ok: false, reason: `Teamwork Graph answered HTTP ${response.status}.` };
    const body = obj(await response.json());
    const errors = Array.isArray(body?.errors) ? (body.errors as unknown[]) : [];
    if (errors.length > 0) {
      const message = str(obj(errors[0])?.message).slice(0, MAX_REASON) || 'unknown error';
      return { ok: false, reason: `Teamwork Graph answered with an error: ${message}` };
    }
    const data = obj(body?.data);
    return { ok: true, pullRequests: nodes(data?.prs).map(pullRequest), deployments: nodes(data?.deps).map(deployment) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, reason: `Teamwork Graph could not be read: ${message.slice(0, MAX_REASON)}` };
  }
}
