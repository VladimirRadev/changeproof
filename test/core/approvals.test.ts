import { describe, expect, it } from 'vitest';
import { analyzeApprovals, findApprovals } from '../../src/core/approvals';
import { DEFAULT_POLICY, resolvePolicy } from '../../src/core/policy';
import { toMillis } from '../../src/core/time';
import { alice, automation, bob, carol, comment, record, transition } from '../helpers/records';

describe('findApprovals', () => {
  it('finds a transition into an approval status, any letter case', () => {
    const r = record({
      history: [
        transition('2026-11-02T08:00:00.000Z', alice, 'To Do', 'In Progress'),
        transition('2026-11-05T10:00:00.000Z', bob, 'In Review', 'READY FOR RELEASE')
      ]
    });
    expect(findApprovals(r, DEFAULT_POLICY)).toEqual([
      {
        source: 'transition',
        by: bob,
        at: '2026-11-05T10:00:00.000Z',
        atMs: toMillis('2026-11-05T10:00:00.000Z'),
        ref: r.history[1]!.id,
        detail: 'READY FOR RELEASE'
      }
    ]);
  });

  it('finds a comment whose first line starts with "Approved"', () => {
    const c = comment('2026-11-05T10:00:00.000Z', bob, '\napproved for release 2.4\nRisk accepted by CAB.');
    const [approval] = findApprovals(record({ comments: [c] }), DEFAULT_POLICY);
    expect(approval).toMatchObject({ source: 'comment', by: bob, ref: c.id, detail: 'approved for release 2.4' });
  });

  it('finds "/approve" alone on a line, but not inside a sentence', () => {
    const c = comment('2026-11-05T10:00:00.000Z', carol, 'Looks good to me.\n/approve');
    expect(findApprovals(record({ comments: [c] }), DEFAULT_POLICY)).toHaveLength(1);
    const inline = comment('2026-11-05T10:00:00.000Z', carol, 'Looks good to me.\nCAB decision: /approve');
    expect(findApprovals(record({ comments: [inline] }), DEFAULT_POLICY)).toEqual([]);
  });

  it('ignores comments that only mention approval', () => {
    const comments = [
      comment('2026-11-05T10:00:00.000Z', bob, 'Not approved yet, waiting for risk.'),
      comment('2026-11-05T11:00:00.000Z', bob, 'This will be\nApproved tomorrow')
    ];
    expect(findApprovals(record({ comments }), DEFAULT_POLICY)).toEqual([]);
  });

  it('dates an edited approval comment at its last edit', () => {
    const c = comment('2026-11-01T10:00:00.000Z', bob, 'Approved', '2026-11-07T09:00:00.000+0200');
    const [approval] = findApprovals(record({ comments: [c] }), DEFAULT_POLICY);
    expect(approval?.at).toBe('2026-11-07T09:00:00.000+0200');
    expect(approval?.atMs).toBe(Date.UTC(2026, 10, 7, 7, 0));
  });

  it('uses the configured statuses and keywords', () => {
    const policy = resolvePolicy({ approvalStatuses: ['CAB OK'], approvalCommentPrefixes: ['LGTM'], approvalCommentKeywords: [] });
    const r = record({
      history: [transition('2026-11-05T10:00:00.000Z', bob, 'In Review', 'Approved')],
      comments: [comment('2026-11-05T11:00:00.000Z', bob, 'lgtm, ship it'), comment('2026-11-05T12:00:00.000Z', bob, '/approve')]
    });
    expect(findApprovals(r, policy).map((a) => a.detail)).toEqual(['lgtm, ship it']);
  });

  it('returns approvals oldest first across transitions and comments', () => {
    const r = record({
      history: [transition('2026-11-06T10:00:00.000Z', bob, 'In Review', 'Approved')],
      comments: [comment('2026-11-05T10:00:00.000Z', carol, 'Approved')]
    });
    expect(findApprovals(r, DEFAULT_POLICY).map((a) => a.source)).toEqual(['comment', 'transition']);
  });
});

describe('analyzeApprovals', () => {
  it('takes the earliest independent valid approval as the approval of record', () => {
    const r = record({
      history: [
        transition('2026-11-05T10:00:00.000Z', bob, 'In Review', 'Approved'),
        transition('2026-11-06T10:00:00.000Z', carol, 'Approved', 'Ready for release')
      ]
    });
    const analysis = analyzeApprovals(r, DEFAULT_POLICY);
    expect(analysis.all).toHaveLength(2);
    expect(analysis.valid).toHaveLength(2);
    expect(analysis.effective?.by).toEqual(bob);
    expect(analysis.independence?.status).toBe('PASS');
  });

  it('rejects approvals by apps and unknown users and falls back to the latest valid one', () => {
    const r = record({
      history: [
        transition('2026-11-05T10:00:00.000Z', bob, 'In Review', 'Approved'),
        transition('2026-11-06T10:00:00.000Z', automation, 'Approved', 'Ready for release'),
        transition('2026-11-07T10:00:00.000Z', null, 'Ready for release', 'Ready to deploy')
      ]
    });
    const analysis = analyzeApprovals(r, DEFAULT_POLICY);
    expect(analysis.effective?.by).toEqual(bob);
    expect(analysis.rejected.map((x) => x.reason)).toEqual(['not-a-person', 'not-a-person']);
  });

  it('revokes approvals when the item goes back into implementation', () => {
    const r = record({
      history: [
        transition('2026-11-05T10:00:00.000Z', bob, 'In Review', 'Approved'),
        transition('2026-11-06T10:00:00.000Z', alice, 'Approved', 'In Progress')
      ]
    });
    const analysis = analyzeApprovals(r, DEFAULT_POLICY);
    expect(analysis.effective).toBeNull();
    expect(analysis.rejected).toEqual([
      expect.objectContaining({
        reason: 'revoked',
        revokedBy: expect.objectContaining({ author: alice, to: 'In Progress', atMs: toMillis('2026-11-06T10:00:00.000Z') })
      })
    ]);
  });

  it('accepts a new approval given after the rework', () => {
    const r = record({
      history: [
        transition('2026-11-05T10:00:00.000Z', bob, 'In Review', 'Approved'),
        transition('2026-11-06T10:00:00.000Z', alice, 'Approved', 'In Progress'),
        transition('2026-11-07T10:00:00.000Z', carol, 'In Review', 'Approved')
      ]
    });
    const analysis = analyzeApprovals(r, DEFAULT_POLICY);
    expect(analysis.effective?.by).toEqual(carol);
    expect(analysis.valid).toHaveLength(1);
  });

  it('keeps approvals across rework when the policy says so', () => {
    const r = record({
      history: [
        transition('2026-11-05T10:00:00.000Z', bob, 'In Review', 'Approved'),
        transition('2026-11-06T10:00:00.000Z', alice, 'Approved', 'In Progress')
      ]
    });
    expect(analyzeApprovals(r, resolvePolicy({ reworkRevokesApproval: false })).effective?.by).toEqual(bob);
  });

  it('returns an empty analysis when nothing was approved', () => {
    expect(analyzeApprovals(record(), DEFAULT_POLICY)).toEqual({ all: [], valid: [], rejected: [], effective: null, independence: null });
  });
});
