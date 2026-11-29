/**
 * C5 Risk assessment linked: a remote link or a description link to a Confluence page of
 * this Jira site (`<site>/wiki/...`, optionally only in the policy's risk space), or a
 * linked issue of a risk type. A link to any other host never counts, and neither does a
 * page that only mentions the work item (remote link relationship "mentioned in"). A
 * linked risk issue that is not done yet only warns. Standard changes are pre-assessed,
 * so the control does not apply to them, when their label counts (see labels.ts).
 */
import type { ControlCheck } from '../context';
import { browseUrl, controlResult, withRedaction } from '../evidence';
import { isDoneStatus } from '../history';
import { labelStatus, withoutLateLabel } from '../labels';
import { cap, inNames, joinOr, sameName } from '../text';
import type { ControlResult } from '../types';

const MAX_TITLE = 120;
const SPACE_PATH = /^\/wiki\/(?:spaces|display)\/([^/]+)/i;

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/** True when `url` is a Confluence page of the site `siteOrigin`, in `spaceKey` when one is given. */
function isConfluencePage(url: string, siteOrigin: string, spaceKey: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.origin !== siteOrigin || !parsed.pathname.startsWith('/wiki/')) return false;
  if (spaceKey === '') return true;
  const space = SPACE_PATH.exec(parsed.pathname)?.[1];
  return space !== undefined && sameName(decodeURIComponent(space), spaceKey);
}

export const checkRiskAssessment: ControlCheck = (context) => {
  const { policy } = context;
  const standard = labelStatus(context, policy.standardChangeLabel);
  if (standard === 'counts') {
    return controlResult(
      'C5',
      'NA',
      `Standard change (label "${policy.standardChangeLabel}"): pre-assessed, no risk assessment needed.`
    );
  }
  const result = riskEvidence(context);
  return standard === 'absent' ? result : withoutLateLabel('C5', standard, 'it does not waive the risk assessment', result);
};

function riskEvidence({ record, policy }: Parameters<ControlCheck>[0]): ControlResult {
  const site = originOf(record.siteUrl);
  const spaceKey = policy.riskSpaceKey.trim();
  const isPage = (url: string): boolean => site !== null && isConfluencePage(url, site, spaceKey);

  const remote = record.remoteLinks.find((l) => !sameName(l.relationship, 'mentioned in') && isPage(l.url));
  if (remote) {
    const label = cap(remote.title || 'Risk page', MAX_TITLE);
    const result = controlResult('C5', 'PASS', `Risk assessment linked: Confluence page "${label}".`, [], [{ label, url: remote.url }]);
    return withRedaction(result, { evidence: 'Risk assessment linked: a Confluence page of this site (title in untrustedText).', findings: [] }, [label]);
  }

  const inDescription = record.descriptionLinks.find(isPage);
  if (inDescription) {
    return controlResult('C5', 'PASS', 'Risk assessment linked: Confluence page in the description.', [], [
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

  const noPage = site
    ? `no Confluence page${spaceKey ? ` in space ${spaceKey}` : ''} of this site (${site}/wiki/...)`
    : 'the site URL is unknown, so no Confluence page can be checked,';
  const noIssue = policy.riskIssueTypes.length > 0 ? ` and no linked ${joinOr(policy.riskIssueTypes)} issue` : '';
  return controlResult('C5', 'FAIL', `No risk assessment: ${noPage}${noIssue}.`);
}
