import { describe, expect, it } from 'vitest';
import { checkRiskAssessment } from '../../../src/core/controls/c5-risk-assessment';
import { resolvePolicy } from '../../../src/core/policy';
import { issueLink, record, remoteLink, SITE } from '../../helpers/records';
import { run } from '../../helpers/run-control';

const wikiUrl = `${SITE}/wiki/spaces/PAY/pages/123/Risk+assessment`;

describe('C5 risk assessment linked', () => {
  it('PASS: a remote link to a Confluence page', () => {
    const result = run(checkRiskAssessment, record({ remoteLinks: [remoteLink(wikiUrl, 'Risk assessment PAY-1')] }));
    expect(result).toMatchObject({ id: 'C5', title: 'Risk assessment linked', status: 'PASS' });
    expect(result.evidence).toBe('Risk assessment linked: Confluence page "Risk assessment PAY-1".');
    expect(result.links).toEqual([{ label: 'Risk assessment PAY-1', url: wikiUrl }]);
  });

  it('PASS: a Confluence link inside the description', () => {
    const result = run(
      checkRiskAssessment,
      record({ descriptionLinks: ['https://example.com/spec', `${wikiUrl}?focus=1`] })
    );
    expect(result.status).toBe('PASS');
    expect(result.evidence).toBe('Risk assessment linked: Confluence page in the description.');
    expect(result.links).toEqual([{ label: 'Risk page (description)', url: `${wikiUrl}?focus=1` }]);
  });

  it('PASS: a linked issue of the risk type that is done', () => {
    const result = run(checkRiskAssessment, record({ issueLinks: [issueLink('Relates', 'relates to', 'RISK-7', 'risk', 'Done')] }));
    expect(result.status).toBe('PASS');
    expect(result.evidence).toBe('Risk assessment linked: RISK-7 (risk, Done).');
    expect(result.links).toEqual([{ label: 'RISK-7', url: `${SITE}/browse/RISK-7` }]);
  });

  it('WARN: the only risk assessment is a linked risk issue that is not done', () => {
    const result = run(checkRiskAssessment, record({ issueLinks: [issueLink('Relates', 'relates to', 'RISK-8', 'Risk', 'In Progress')] }));
    expect(result.status).toBe('WARN');
    expect(result.evidence).toBe('Risk assessment RISK-8 is linked but not complete (status "In Progress").');
  });

  it('FAIL: no Confluence page and no risk issue', () => {
    const r = record({
      remoteLinks: [remoteLink('https://github.com/acme/pay/pull/42', 'PR #42')],
      issueLinks: [issueLink('Blocks', 'blocks', 'PAY-2', 'Story', 'Done')]
    });
    const result = run(checkRiskAssessment, r);
    expect(result.status).toBe('FAIL');
    expect(result.evidence).toBe('No risk assessment: no Confluence page (URL containing "/wiki/") and no linked "Risk" issue.');
  });

  it('N/A: a standard change is pre-approved', () => {
    const result = run(checkRiskAssessment, record({ labels: ['Standard-Change'] }));
    expect(result.status).toBe('NA');
    expect(result.evidence).toBe('Standard change (label "standard-change"): pre-assessed, no risk assessment needed.');
  });

  it('uses the configured URL pattern and risk issue types', () => {
    const policy = resolvePolicy({ riskUrlPattern: 'sharepoint.com/risk', riskIssueTypes: ['DPIA'] });
    expect(run(checkRiskAssessment, record({ remoteLinks: [remoteLink(wikiUrl)] }), policy).status).toBe('FAIL');
    expect(
      run(checkRiskAssessment, record({ remoteLinks: [remoteLink('https://acme.sharepoint.com/risk/12')] }), policy).status
    ).toBe('PASS');
    expect(
      run(checkRiskAssessment, record({ issueLinks: [issueLink('Relates', 'relates to', 'DP-1', 'DPIA', 'Done')] }), policy).status
    ).toBe('PASS');
  });
});
