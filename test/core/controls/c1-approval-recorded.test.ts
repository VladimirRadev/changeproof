import { describe, expect, it } from 'vitest';
import { checkApprovalRecorded } from '../../../src/core/controls/c1-approval-recorded';
import { alice, automation, auditReadyRecord, bob, comment, record, SITE, transition } from '../../helpers/records';
import { run } from '../../helpers/run-control';

describe('C1 approval recorded', () => {
  it('PASS: names the approver, the time and the approval status', () => {
    const result = run(checkApprovalRecorded, auditReadyRecord());
    expect(result).toMatchObject({ id: 'C1', title: 'Approval recorded', status: 'PASS' });
    expect(result.evidence).toBe('Approved by Bob Approver on 2026-11-05 10:00 UTC (moved to "Approved").');
  });

  it('PASS: an approval comment links to the comment', () => {
    const c = comment('2026-11-05T10:00:00.000Z', bob, 'Approved for 2.4 by CAB');
    const result = run(checkApprovalRecorded, record({ comments: [c] }));
    expect(result.status).toBe('PASS');
    expect(result.evidence).toContain('comment "Approved for 2.4 by CAB"');
    expect(result.links).toEqual([{ label: 'Approval comment', url: `${SITE}/browse/PAY-1?focusedCommentId=${c.id}` }]);
  });

  it('PASS: a self-approval is passed over for the earliest independent approval', () => {
    const r = record({
      history: [transition('2026-11-05T10:00:00.000Z', alice, 'In Review', 'Approved')],
      comments: [comment('2026-11-06T10:00:00.000Z', bob, 'Approved again after CAB')]
    });
    const result = run(checkApprovalRecorded, r);
    expect(result.evidence).toContain('Bob Approver on 2026-11-06 10:00 UTC');
    expect(result.findings).toEqual([
      'Other approval: Alice Author on 2026-11-05 10:00 UTC (moved to "Approved").'
    ]);
  });

  it('FAIL: no approval transition and no approval comment', () => {
    const result = run(checkApprovalRecorded, record({ comments: [comment('2026-11-05T10:00:00.000Z', bob, 'Looks good, waiting for CAB.')] }));
    expect(result.status).toBe('FAIL');
    expect(result.evidence).toBe(
      'No approval found: no move to "Approved", "Ready for release" or "Ready to deploy" and no approval comment.'
    );
  });

  it('FAIL: only an automation approved', () => {
    const r = record({ history: [transition('2026-11-05T10:00:00.000Z', automation, 'In Review', 'Approved')] });
    const result = run(checkApprovalRecorded, r);
    expect(result.status).toBe('FAIL');
    expect(result.evidence).toBe('No valid approval: every approval was recorded by an app or an unknown user.');
    expect(result.findings).toEqual([
      'Ignored: Automation for Jira on 2026-11-05 10:00 UTC (moved to "Approved") is not a person.'
    ]);
  });

  it('FAIL: the approval was revoked by rework and nobody approved again', () => {
    const r = record({
      history: [
        transition('2026-11-05T10:00:00.000Z', bob, 'In Review', 'Approved'),
        transition('2026-11-06T10:00:00.000Z', alice, 'Approved', 'In Progress')
      ]
    });
    const result = run(checkApprovalRecorded, r);
    expect(result.status).toBe('FAIL');
    expect(result.evidence).toBe('No valid approval: the last approval was revoked by later rework.');
    expect(result.findings).toEqual([
      'Revoked: Bob Approver on 2026-11-05 10:00 UTC (moved to "Approved"); Alice Author moved the item back to "In Progress" on 2026-11-06 10:00 UTC.'
    ]);
  });
});
