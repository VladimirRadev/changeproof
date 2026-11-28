/**
 * C6 Test evidence: a done issue linked as a test (link type, relation or issue type
 * contains the test keyword at a word start), the `tested` label, or an attachment
 * named like a test report. A linked test that is not done yet only warns.
 */
import type { ControlCheck } from '../context';
import { browseUrl, controlResult } from '../evidence';
import { isDoneStatus } from '../history';
import { hasLabel, hasWord } from '../text';

export const checkTestEvidence: ControlCheck = ({ record, policy }) => {
  const keyword = policy.testKeyword;
  const testLinks = record.issueLinks.filter(
    (l) => hasWord(l.type, keyword) || hasWord(l.relation, keyword) || hasWord(l.issue.issueType, keyword)
  );

  const done = testLinks.find((l) => isDoneStatus(l.issue.status, l.issue.statusCategory, policy));
  if (done) {
    const { key, status } = done.issue;
    return controlResult('C6', 'PASS', `Test evidence: ${key} (${done.relation}, ${status}).`, [], [
      { label: key, url: browseUrl(record, key) }
    ]);
  }

  if (hasLabel(record.labels, policy.testedLabel)) {
    return controlResult('C6', 'PASS', `Test evidence: label "${policy.testedLabel}".`);
  }

  const report = record.attachments.find((a) => hasWord(a.filename, keyword));
  if (report) {
    return controlResult('C6', 'PASS', `Test evidence: attachment "${report.filename}".`);
  }

  const pending = testLinks[0];
  if (pending) {
    const { key, status } = pending.issue;
    return controlResult('C6', 'WARN', `Test ${key} is linked but not done (status "${status}").`, [], [
      { label: key, url: browseUrl(record, key) }
    ]);
  }

  return controlResult(
    'C6',
    'FAIL',
    `No test evidence: no done issue linked as a test, no label "${policy.testedLabel}" and no attachment named like a test.`
  );
};
