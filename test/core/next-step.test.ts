import { describe, expect, it } from 'vitest';
import { evaluateChange, evaluateRelease } from '../../src/core/evaluate';
import { controlResult } from '../../src/core/evidence';
import { nextStep } from '../../src/core/next-step';
import { buildPackSnapshot } from '../../src/core/pack';
import { DEFAULT_POLICY, resolvePolicy } from '../../src/core/policy';
import { CONTROL_IDS, type ControlStatus } from '../../src/core/types';
import { alice, AS_OF, auditReadyRecord, bob, edit, transition } from '../helpers/records';

const PACK_VERSION = { id: '10020', name: '2.4', releaseDate: '2026-11-20' };

const step = (id: (typeof CONTROL_IDS)[number], status: ControlStatus, policy = DEFAULT_POLICY) =>
  nextStep(controlResult(id, status, 'evidence'), policy);

describe('nextStep', () => {
  it('gives every FAIL a step and nothing for PASS or N/A', () => {
    for (const id of CONTROL_IDS) {
      expect(step(id, 'FAIL')).toMatch(/\.$/);
      expect(step(id, 'PASS')).toBeNull();
      expect(step(id, 'NA')).toBeNull();
      // C4 never warns; every other WARN needs a human check and says which.
      if (id === 'C4') expect(step(id, 'WARN')).toBeNull();
      else expect(step(id, 'WARN')).toMatch(/\.$/);
    }
  });

  it("uses the project's own names", () => {
    const policy = resolvePolicy({
      approvalStatuses: ['Signed off'],
      approvalCommentPrefixes: ['OK to ship'],
      implementationStatuses: ['Building'],
      riskSpaceKey: 'RISK',
      riskIssueTypes: ['Risk Review'],
      testKeyword: 'qa',
      emergencyFollowUpDays: 1
    });
    expect(step('C1', 'FAIL', policy)).toBe(
      'Ask someone who did not implement the change to approve it: move it to "Signed off" or comment "OK to ship".'
    );
    expect(step('C4', 'FAIL', policy)).toContain('Move it back to "Building"');
    expect(step('C5', 'FAIL', policy)).toBe(
      'Link the risk assessment: add a web link to its Confluence page in space RISK, or link a "Risk Review" work item.'
    );
    expect(step('C6', 'FAIL', policy)).toContain('a file name containing "qa"');
    expect(step('C7', 'WARN', policy)).toBe('Ask an independent person to approve it within 1 day after Done.');
  });

  it('copes with empty name lists', () => {
    const policy = resolvePolicy({ approvalStatuses: [], approvalCommentPrefixes: [' '], approvalCommentKeywords: ['/approve'], riskIssueTypes: [] });
    expect(step('C1', 'FAIL', policy)).toContain('comment "/approve"');
    expect(step('C5', 'FAIL', policy)).toBe('Link the risk assessment: add a web link to its Confluence page.');
    const none = resolvePolicy({ approvalStatuses: [], approvalCommentPrefixes: [], approvalCommentKeywords: [] });
    expect(step('C1', 'FAIL', none)).toContain('record an approval');
  });

  it('does not promise that re-approving fixes C4 when rework does not revoke approvals', () => {
    expect(step('C4', 'FAIL', resolvePolicy({ reworkRevokesApproval: false }))).toBe(
      'Document for the auditor why it was edited after sign-off.'
    );
  });
});

describe('evaluateChange with next steps', () => {
  const editedAfterApproval = () => {
    const base = auditReadyRecord();
    return { ...base, history: [...base.history, edit('2026-11-07T09:00:00.000Z', alice, 'summary', 'a', 'b')] };
  };

  it('attaches the step to failing controls only', () => {
    const evaluation = evaluateChange(editedAfterApproval(), DEFAULT_POLICY, { asOf: AS_OF });
    const c4 = evaluation.controls.find((c) => c.id === 'C4')!;
    expect(c4.status).toBe('FAIL');
    expect(c4.nextStep).toBe('Move it back to "In Progress" and have it approved again, so the approval covers the edited version.');
    expect(evaluation.controls.filter((c) => c.nextStep).map((c) => c.id)).toEqual(['C4']);
  });

  it('following the C4 step really clears C4', () => {
    const r = editedAfterApproval();
    r.history.push(
      transition('2026-11-08T09:00:00.000Z', alice, 'Done', 'In Progress'),
      transition('2026-11-09T09:00:00.000Z', bob, 'In Progress', 'Approved')
    );
    const evaluation = evaluateChange(r, DEFAULT_POLICY, { asOf: AS_OF });
    expect(evaluation.controls.find((c) => c.id === 'C4')).toMatchObject({ status: 'PASS' });
    expect(evaluation.controls.find((c) => c.id === 'C2')).toMatchObject({ status: 'PASS' });
  });

  it('never puts the step into a sealed pack', () => {
    const release = evaluateRelease([editedAfterApproval()], DEFAULT_POLICY, { asOf: AS_OF });
    expect(JSON.stringify(release)).toContain('nextStep');
    const pack = buildPackSnapshot({ projectKey: 'PAY', version: PACK_VERSION, policy: DEFAULT_POLICY, release });
    expect(JSON.stringify(pack)).not.toContain('nextStep');
  });
});
