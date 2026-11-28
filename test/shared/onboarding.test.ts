/** Finding 12: a page with nothing to show explains what to do next. */
import { describe, expect, it } from 'vitest';
import { approvalHint, emptyReleaseHint, NO_VERSIONS_HINT } from '../../src/shared/onboarding';

describe('onboarding hints', () => {
  it('explains an empty version, and a version whose work items are all hidden', () => {
    expect(emptyReleaseHint('1.0', 0, 0)).toEqual({
      title: 'Version 1.0 has no work items yet',
      steps: [
        'Open a work item and set "1.0" as its Fix version.',
        'Approve it: comment "Approved" (or "LGTM", or /approve alone on a line), or move it to a status named Approved.',
        'The approver must not be the assignee or the person who moved it to In Progress.',
        'Come back here and press Refresh.'
      ]
    });
    expect(emptyReleaseHint('1.0', 0, 3)?.title).toBe('Version 1.0 has 3 work items, but none you can see');
    expect(emptyReleaseHint('1.0', 2, 0)).toBeNull();
  });

  it('explains how to approve a work item that has no approval yet', () => {
    expect(approvalHint(null)).toBe(
      'Not approved yet. To approve, comment "Approved" (or "LGTM", or /approve alone on a line), or move the work item to a ' +
        'status named Approved. The approver must not be the assignee or the person who moved it to In Progress.'
    );
    expect(approvalHint({ source: 'comment' })).toBeNull();
  });

  it('explains a project without versions', () => {
    expect(NO_VERSIONS_HINT).toContain('Releases');
  });
});
