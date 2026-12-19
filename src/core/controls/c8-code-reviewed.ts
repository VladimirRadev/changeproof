/**
 * C8 Code reviewed by someone else: a pull request linked to the work item (read from
 * Teamwork Graph) has an APPROVED reviewer whose identity differs from the PR author.
 * No linked pull request, or no graph data, is N/A with the reason: an empty graph answer
 * can also mean the graph scopes are not granted, so it never counts as a pass.
 * The findings list every pull request and deployment; their titles and environment names
 * were typed in the code host, so the Rovo version leaves them out.
 */
import type { ControlCheck } from '../context';
import { controlResult, withRedaction } from '../evidence';
import { cap } from '../text';
import { formatUtc } from '../time';
import type { Deployment, PullRequest } from '../types';

const MAX_TITLE = 120;

const independentApprover = (pr: PullRequest) =>
  pr.author ? pr.reviewers.find((r) => r.approvalStatus === 'APPROVED' && r.id !== '' && r.id !== pr.author?.id) : undefined;

function prLine(pr: PullRequest, withTitle: boolean): string {
  const reviewers = pr.reviewers.map((r) => `${r.name} ${r.approvalStatus}`).join(', ') || 'none';
  const title = withTitle && pr.title ? ` "${cap(pr.title, MAX_TITLE)}"` : '';
  return `Pull request ${pr.number}${title} (${pr.status}) by ${pr.author?.name ?? 'an unknown author'}; reviewers: ${reviewers}.`;
}

function deploymentLine(d: Deployment, withName: boolean): string {
  const where = withName && d.environment ? `to ${d.environment} (${d.environmentType})` : `(${d.environmentType})`;
  return `Deployment ${where}: ${d.state}${d.at ? `, ${formatUtc(d.at)}` : ''}.`;
}

export const checkCodeReviewed: ControlCheck = ({ record }) => {
  const code = record.codeActivity;
  if (!code) return controlResult('C8', 'NA', 'Teamwork Graph needs a signed-in user; it was not read here.');
  if (!code.ok) return controlResult('C8', 'NA', `No Teamwork Graph data: ${code.reason}`);

  const { pullRequests, deployments } = code;
  const findings = (named: boolean) => [...pullRequests.map((pr) => prLine(pr, named)), ...deployments.map((d) => deploymentLine(d, named))];
  const userText = [...pullRequests.map((pr) => cap(pr.title, MAX_TITLE)), ...deployments.map((d) => d.environment)].filter((t) => t !== '');
  const links = pullRequests.flatMap((pr) => (pr.url ? [{ label: `Pull request ${pr.number}`, url: pr.url }] : []));

  let status: 'PASS' | 'FAIL' | 'NA';
  let evidence: string;
  const approved = pullRequests.map((pr) => ({ pr, by: independentApprover(pr) })).find((a) => a.by);
  if (pullRequests.length === 0) {
    status = 'NA';
    evidence = 'Teamwork Graph shows no pull request linked to this work item (or the graph scopes are not granted).';
  } else if (approved?.by) {
    status = 'PASS';
    evidence = `Pull request ${approved.pr.number} was approved by ${approved.by.name}, who is not its author ${approved.pr.author?.name}.`;
  } else {
    status = 'FAIL';
    const n = pullRequests.length;
    evidence = `No linked pull request was approved by someone other than its author (${n} pull ${n === 1 ? 'request' : 'requests'} checked).`;
  }
  const result = controlResult('C8', status, evidence, findings(true), links);
  return withRedaction(result, { evidence, findings: findings(false) }, userText);
};
