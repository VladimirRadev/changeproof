/**
 * Per-project rules that the controls read. Every name comparison is
 * case-insensitive and ignores surrounding whitespace.
 */
export interface Policy {
  /** C1: entering one of these statuses records an approval. */
  approvalStatuses: string[];
  /** C1: a comment whose first line outside quotes starts with one of these, as a statement (not a question), records an approval. */
  approvalCommentPrefixes: string[];
  /** C1: a comment with one of these commands alone on a line outside quotes records an approval. */
  approvalCommentKeywords: string[];
  /** C2 and rework: entering one of these statuses is the implementation step. */
  implementationStatuses: string[];
  /** When true, moving the item back into an implementation status revokes earlier approvals. */
  reworkRevokesApproval: boolean;
  /** Used only when Jira gave no status category: these status names count as done. */
  doneStatuses: string[];
  /** C3: IANA time zone in which a fixVersion release date ends (end of that calendar day). */
  releaseTimeZone: string;
  /** C4: edits to these fields (changelog field name or field id) after approval fail the control. */
  frozenFields: string[];
  /**
   * C5: a remote link or description link to a Confluence page of this Jira site counts as
   * a risk assessment; when this is set, only pages of this Confluence space key count.
   */
  riskSpaceKey: string;
  /** C5: a linked issue of one of these types counts as a risk assessment. */
  riskIssueTypes: string[];
  /** C5: items with this label are pre-approved standard changes (C5 not applicable). */
  standardChangeLabel: string;
  /** C6: word that marks test evidence in link types, linked issue types and attachment names. */
  testKeyword: string;
  /** C6: this label on the item counts as test evidence. */
  testedLabel: string;
  /** C7: items with this label are emergency changes. */
  emergencyLabel: string;
  /** C7: an approval at most this many days after the Done transition counts. */
  emergencyFollowUpDays: number;
}

export const DEFAULT_POLICY: Readonly<Policy> = Object.freeze({
  approvalStatuses: ['Approved', 'Ready for release', 'Ready to deploy'],
  approvalCommentPrefixes: ['Approved', 'LGTM'],
  approvalCommentKeywords: ['/approve'],
  implementationStatuses: ['In Progress'],
  reworkRevokesApproval: true,
  doneStatuses: ['Done', 'Closed', 'Resolved', 'Released'],
  releaseTimeZone: 'UTC',
  frozenFields: ['summary', 'description', 'Fix Version'],
  riskSpaceKey: '',
  riskIssueTypes: ['Risk'],
  standardChangeLabel: 'standard-change',
  testKeyword: 'test',
  testedLabel: 'tested',
  emergencyLabel: 'emergency-change',
  emergencyFollowUpDays: 3
});

/** Returns a full policy: the defaults overridden by every field present in `overrides`. */
export function resolvePolicy(overrides: Partial<Policy> = {}): Policy {
  const merged: Policy = { ...DEFAULT_POLICY };
  for (const key of Object.keys(overrides) as (keyof Policy)[]) {
    const value = overrides[key];
    if (value !== undefined) {
      (merged as unknown as Record<string, unknown>)[key] = value;
    }
  }
  return {
    ...merged,
    approvalStatuses: [...merged.approvalStatuses],
    approvalCommentPrefixes: [...merged.approvalCommentPrefixes],
    approvalCommentKeywords: [...merged.approvalCommentKeywords],
    implementationStatuses: [...merged.implementationStatuses],
    doneStatuses: [...merged.doneStatuses],
    frozenFields: [...merged.frozenFields],
    riskIssueTypes: [...merged.riskIssueTypes]
  };
}
