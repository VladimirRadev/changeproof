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

  it('FAIL: a /wiki/ link that is not Confluence of this site (finding 5, reviewer F3)', () => {
    const r = record({
      descriptionLinks: [
        'https://en.wikipedia.org/wiki/Payment_card',
        'https://other.atlassian.net/wiki/spaces/PAY/pages/1/Risk',
        'https://acme.atlassian.net.evil.example/wiki/spaces/PAY/pages/1/Risk',
        'http://acme.atlassian.net/wiki/spaces/PAY/pages/1/Risk',
        'not a url'
      ],
      remoteLinks: [remoteLink('https://en.wikipedia.org/wiki/Risk', 'Risk')]
    });
    const result = run(checkRiskAssessment, r);
    expect(result.status).toBe('FAIL');
    expect(result.evidence).toBe(
      'No risk assessment: no Confluence page of this site (https://acme.atlassian.net/wiki/...) and no linked "Risk" issue.'
    );
  });

  it('ignores a Confluence page that only mentions the work item', () => {
    const r = record({ remoteLinks: [remoteLink(wikiUrl, 'Team notes', 'mentioned in')] });
    expect(run(checkRiskAssessment, r).status).toBe('FAIL');
    const linked = record({ remoteLinks: [remoteLink(wikiUrl, 'Risk page', 'Wiki Page')] });
    expect(run(checkRiskAssessment, linked).status).toBe('PASS');
  });

  it('restricts pages to the configured risk space', () => {
    const policy = resolvePolicy({ riskSpaceKey: 'RISK' });
    const other = run(checkRiskAssessment, record({ remoteLinks: [remoteLink(wikiUrl)] }), policy);
    expect(other.status).toBe('FAIL');
    expect(other.evidence).toBe(
      'No risk assessment: no Confluence page in space RISK of this site (https://acme.atlassian.net/wiki/...) and no linked "Risk" issue.'
    );
    const inSpace = `${SITE}/wiki/spaces/risk/pages/9/Assessment`;
    expect(run(checkRiskAssessment, record({ remoteLinks: [remoteLink(inSpace)] }), policy).status).toBe('PASS');
    expect(run(checkRiskAssessment, record({ descriptionLinks: [`${SITE}/wiki/display/RISK/Assessment`] }), policy).status).toBe('PASS');
    const tiny = `${SITE}/wiki/x/AbCd`;
    expect(run(checkRiskAssessment, record({ descriptionLinks: [tiny] }), policy).status).toBe('FAIL');
    expect(run(checkRiskAssessment, record({ descriptionLinks: [tiny] })).status).toBe('PASS');
  });

  it('shortens a long page title to 120 characters in the evidence', () => {
    const title = 'R'.repeat(300);
    const result = run(checkRiskAssessment, record({ remoteLinks: [remoteLink(wikiUrl, title)] }));
    expect(result.evidence).toBe(`Risk assessment linked: Confluence page "${'R'.repeat(119)}…".`);
    expect(result.links[0]!.label).toHaveLength(120);
  });

  it('cannot accept a page when the site URL is unknown', () => {
    const r = record({ siteUrl: '', remoteLinks: [remoteLink(wikiUrl)] });
    const result = run(checkRiskAssessment, r);
    expect(result.status).toBe('FAIL');
    expect(result.evidence).toBe('No risk assessment: the site URL is unknown, so no Confluence page can be checked, and no linked "Risk" issue.');
  });

  it('FAIL: no Confluence page and no risk issue', () => {
    const r = record({
      remoteLinks: [remoteLink('https://github.com/acme/pay/pull/42', 'PR #42')],
      issueLinks: [issueLink('Blocks', 'blocks', 'PAY-2', 'Story', 'Done')]
    });
    const result = run(checkRiskAssessment, r);
    expect(result.status).toBe('FAIL');
    expect(result.evidence).toBe('No risk assessment: no Confluence page of this site (https://acme.atlassian.net/wiki/...) and no linked "Risk" issue.');
  });

  it('N/A: a standard change is pre-approved', () => {
    const result = run(checkRiskAssessment, record({ labels: ['Standard-Change'] }));
    expect(result.status).toBe('NA');
    expect(result.evidence).toBe('Standard change (label "standard-change"): pre-assessed, no risk assessment needed.');
  });

  it('uses the configured risk issue types', () => {
    const policy = resolvePolicy({ riskIssueTypes: ['DPIA'] });
    expect(run(checkRiskAssessment, record({ issueLinks: [issueLink('Relates', 'relates to', 'R-1', 'Risk', 'Done')] }), policy).status).toBe(
      'FAIL'
    );
    expect(
      run(checkRiskAssessment, record({ issueLinks: [issueLink('Relates', 'relates to', 'DP-1', 'DPIA', 'Done')] }), policy).status
    ).toBe('PASS');
  });
});
