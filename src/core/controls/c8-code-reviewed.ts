/**
 * C8 Code reviewed by someone else (supplementary: never part of the audit-ready verdict, a sealed
 * pack, its fingerprint, drift or export). Read from Teamwork Graph: every linked pull request that
 * is not declined needs an APPROVED reviewer whose identity differs from the PR author's.
 * No such pull request, or no graph data, is N/A: an empty graph answer can also mean the graph
 * scopes are not granted, so it never counts as a pass. An unknown author can never pass.
 * Names, PR ids and titles were typed on the code host, so the Rovo version holds counts only.
 */
import type { ControlContext } from '../context';
import { controlResult } from '../evidence';
import type { ControlResult, PullRequest } from '../types';

const NEXT_STEP = 'Ask someone other than the author to review and approve the linked pull request.';

const independentApprover = (pr: PullRequest) =>
  pr.author?.id ? pr.reviewers.find((r) => r.approvalStatus === 'APPROVED' && r.id !== '' && r.id !== pr.author?.id) : undefined;

const prs = (n: number) => `${n} linked pull ${n === 1 ? 'request' : 'requests'}`;

function gapLine(pr: PullRequest): string {
  return pr.author?.id
    ? `Pull request ${pr.number} by ${pr.author.name}: no approval from someone other than its author.`
    : `Pull request ${pr.number}: its author is unknown, so an independent approval cannot be shown.`;
}

export function checkCodeReviewed({ record }: ControlContext): ControlResult<'C8'> {
  const code = record.codeActivity;
  if (!code) return controlResult('C8', 'NA', 'Teamwork Graph needs a signed-in user; it was not read here.');
  if (!code.ok) return controlResult('C8', 'NA', `No Teamwork Graph data: ${code.reason}`);
  if (code.pullRequestsIncomplete) return controlResult('C8', 'NA', `No complete Teamwork Graph data: ${code.pullRequestsIncomplete}`);

  const open = code.pullRequests.filter((pr) => pr.status !== 'DECLINED');
  if (open.length === 0) {
    return controlResult('C8', 'NA', 'Teamwork Graph shows no linked pull request that is not declined (or the graph scopes are not granted).');
  }
  const links = open.flatMap((pr) => (pr.url?.startsWith('https://') ? [{ label: `Pull request ${pr.number}`, url: pr.url }] : []));
  const gaps = open.filter((pr) => !independentApprover(pr));
  const first = gaps[0];
  if (!first) {
    const [head] = open;
    const all = open.length > 1 ? ` All ${prs(open.length)} have such an approval.` : '';
    const evidence = `Pull request ${head?.number} was approved by ${independentApprover(head!)?.name}, who is not its author ${head?.author?.name}.${all}`;
    return {
      ...controlResult('C8', 'PASS', evidence, [], links),
      redacted: { evidence: `${prs(open.length)}; each was approved by someone other than its author.`, findings: [] }
    };
  }
  const evidence = `Pull request ${first.number} has no approval from someone other than its author (${prs(open.length)} checked).`;
  return {
    ...controlResult('C8', 'FAIL', evidence, gaps.map(gapLine), links),
    redacted: {
      evidence: `${prs(open.length)}; ${gaps.length} ${gaps.length === 1 ? 'has' : 'have'} no approval from someone other than its author.`,
      findings: []
    },
    nextStep: NEXT_STEP
  };
}
