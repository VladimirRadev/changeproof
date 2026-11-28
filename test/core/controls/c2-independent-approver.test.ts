import { describe, expect, it } from 'vitest';
import { checkIndependentApprover } from '../../../src/core/controls/c2-independent-approver';
import { alice, assign, auditReadyRecord, automation, bob, carol, comment, record, transition } from '../../helpers/records';
import { run } from '../../helpers/run-control';

describe('C2 independent approver', () => {
  it('PASS: approver differs from the assignee and from the implementer', () => {
    const result = run(checkIndependentApprover, auditReadyRecord());
    expect(result).toMatchObject({ id: 'C2', title: 'Independent approver', status: 'PASS' });
    expect(result.evidence).toBe(
      'Bob Approver approved; the assignee at approval time was Alice Author and the implementation was moved to "In Progress" by Alice Author.'
    );
  });

  it('FAIL: the assignee approved their own change', () => {
    const r = record({
      assignee: alice,
      history: [transition('2026-11-05T10:00:00.000Z', alice, 'In Review', 'Approved')]
    });
    const result = run(checkIndependentApprover, r);
    expect(result.status).toBe('FAIL');
    expect(result.evidence).toBe('Self-approval: Alice Author approved on 2026-11-05 10:00 UTC while being the assignee.');
  });

  it('FAIL: the approver did the implementation transition', () => {
    const r = record({
      assignee: alice,
      history: [
        transition('2026-11-02T08:00:00.000Z', bob, 'To Do', 'In Progress'),
        transition('2026-11-05T10:00:00.000Z', bob, 'In Review', 'Approved')
      ]
    });
    const result = run(checkIndependentApprover, r);
    expect(result.status).toBe('FAIL');
    expect(result.evidence).toBe(
      'Self-approval: Bob Approver approved on 2026-11-05 10:00 UTC after moving the item to "In Progress" on 2026-11-02 08:00 UTC.'
    );
  });

  it('FAIL: the approver was the assignee at approval time and was reassigned later', () => {
    // A naive check against the current assignee (Carol) would pass.
    const r = record({
      assignee: carol,
      history: [
        assign('2026-11-01T09:00:00.000Z', alice, null, alice),
        transition('2026-11-02T08:00:00.000Z', carol, 'To Do', 'In Progress'),
        transition('2026-11-05T10:00:00.000Z', alice, 'In Review', 'Approved'),
        assign('2026-11-06T09:00:00.000Z', alice, alice, carol)
      ]
    });
    const result = run(checkIndependentApprover, r);
    expect(result.status).toBe('FAIL');
    expect(result.evidence).toContain('Alice Author approved on 2026-11-05 10:00 UTC while being the assignee');
  });

  it('PASS: the approver became the assignee only after approving', () => {
    // A naive check against the current assignee (Bob) would fail.
    const r = record({
      assignee: bob,
      history: [
        transition('2026-11-02T08:00:00.000Z', alice, 'To Do', 'In Progress'),
        transition('2026-11-05T10:00:00.000Z', bob, 'In Review', 'Approved'),
        assign('2026-11-06T09:00:00.000Z', bob, alice, bob)
      ]
    });
    expect(run(checkIndependentApprover, r).status).toBe('PASS');
  });

  it('PASS: independence holds for an approval comment too', () => {
    const r = record({
      assignee: alice,
      history: [transition('2026-11-02T08:00:00.000Z', alice, 'To Do', 'In Progress')],
      comments: [comment('2026-11-05T10:00:00.000Z', carol, '/approve')]
    });
    expect(run(checkIndependentApprover, r).status).toBe('PASS');
  });

  it('WARN: the approver was an earlier assignee of the change', () => {
    const r = record({
      assignee: alice,
      history: [
        assign('2026-11-01T09:00:00.000Z', bob, null, bob),
        assign('2026-11-03T09:00:00.000Z', bob, bob, alice),
        transition('2026-11-04T08:00:00.000Z', alice, 'To Do', 'In Progress'),
        transition('2026-11-05T10:00:00.000Z', bob, 'In Review', 'Approved')
      ]
    });
    const result = run(checkIndependentApprover, r);
    expect(result.status).toBe('WARN');
    expect(result.evidence).toBe(
      'Bob Approver approved but was an earlier assignee of this change; confirm they did not implement it.'
    );
  });

  it('WARN: the author cannot be determined', () => {
    const r = record({
      assignee: null,
      history: [transition('2026-11-05T10:00:00.000Z', bob, 'To Do', 'Approved')]
    });
    const result = run(checkIndependentApprover, r);
    expect(result.status).toBe('WARN');
    expect(result.evidence).toBe(
      'Bob Approver approved, but the change had no assignee and no move to "In Progress" before the approval, so independence cannot be shown.'
    );
  });

  it('WARN: an app moved it to In Progress and nobody was assigned (finding 8, reviewer F7)', () => {
    const r = auditReadyRecord({
      assignee: null,
      history: [
        transition('2026-11-02T08:00:00.000Z', automation, 'To Do', 'In Progress'),
        transition('2026-11-05T10:00:00.000Z', alice, 'In Progress', 'Approved'),
        transition('2026-11-06T09:30:00.000Z', alice, 'Approved', 'Done')
      ]
    });
    const result = run(checkIndependentApprover, r);
    expect(result.status).toBe('WARN');
    expect(result.evidence).toBe(
      'Alice Author approved, but the change had no assignee and the move to "In Progress" was made by an app ' +
        '(Automation for Jira), which does not show who implemented it, so independence cannot be shown.'
    );
  });

  it('PASS: an app moved it to In Progress, but a different person was the assignee', () => {
    const r = record({
      assignee: carol,
      history: [
        transition('2026-11-02T08:00:00.000Z', automation, 'To Do', 'In Progress'),
        transition('2026-11-05T10:00:00.000Z', bob, 'In Progress', 'Approved')
      ]
    });
    const result = run(checkIndependentApprover, r);
    expect(result.status).toBe('PASS');
    expect(result.evidence).toBe(
      'Bob Approver approved; the assignee at approval time was Carol Coder and the implementation was moved to "In Progress" ' +
        'by an app (Automation for Jira, not counted as implementer).'
    );
  });

  it('N/A: there is no valid approval', () => {
    const result = run(checkIndependentApprover, record());
    expect(result.status).toBe('NA');
    expect(result.evidence).toBe('No valid approval to check (see C1).');
  });
});
