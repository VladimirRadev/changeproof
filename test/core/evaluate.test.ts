import { describe, expect, it } from 'vitest';
import { evaluateChange, evaluateRelease } from '../../src/core/evaluate';
import { DEFAULT_POLICY } from '../../src/core/policy';
import { CONTROL_IDS } from '../../src/core/types';
import { alice, AS_OF, auditReadyRecord, edit, record, transition } from '../helpers/records';

describe('evaluateChange', () => {
  it('marks a change audit-ready when every applicable control passes', () => {
    const evaluation = evaluateChange(auditReadyRecord(), DEFAULT_POLICY, { asOf: AS_OF });
    expect(evaluation.verdict).toBe('AUDIT_READY');
    expect(evaluation.controls.map((c) => c.id)).toEqual([...CONTROL_IDS]);
    expect(evaluation.controls.map((c) => c.status)).toEqual(['PASS', 'PASS', 'PASS', 'PASS', 'PASS', 'PASS', 'NA']);
    expect(evaluation).toMatchObject({
      issueKey: 'PAY-1',
      summary: 'Add rate limit to card authorisation API',
      url: 'https://acme.atlassian.net/browse/PAY-1',
      status: 'Done',
      assignee: alice,
      asOf: AS_OF
    });
    expect(evaluation.approval?.by?.displayName).toBe('Bob Approver');
  });

  it('keeps C8 (code review) supplementary: outside the controls, so a failing C8 never changes the verdict', () => {
    const codeActivity = {
      ok: true as const,
      pullRequests: [{ number: '#1', title: 't', status: 'OPEN', url: null, author: { id: 'a', name: 'A' }, reviewers: [] }],
      deployments: []
    };
    const evaluation = evaluateChange({ ...auditReadyRecord(), codeActivity }, DEFAULT_POLICY, { asOf: AS_OF });
    expect(evaluation.verdict).toBe('AUDIT_READY');
    expect(evaluation.controls.map((c) => c.id)).toEqual([...CONTROL_IDS]);
    expect(evaluation.codeReview).toMatchObject({ id: 'C8', status: 'FAIL' });
    expect(evaluation.code).toEqual(codeActivity);
    const release = evaluateRelease([{ ...auditReadyRecord(), codeActivity }], DEFAULT_POLICY, { asOf: AS_OF });
    expect(release.auditReady).toBe(1);
    expect(Object.keys(release.perControl)).toEqual([...CONTROL_IDS]);
  });

  it('is not audit-ready when any applicable control fails', () => {
    const r = auditReadyRecord();
    r.history.push(edit('2026-11-07T09:00:00.000Z', alice, 'summary', 'a', 'b'));
    const evaluation = evaluateChange(r, DEFAULT_POLICY, { asOf: AS_OF });
    expect(evaluation.verdict).toBe('NOT_READY');
    expect(evaluation.controls.find((c) => c.id === 'C4')?.status).toBe('FAIL');
  });

  it('is not audit-ready when a control only warns', () => {
    const r = auditReadyRecord({ assignee: null, history: [transition('2026-11-05T10:00:00.000Z', alice, 'To Do', 'Approved')] });
    const evaluation = evaluateChange(r, DEFAULT_POLICY, { asOf: AS_OF });
    expect(evaluation.controls.find((c) => c.id === 'C2')?.status).toBe('WARN');
    expect(evaluation.verdict).toBe('NOT_READY');
  });

  it('reports a missing approval once (C1) and skips the dependent controls', () => {
    const evaluation = evaluateChange(record(), DEFAULT_POLICY, { asOf: AS_OF });
    const statuses = Object.fromEntries(evaluation.controls.map((c) => [c.id, c.status]));
    expect(statuses).toMatchObject({ C1: 'FAIL', C2: 'NA', C3: 'NA', C4: 'NA' });
    expect(evaluation.approval).toBeNull();
  });

  it('rejects an invalid evaluation instant', () => {
    expect(() => evaluateChange(record(), DEFAULT_POLICY, { asOf: 'yesterday' })).toThrow(/timestamp/i);
  });

  it('is deterministic and does not modify its input', () => {
    const input = auditReadyRecord();
    const snapshot = JSON.stringify(input);
    const a = evaluateChange(input, DEFAULT_POLICY, { asOf: AS_OF });
    const b = evaluateChange(input, DEFAULT_POLICY, { asOf: AS_OF });
    expect(a).toEqual(b);
    expect(JSON.stringify(input)).toBe(snapshot);
  });
});

describe('evaluateRelease', () => {
  it('counts verdicts, statuses per control, SoD violations, edits after approval and gaps', () => {
    const ready = auditReadyRecord({ key: 'PAY-1' });
    const selfApproved = auditReadyRecord({
      key: 'PAY-2',
      history: [
        transition('2026-11-02T08:00:00.000Z', alice, 'To Do', 'In Progress'),
        transition('2026-11-05T10:00:00.000Z', alice, 'In Review', 'Approved')
      ]
    });
    const edited = auditReadyRecord({ key: 'PAY-3' });
    edited.history.push(edit('2026-11-07T09:00:00.000Z', alice, 'description', 'a', 'b'));
    const unapproved = record({ key: 'PAY-4' });

    const release = evaluateRelease([unapproved, edited, ready, selfApproved], DEFAULT_POLICY, { asOf: AS_OF });

    expect(release.total).toBe(4);
    expect(release.auditReady).toBe(1);
    expect(release.auditReadyPercent).toBe(25);
    expect(release.sodViolations).toBe(1);
    expect(release.editsAfterApproval).toBe(1);
    expect(release.changes.map((c) => c.issueKey)).toEqual(['PAY-1', 'PAY-2', 'PAY-3', 'PAY-4']);
    expect(release.perControl.C1).toEqual({ PASS: 3, FAIL: 1, WARN: 0, NA: 0 });
    expect(release.perControl.C7).toEqual({ PASS: 0, FAIL: 0, WARN: 0, NA: 4 });
    expect(release.gaps.filter((g) => g.issueKey === 'PAY-2').map((g) => g.control)).toEqual(['C2']);
    expect(release.gaps.find((g) => g.issueKey === 'PAY-3')).toMatchObject({ control: 'C4', status: 'FAIL' });
    expect(release.gaps.every((g) => g.status === 'FAIL' || g.status === 'WARN')).toBe(true);
  });

  it('sorts keys by project and number, not as text', () => {
    const release = evaluateRelease(
      [record({ key: 'PAY-10' }), record({ key: 'PAY-9' }), record({ key: 'OPS-100' })],
      DEFAULT_POLICY,
      { asOf: AS_OF }
    );
    expect(release.changes.map((c) => c.issueKey)).toEqual(['OPS-100', 'PAY-9', 'PAY-10']);
  });

  it('handles an empty release', () => {
    const release = evaluateRelease([], DEFAULT_POLICY, { asOf: AS_OF });
    expect(release).toMatchObject({ total: 0, auditReady: 0, auditReadyPercent: null, gaps: [], changes: [] });
    expect(release.perControl.C3).toEqual({ PASS: 0, FAIL: 0, WARN: 0, NA: 0 });
  });
});
