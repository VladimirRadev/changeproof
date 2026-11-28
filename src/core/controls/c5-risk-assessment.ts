/**
 * C5 Risk assessment linked: a remote link or a description link to a page whose URL
 * contains the risk pattern (default `/wiki/`, i.e. Confluence), or a linked issue of a
 * risk type. A linked risk issue that is not done yet only warns. Standard changes are
 * pre-assessed, so the control does not apply to them.
 */
import type { ControlCheck } from '../context';
import { browseUrl, controlResult } from '../evidence';
import { isDoneStatus } from '../history';
import { hasLabel, inNames, joinOr } from '../text';

const pageWord = (url: string): string => (/\/wiki\//i.test(url) ? 'Confluence page' : 'page');

export const checkRiskAssessment: ControlCheck = ({ record, policy }) => {
  if (hasLabel(record.labels, policy.standardChangeLabel)) {
    return controlResult(
      'C5',
      'NA',
      `Standard change (label "${policy.standardChangeLabel}"): pre-assessed, no risk assessment needed.`
    );
  }

  const pattern = policy.riskUrlPattern.trim().toLowerCase();
  const matches = (url: string): boolean => pattern !== '' && url.toLowerCase().includes(pattern);

  const remote = record.remoteLinks.find((l) => matches(l.url));
  if (remote) {
    const label = remote.title || 'Risk page';
    return controlResult('C5', 'PASS', `Risk assessment linked: ${pageWord(remote.url)} "${label}".`, [], [
      { label, url: remote.url }
    ]);
  }

  const inDescription = record.descriptionLinks.find(matches);
  if (inDescription) {
    return controlResult('C5', 'PASS', `Risk assessment linked: ${pageWord(inDescription)} in the description.`, [], [
      { label: 'Risk page (description)', url: inDescription }
    ]);
  }

  const riskIssues = record.issueLinks.filter((l) => inNames(l.issue.issueType, policy.riskIssueTypes));
  const done = riskIssues.find((l) => isDoneStatus(l.issue.status, l.issue.statusCategory, policy));
  if (done) {
    const { key, issueType, status } = done.issue;
    return controlResult('C5', 'PASS', `Risk assessment linked: ${key} (${issueType}, ${status}).`, [], [
      { label: key, url: browseUrl(record, key) }
    ]);
  }
  const open = riskIssues[0];
  if (open) {
    const { key, status } = open.issue;
    return controlResult('C5', 'WARN', `Risk assessment ${key} is linked but not complete (status "${status}").`, [], [
      { label: key, url: browseUrl(record, key) }
    ]);
  }

  return controlResult(
    'C5',
    'FAIL',
    `No risk assessment: no ${pageWord(pattern)} (URL containing "${policy.riskUrlPattern}") and no linked ` +
      `${joinOr(policy.riskIssueTypes)} issue.`
  );
};
