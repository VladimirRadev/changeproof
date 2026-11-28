import { describe, expect, it } from 'vitest';
import { compareIssueKeys } from '../../src/core/evaluate';
import { DEFAULT_POLICY, resolvePolicy } from '../../src/core/policy';

describe('resolvePolicy', () => {
  it('returns the documented defaults', () => {
    expect(resolvePolicy()).toEqual({
      approvalStatuses: ['Approved', 'Ready for release', 'Ready to deploy'],
      approvalCommentPrefixes: ['Approved', 'LGTM'],
      approvalCommentKeywords: ['/approve'],
      implementationStatuses: ['In Progress'],
      reworkRevokesApproval: true,
      doneStatuses: ['Done', 'Closed', 'Resolved', 'Released'],
      releaseTimeZone: 'UTC',
      frozenFields: ['summary', 'description', 'Fix Version'],
      riskUrlPattern: '/wiki/',
      riskIssueTypes: ['Risk'],
      standardChangeLabel: 'standard-change',
      testKeyword: 'test',
      testedLabel: 'tested',
      emergencyLabel: 'emergency-change',
      emergencyFollowUpDays: 3
    });
  });

  it('overrides only the fields that are given', () => {
    const policy = resolvePolicy({ emergencyFollowUpDays: 5, approvalStatuses: ['CAB approved'], testKeyword: undefined });
    expect(policy.emergencyFollowUpDays).toBe(5);
    expect(policy.approvalStatuses).toEqual(['CAB approved']);
    expect(policy.testKeyword).toBe('test');
  });

  it('returns copies, so changing a result never changes the defaults', () => {
    const policy = resolvePolicy();
    policy.approvalStatuses.push('Signed off');
    policy.frozenFields.length = 0;
    expect(DEFAULT_POLICY.approvalStatuses).toHaveLength(3);
    expect(DEFAULT_POLICY.frozenFields).toHaveLength(3);
    expect(Object.isFrozen(DEFAULT_POLICY)).toBe(true);
  });
});

describe('compareIssueKeys', () => {
  it('orders by project, then by number, then as text', () => {
    const keys = ['PAY-10', 'ops-1', 'PAY-2', 'PAY-x', 'PAY-02', 'OPS-3'];
    expect([...keys].sort(compareIssueKeys)).toEqual(['OPS-3', 'PAY-02', 'PAY-2', 'PAY-10', 'PAY-x', 'ops-1']);
  });
});
