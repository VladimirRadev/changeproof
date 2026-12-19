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

// `first` is capped at 25 by the API; pageInfo tells when more pull requests are linked.
export const CODE_ACTIVITY_QUERY = `query ${OPERATION}($id: ID!) {
  prs: jiraWorkItemLinkedExternalPullRequests(id: $id, first: 25) {
    pageInfo { hasNextPage }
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

// Fixed reasons only: a raw graph error message may carry text typed on the code host.
const TEMPORARY = 'Teamwork Graph is temporarily unavailable.';
const INCOMPLETE = 'Teamwork Graph returned an incomplete list of pull requests.';
const MORE = 'Teamwork Graph links more than 25 pull requests; only the first 25 were read.';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The pull requests and deployments Teamwork Graph links to the work item, as the calling user may see them;
 * never throws. `attempts` > 1 retries the graph's "temporarily unavailable" answer (one work item only:
 * release reads ask once per item, inside the HTTP retry of the client).
 */
export async function readCodeActivity(
  request: TwgRequest,
  cloudId: string | undefined,
  issueId: string,
  attempts = 1,
  sleep: (ms: number) => Promise<void> = wait
): Promise<CodeActivity> {
  let result = await readOnce(request, cloudId, issueId);
  for (let attempt = 1; attempt < attempts && !result.ok && result.reason === TEMPORARY; attempt++) {
    await sleep(400 * attempt);
    result = await readOnce(request, cloudId, issueId);
  }
  return result;
}

async function readOnce(request: TwgRequest, cloudId: string | undefined, issueId: string): Promise<CodeActivity> {
  if (!cloudId || !issueId) return { ok: false, reason: 'The Jira site or work item id is unknown.' };
  try {
    const response = await request(CODE_ACTIVITY_QUERY, { id: issueAri(cloudId, issueId) }, OPERATION, {
      'X-Query-Context': `ari:cloud:platform::site/${cloudId}`
    });
    if (!response.ok) return { ok: false, reason: `Teamwork Graph answered HTTP ${response.status}.` };
    const body = obj(await response.json());
    const errors = Array.isArray(body?.errors) ? (body.errors as unknown[]) : [];
    const data = obj(body?.data);
    // A partial answer keeps what arrived: only missing pull requests fail the read; missing deployments are blank.
    if (errors.length > 0 && !obj(data?.prs)) {
      const temporary = errors.some((e) => /temporarily unavailable/i.test(str(obj(e)?.message)));
      return { ok: false, reason: temporary ? TEMPORARY : 'Teamwork Graph answered with an error.' };
    }
    const prs = obj(data?.prs);
    const edges = Array.isArray(prs?.edges) ? (prs.edges as unknown[]) : [];
    // A failed pull request comes back as a null node with an error; only errors on deployments leave the list whole.
    const failed =
      errors.some((e) => (obj(e)?.path as unknown[] | undefined)?.[0] !== 'deps') || edges.some((e) => obj(obj(e)?.node) === null);
    const more = obj(prs?.pageInfo)?.hasNextPage === true;
    return {
      ok: true,
      pullRequests: nodes(prs).map(pullRequest),
      deployments: nodes(data?.deps).map(deployment),
      ...(failed ? { pullRequestsIncomplete: INCOMPLETE } : more ? { pullRequestsIncomplete: MORE } : {})
    };
  } catch {
    return { ok: false, reason: 'Teamwork Graph could not be read.' };
  }
}
