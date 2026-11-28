import { describe, expect, it } from 'vitest';
import { checkTestEvidence } from '../../../src/core/controls/c6-test-evidence';
import { resolvePolicy } from '../../../src/core/policy';
import { attachment, issueLink, record, SITE } from '../../helpers/records';
import { run } from '../../helpers/run-control';

describe('C6 test evidence', () => {
  it('PASS: a done issue linked through a test link type', () => {
    const result = run(checkTestEvidence, record({ issueLinks: [issueLink('Test', 'is tested by', 'QA-12', 'Task', 'Done')] }));
    expect(result).toMatchObject({ id: 'C6', title: 'Test evidence', status: 'PASS' });
    expect(result.evidence).toBe('Test evidence: QA-12 (is tested by, Done).');
    expect(result.links).toEqual([{ label: 'QA-12', url: `${SITE}/browse/QA-12` }]);
  });

  it('PASS: a done linked issue whose type is a test type', () => {
    const result = run(checkTestEvidence, record({ issueLinks: [issueLink('Relates', 'relates to', 'QA-13', 'Test Execution', 'Closed')] }));
    expect(result.status).toBe('PASS');
  });

  it('PASS: the tested label', () => {
    const result = run(checkTestEvidence, record({ labels: ['pci', 'Tested'] }));
    expect(result.status).toBe('PASS');
    expect(result.evidence).toBe('Test evidence: label "tested".');
  });

  it('PASS: an attachment named like a test report', () => {
    const result = run(checkTestEvidence, record({ attachments: [attachment('latest-build.zip'), attachment('unit-tests.xml')] }));
    expect(result.status).toBe('PASS');
    expect(result.evidence).toBe('Test evidence: attachment "unit-tests.xml".');
  });

  it('WARN: a test is linked but not done', () => {
    const result = run(checkTestEvidence, record({ issueLinks: [issueLink('Test', 'is tested by', 'QA-14', 'Test', 'In Progress')] }));
    expect(result.status).toBe('WARN');
    expect(result.evidence).toBe('Test QA-14 is linked but not done (status "In Progress").');
  });

  it('FAIL: no test link, label or attachment ("latest" is not a test)', () => {
    const r = record({
      attachments: [attachment('latest-build.zip')],
      issueLinks: [issueLink('Blocks', 'blocks', 'PAY-3', 'Story', 'Done')]
    });
    const result = run(checkTestEvidence, r);
    expect(result.status).toBe('FAIL');
    expect(result.evidence).toBe(
      'No test evidence: no done issue linked as a test, no label "tested" and no attachment named like a test.'
    );
  });

  it('uses the configured keyword and label', () => {
    const policy = resolvePolicy({ testKeyword: 'qa', testedLabel: 'qa-passed' });
    expect(run(checkTestEvidence, record({ labels: ['tested'] }), policy).status).toBe('FAIL');
    expect(run(checkTestEvidence, record({ labels: ['qa-passed'] }), policy).status).toBe('PASS');
    expect(run(checkTestEvidence, record({ attachments: [attachment('QA_report.pdf')] }), policy).status).toBe('PASS');
  });
});
