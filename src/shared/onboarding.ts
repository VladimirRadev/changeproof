/**
 * What the pages say when they have nothing to show yet: a version without work items, a
 * project without versions, a work item without an approval. Plain text only, shared by
 * the release page and the work item badge.
 */
const HOW_TO_APPROVE =
  'comment "Approved" (or "LGTM", or /approve alone on a line), or move it to a status named Approved';
const INDEPENDENCE = 'The approver must not be the assignee or the person who moved it to In Progress.';

export const NO_VERSIONS_HINT =
  'Create a version in Jira (Releases, or Versions in the project settings), then set it as the Fix version of the ' +
  'work items it ships. This page then shows the audit evidence of every work item in it.';

export interface Hint {
  title: string;
  steps: string[];
}

/** The hint for a version with no evaluated work items, or null when there is something to show. */
export function emptyReleaseHint(versionName: string, total: number, hiddenCount: number): Hint | null {
  if (total > 0) return null;
  if (hiddenCount > 0) {
    return {
      title: `Version ${versionName} has ${hiddenCount} work item${hiddenCount === 1 ? '' : 's'}, but none you can see`,
      steps: ['Ask a project administrator for permission to browse these work items.']
    };
  }
  return {
    title: `Version ${versionName} has no work items yet`,
    steps: [
      `Open a work item and set "${versionName}" as its Fix version.`,
      `Approve it: ${HOW_TO_APPROVE}.`,
      INDEPENDENCE,
      'Come back here and press Refresh.'
    ]
  };
}

/** How to approve, for a work item without an approval of record; null when it has one. */
export function approvalHint(approval: { source: string } | null): string | null {
  if (approval) return null;
  return `Not approved yet. To approve, ${HOW_TO_APPROVE.replace('move it', 'move the work item')}. ${INDEPENDENCE}`;
}
