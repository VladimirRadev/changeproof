/**
 * C6 Test evidence: a done issue linked as a test (link type, relation or issue type
 * contains the test keyword at a word start), the `tested` label when it counts (set at
 * creation or before the approval, see labels.ts), or an attachment named like a test
 * report. A linked test that is not done yet only warns, and so does a tested label added
 * after the approval when nothing else shows a test.
 */
import type { ControlCheck } from '../context';
import { browseUrl, controlResult, withRedaction } from '../evidence';
import { isDoneStatus } from '../history';
import { labelStatus, withoutLateLabel } from '../labels';
import { cap, hasWord } from '../text';
import type { ControlResult } from '../types';

const MAX_FILENAME = 100;

export const checkTestEvidence: ControlCheck = (context) => {
  const { record, policy } = context;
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

  const tested = labelStatus(context, policy.testedLabel);
  if (tested === 'counts') {
    return controlResult('C6', 'PASS', `Test evidence: label "${policy.testedLabel}".`);
  }

  const result = otherEvidence(context, testLinks);
  return tested === 'absent' ? result : withoutLateLabel('C6', tested, 'it is no test evidence', result);
};

function otherEvidence({ record, policy }: Parameters<ControlCheck>[0], testLinks: typeof record.issueLinks): ControlResult {
  const report = record.attachments.find((a) => hasWord(a.filename, policy.testKeyword));
  if (report) {
    const name = cap(report.filename, MAX_FILENAME);
    const result = controlResult('C6', 'PASS', `Test evidence: attachment "${name}".`);
    return withRedaction(result, { evidence: 'Test evidence: an attachment named like a test report (file name in untrustedText).', findings: [] }, [name]);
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
}
