import { describe, expect, it } from 'vitest';
import { checkEmergencyFollowUp } from '../../../src/core/controls/c7-emergency-follow-up';
import { resolvePolicy } from '../../../src/core/policy';
import { alice, automation, auditReadyRecord, bob, comment, record, transition } from '../../helpers/records';
import { run } from '../../helpers/run-control';

const doneAt = '2026-11-20T22:00:00.000+0200'; // 20:00 UTC
const emergency = (extra: Parameters<typeof record>[0] = {}) =>
  record({
    labels: ['emergency-change'],
    status: 'Done',
    statusCategory: 'done',
    history: [
      transition('2026-11-20T19:00:00.000Z', alice, 'To Do', 'In Progress'),
      transition(doneAt, alice, 'In Progress', 'Done')
    ],
    ...extra
  });

describe('C7 emergency change follow-up', () => {
  it('N/A: not an emergency change', () => {
    const result = run(checkEmergencyFollowUp, auditReadyRecord());
    expect(result).toMatchObject({ id: 'C7', title: 'Emergency change follow-up', status: 'NA' });
    expect(result.evidence).toBe('Not an emergency change (no label "emergency-change").');
  });

  it('PASS: retrospective approval within the window after Done', () => {
    const r = emergency({ comments: [comment('2026-11-22T09:00:00.000Z', bob, 'Approved retrospectively by CAB')] });
    const result = run(checkEmergencyFollowUp, r);
    expect(result.status).toBe('PASS');
    expect(result.evidence).toBe(
      'Emergency change approved by Bob Approver on 2026-11-22 09:00 UTC, 1 day 13 h after Done (limit 3 days).'
    );
  });

  it('PASS: approval exactly at the end of the window', () => {
    const r = emergency({ comments: [comment('2026-11-23T20:00:00.000Z', bob, 'Approved')] });
    expect(run(checkEmergencyFollowUp, r).status).toBe('PASS');
  });

  it('PASS: approved before it was done', () => {
    const r = emergency({
      history: [
        transition('2026-11-20T19:00:00.000Z', alice, 'To Do', 'In Progress'),
        transition('2026-11-20T19:30:00.000Z', bob, 'In Progress', 'Approved'),
        transition(doneAt, alice, 'Approved', 'Done')
      ]
    });
    const result = run(checkEmergencyFollowUp, r);
    expect(result.status).toBe('PASS');
    expect(result.evidence).toBe('Emergency change approved by Bob Approver on 2026-11-20 19:30 UTC, before Done.');
  });

  it('FAIL: approved one millisecond after the window', () => {
    const r = emergency({ comments: [comment('2026-11-23T20:00:00.001Z', bob, 'Approved')] });
    const result = run(checkEmergencyFollowUp, r);
    expect(result.status).toBe('FAIL');
    expect(result.evidence).toBe(
      'Emergency change approved too late: Bob Approver on 2026-11-23 20:00 UTC, 3 days after Done on 2026-11-20 20:00 UTC (limit 3 days).'
    );
  });

  it('FAIL: no approval and the window has closed', () => {
    const result = run(checkEmergencyFollowUp, emergency(), undefined, '2026-11-28T12:00:00.000Z');
    expect(result.status).toBe('FAIL');
    expect(result.evidence).toBe(
      'No independent follow-up approval within 3 days after Done on 2026-11-20 20:00 UTC (window closed 2026-11-23 20:00 UTC).'
    );
  });

  it('FAIL: an approval by automation does not count', () => {
    const r = emergency({ history: [...emergency().history, transition('2026-11-21T08:00:00.000Z', automation, 'Done', 'Approved')] });
    expect(run(checkEmergencyFollowUp, r, undefined, '2026-11-28T12:00:00.000Z').status).toBe('FAIL');
  });

  it('WARN: no approval yet but the window is still open', () => {
    const result = run(checkEmergencyFollowUp, emergency(), undefined, '2026-11-22T12:00:00.000Z');
    expect(result.status).toBe('WARN');
    expect(result.evidence).toBe('Follow-up approval due by 2026-11-23 20:00 UTC (3 days after Done on 2026-11-20 20:00 UTC).');
  });

  it('WARN: emergency change not done yet and not approved', () => {
    const r = record({ labels: ['emergency-change'], history: [transition('2026-11-20T19:00:00.000Z', alice, 'To Do', 'In Progress')] });
    const result = run(checkEmergencyFollowUp, r);
    expect(result.status).toBe('WARN');
    expect(result.evidence).toBe('Emergency change is not Done yet; an independent approval is due within 3 days after Done.');
  });

  it('PASS: emergency change approved while still in progress', () => {
    const r = record({
      labels: ['emergency-change'],
      history: [transition('2026-11-20T19:00:00.000Z', alice, 'To Do', 'In Progress')],
      comments: [comment('2026-11-20T19:10:00.000Z', bob, '/approve')]
    });
    expect(run(checkEmergencyFollowUp, r).status).toBe('PASS');
  });

  it('uses the configured label and number of days', () => {
    const policy = resolvePolicy({ emergencyLabel: 'hotfix', emergencyFollowUpDays: 1 });
    const r = emergency({ labels: ['hotfix'], comments: [comment('2026-11-22T09:00:00.000Z', bob, 'Approved')] });
    const result = run(checkEmergencyFollowUp, r, policy);
    expect(result.status).toBe('FAIL');
    expect(result.evidence).toContain('(limit 1 day)');
  });
});
