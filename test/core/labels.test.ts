/**
 * Finding 6: the exemption and evidence labels (emergency-change, standard-change, tested)
 * count only when the changelog shows them added before the approval of record, or when
 * they were set at creation. A label added later never makes a control pass.
 */
import { describe, expect, it } from 'vitest';
import { evaluateChange } from '../../src/core/evaluate';
import { labelAddedAt } from '../../src/core/history';
import { DEFAULT_POLICY } from '../../src/core/policy';
import type { ChangeEvaluation, ChangeRecord, HistoryEvent, Person } from '../../src/core/types';
import { alice, AS_OF, attachment, auditReadyRecord, bob, carol, edit, issueLink, transition } from '../helpers/records';

const labelEdit = (at: string, author: Person, from: string, to: string): HistoryEvent =>
  edit(at, author, 'labels', from, to, 'labels');
const control = (e: ChangeEvaluation, id: string) => e.controls.find((c) => c.id === id)!;
const evaluate = (r: ChangeRecord) => evaluateChange(r, DEFAULT_POLICY, { asOf: AS_OF });

/** Implemented by Alice, Done on 6 Nov, approved by Bob on 8 Nov, release 2.4 on 20 Nov. */
const approvedAfterDone = (labels: string[], ...extra: HistoryEvent[]) =>
  auditReadyRecord({
    labels,
    history: [
      transition('2026-11-02T08:00:00.000Z', alice, 'To Do', 'In Progress'),
      transition('2026-11-06T09:30:00.000Z', alice, 'In Progress', 'Done'),
      transition('2026-11-08T10:00:00.000Z', bob, 'Done', 'Approved'),
      ...extra
    ]
  });

describe('labelAddedAt', () => {
  it('finds the last time a label was added, and nothing for a label set at creation', () => {
    const r = auditReadyRecord({
      labels: ['tested', 'emergency-change'],
      history: [
        labelEdit('2026-11-03T10:00:00.000Z', alice, '', 'emergency-change'),
        labelEdit('2026-11-04T10:00:00.000Z', alice, 'emergency-change', ''),
        labelEdit('2026-11-09T10:00:00.000Z', carol, 'tested', 'Emergency-Change tested')
      ]
    });
    expect(labelAddedAt(r, 'emergency-change')).toEqual({ atMs: Date.UTC(2026, 10, 9, 10), author: carol });
    expect(labelAddedAt(r, 'tested')).toBeNull();
  });
});

describe('labels added after the approval of record (finding 6)', () => {
  it('an emergency label added after approval and release does not exempt C3 (reviewer F6b)', () => {
    const r = approvedAfterDone(['emergency-change'], labelEdit('2026-11-25T10:00:00.000Z', alice, '', 'emergency-change'));
    const late = { ...r, fixVersions: [{ id: 'v-2.4', name: '2.4', released: true, releaseDate: '2026-11-07' }] };
    const e = evaluate(late);
    expect(e.verdict).toBe('NOT_READY');
    expect(control(e, 'C3')).toMatchObject({
      status: 'FAIL',
      evidence: 'Approved on 2026-11-08 10:00 UTC, after release 2.4 (2026-11-07, end of day UTC).'
    });
    expect(control(e, 'C7')).toMatchObject({
      status: 'WARN',
      evidence: 'Label "emergency-change" added after Done on 2026-11-25 10:00 UTC by Alice Author, so this change is checked as a normal change (C3).'
    });
    // Approving within the follow-up window would not clear this warning, so no step suggests it.
    expect(control(e, 'C7').nextStep).toBeUndefined();
  });

  it('an emergency label set at creation or before the approval still counts', () => {
    expect(control(evaluate(approvedAfterDone(['emergency-change'])), 'C3').status).toBe('NA');
    const early = approvedAfterDone(['emergency-change'], labelEdit('2026-11-06T09:00:00.000Z', alice, '', 'emergency-change'));
    expect(control(evaluate(early), 'C3').status).toBe('NA');
    expect(control(evaluate(early), 'C7').status).toBe('PASS');
  });

  it('a tested label added after approval is no test evidence', () => {
    const r = auditReadyRecord({ issueLinks: [], labels: ['tested'] });
    r.history.push(labelEdit('2026-11-07T10:00:00.000Z', carol, '', 'tested'));
    expect(control(evaluate(r), 'C6')).toMatchObject({
      status: 'WARN',
      evidence: 'Label "tested" added after approval on 2026-11-07 10:00 UTC by Carol Coder, so it is no test evidence.'
    });
    expect(control(evaluate(r), 'C6').nextStep).toMatch(/^Link a test work item and complete it/);
    const withReport = { ...r, attachments: [attachment('unit-tests.xml')] };
    expect(control(evaluate(withReport), 'C6').status).toBe('PASS');
    const withTest = { ...r, issueLinks: [issueLink('Test', 'is tested by', 'PAY-90', 'Test', 'Done')] };
    expect(control(evaluate(withTest), 'C6').status).toBe('PASS');
  });

  it('a standard-change label added after approval does not waive the risk assessment', () => {
    const r = auditReadyRecord({ remoteLinks: [], labels: ['standard-change'] });
    r.history.push(labelEdit('2026-11-07T10:00:00.000Z', carol, '', 'standard-change'));
    expect(control(evaluate(r), 'C5')).toMatchObject({
      status: 'WARN',
      evidence: 'Label "standard-change" added after approval on 2026-11-07 10:00 UTC by Carol Coder, so it does not waive the risk assessment.'
    });
    expect(control(evaluate(r), 'C5').nextStep).toMatch(/^Add a web link to the Confluence risk assessment/);
    const assessed = { ...r, remoteLinks: auditReadyRecord().remoteLinks };
    expect(control(evaluate(assessed), 'C5').status).toBe('PASS');
  });
});

describe('emergency label against the first move to Done (re-review of finding 6)', () => {
  it('a label added after Done never makes the change audit-ready (reviewer reproduction)', () => {
    const r = auditReadyRecord({
      labels: ['emergency-change'],
      fixVersions: [{ id: 'v-2.4', name: '2.4', released: true, releaseDate: '2026-11-20' }],
      history: [
        transition('2026-11-18T08:00:00.000Z', alice, 'To Do', 'In Progress'),
        transition('2026-11-22T09:00:00.000Z', alice, 'In Progress', 'Done'),
        labelEdit('2026-11-23T09:00:00.000Z', alice, '', 'emergency-change'),
        transition('2026-11-23T10:00:00.000Z', bob, 'Done', 'Approved')
      ]
    });
    const e = evaluate(r);
    expect(e.verdict).toBe('NOT_READY');
    expect(control(e, 'C3')).toMatchObject({
      status: 'FAIL',
      evidence: 'Approved on 2026-11-23 10:00 UTC, after release 2.4 (2026-11-20, end of day UTC).'
    });
    expect(control(e, 'C7')).toMatchObject({
      status: 'WARN',
      evidence:
        'Label "emergency-change" added after Done on 2026-11-23 09:00 UTC by Alice Author, so this change is checked as a normal change (C3).'
    });
  });
});
