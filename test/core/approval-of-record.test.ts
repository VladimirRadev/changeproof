/**
 * Regression tests for the approval model: which comments are approvals, which approval
 * is the approval of record, and that C2, C3, C4 and C7 all judge that same approval.
 */
import { describe, expect, it } from 'vitest';
import { analyzeApprovals, findApprovals } from '../../src/core/approvals';
import { evaluateChange } from '../../src/core/evaluate';
import { DEFAULT_POLICY } from '../../src/core/policy';
import type { ChangeEvaluation, ChangeRecord, IssueComment } from '../../src/core/types';
import { alice, AS_OF, auditReadyRecord, bob, carol, comment, issueLink, record, remoteLink, SITE, transition, version } from '../helpers/records';

const statuses = (e: ChangeEvaluation) => Object.fromEntries(e.controls.map((c) => [c.id, c.status]));
const evaluate = (r: ChangeRecord) => evaluateChange(r, DEFAULT_POLICY, { asOf: AS_OF });
const goodLinks = {
  remoteLinks: [remoteLink(`${SITE}/wiki/spaces/PAY/pages/1/Risk`)],
  issueLinks: [issueLink('Test', 'is tested by', 'PAY-90', 'Test', 'Done')]
};
const commentsOf = (...bodies: string[]): IssueComment[] => bodies.map((b) => comment('2026-11-05T10:00:00.000Z', carol, b));

describe('approval comments (finding 4)', () => {
  it('does not count "/approve" inside a sentence', () => {
    const r = record({ comments: commentsOf('QA done. Waiting for Bob to /approve before release.') });
    expect(findApprovals(r, DEFAULT_POLICY)).toEqual([]);
  });

  it('counts "/approve" only as a standalone command line', () => {
    const r = record({ comments: commentsOf('Looks good to me.\n/approve') });
    expect(findApprovals(r, DEFAULT_POLICY).map((a) => a.detail)).toEqual(['/approve']);
  });

  it('does not count a question that starts with "Approved"', () => {
    const r = record({ comments: commentsOf('Approved? Not yet - risk review is still open.', 'LGTM?') });
    expect(findApprovals(r, DEFAULT_POLICY)).toEqual([]);
  });

  it('does not count "not approved"', () => {
    const r = record({ comments: commentsOf('Approved status: not approved yet, risk is open') });
    expect(findApprovals(r, DEFAULT_POLICY)).toEqual([]);
  });

  it('counts "LGTM" as an approval statement by default', () => {
    const r = record({ comments: commentsOf('LGTM, ship it') });
    expect(findApprovals(r, DEFAULT_POLICY).map((a) => a.detail)).toEqual(['LGTM, ship it']);
  });

  it('ignores approval words inside quoted text', () => {
    const r = record({
      comments: commentsOf('{quote}Approved{quote}\nThanks, I will look at it next week.', '> Approved\nWho wrote this?', '> /approve\nno')
    });
    expect(findApprovals(r, DEFAULT_POLICY)).toEqual([]);
  });

  it('reads the reply below a quote', () => {
    const r = record({ comments: commentsOf('> Can you approve the payouts change?\nApproved. Design reviewed.') });
    expect(findApprovals(r, DEFAULT_POLICY).map((a) => a.detail)).toEqual(['Approved. Design reviewed.']);
  });
});

describe('approval comments edited by someone else (finding 14)', () => {
  const edited = (updateAuthor: typeof alice): IssueComment => ({
    ...comment('2026-11-05T10:00:00.000Z', bob, 'Approved', '2026-11-07T09:00:00.000Z'),
    updateAuthor
  });

  it('is not an approval and is reported as edited by that person', () => {
    const analysis = analyzeApprovals(record({ comments: [edited(carol)] }), DEFAULT_POLICY);
    expect(analysis.valid).toEqual([]);
    expect(analysis.rejected).toEqual([expect.objectContaining({ reason: 'edited-by-other', editedBy: carol })]);
  });

  it('still counts a comment its own author edited, dated at the edit', () => {
    const analysis = analyzeApprovals(record({ comments: [edited(bob)] }), DEFAULT_POLICY);
    expect(analysis.effective?.at).toBe('2026-11-07T09:00:00.000Z');
  });

  it('makes C1 warn with the name of the editor', () => {
    const e = evaluate(auditReadyRecord({ history: [], comments: [edited(carol)] }));
    const c1 = e.controls.find((c) => c.id === 'C1')!;
    expect(c1.status).toBe('WARN');
    expect(c1.findings.join(' ')).toContain('edited by Carol Coder on 2026-11-07 09:00 UTC');
  });

  it('makes C1 warn even next to a valid approval, which stays the approval of record', () => {
    const e = evaluate(auditReadyRecord({ comments: [edited(carol)] }));
    const c1 = e.controls.find((c) => c.id === 'C1')!;
    expect(c1.status).toBe('WARN');
    expect(c1.evidence).toContain('Approved by Bob Approver on 2026-11-05 10:00 UTC (moved to "Approved"), but an approval comment was edited');
    expect(e.approval?.source).toBe('transition');
  });
});

describe('approval of record (findings 1 and 2)', () => {
  it('is the earliest independent approval; a later approval never changes C3 (reviewer F5)', () => {
    const late = comment('2026-11-25T10:00:00.000Z', carol, 'Approved retrospectively for the audit file');
    const e = evaluate(auditReadyRecord({ comments: [late] }));
    expect(e.verdict).toBe('AUDIT_READY');
    expect(e.approval?.by).toEqual(bob);
  });

  it('skips a self-approval for a later independent one, and C7 judges that same approval (reviewer F1)', () => {
    const r = record({
      status: 'Done',
      statusCategory: 'done',
      labels: ['emergency-change'],
      ...goodLinks,
      history: [
        transition('2026-11-02T08:00:00.000Z', alice, 'To Do', 'In Progress'),
        transition('2026-11-02T09:00:00.000Z', alice, 'In Progress', 'Approved'),
        transition('2026-11-02T10:00:00.000Z', alice, 'Approved', 'Done')
      ],
      comments: [comment('2026-11-20T10:00:00.000Z', bob, 'Approved after the fact')]
    });
    const e = evaluate(r);
    expect(e.approval?.by).toEqual(bob);
    expect(statuses(e)).toMatchObject({ C1: 'PASS', C2: 'PASS', C7: 'FAIL' });
    expect(e.controls.find((c) => c.id === 'C7')!.evidence).toContain('approved too late: Bob Approver on 2026-11-20 10:00 UTC');
    expect(e.verdict).toBe('NOT_READY');
  });

  it('falls back to the earliest valid approval when none is independent, and C2 fails', () => {
    const r = record({
      fixVersions: [version('2.4', '2026-11-20')],
      ...goodLinks,
      history: [
        transition('2026-11-02T08:00:00.000Z', alice, 'To Do', 'In Progress'),
        transition('2026-11-05T09:00:00.000Z', alice, 'In Progress', 'Approved')
      ],
      comments: [comment('2026-11-06T10:00:00.000Z', alice, 'Approved again')]
    });
    const e = evaluate(r);
    expect(e.approval).toMatchObject({ by: alice, source: 'transition' });
    expect(statuses(e).C2).toBe('FAIL');
  });

  it('C4 compares times only, not ids: a comment id equal to a changelog id is no excuse (reviewer F2)', () => {
    const r = auditReadyRecord({
      history: [
        transition('2026-11-02T08:00:00.000Z', alice, 'To Do', 'In Progress'),
        {
          id: '10020',
          at: '2026-11-06T09:00:00.000Z',
          author: alice,
          changes: [{ field: 'description', fieldId: 'description', from: null, fromText: 'a', to: null, toText: 'b' }]
        }
      ],
      comments: [{ id: '10020', author: bob, created: '2026-11-05T10:00:00.000Z', updated: null, body: 'Approved' }]
    });
    expect(statuses(evaluate(r)).C4).toBe('FAIL');
  });
});
