/**
 * Normalized, framework-free model of one Jira work item ("change") and of the
 * results ChangeProof computes from it. Nothing here knows about Forge or about
 * the Jira REST payload shapes; `src/jira/` maps raw REST JSON into these types.
 *
 * All timestamps are ISO 8601 strings with an explicit offset (`Z` or `+hh:mm` /
 * `+hhmm`). They are compared as instants (epoch milliseconds), never as text.
 */

/** Kind of Atlassian account. Only `atlassian` accounts are people who can approve. */
export type AccountType = 'atlassian' | 'app' | 'customer' | 'unknown';

export interface Person {
  accountId: string;
  displayName: string;
  accountType: AccountType;
}

/** Jira status category key; `unknown` when the adapter could not resolve it. */
export type StatusCategory = 'new' | 'indeterminate' | 'done' | 'unknown';

/** One field change inside a changelog entry. */
export interface FieldChange {
  /** Changelog field name as Jira reports it, e.g. `status`, `summary`, `Fix Version`. */
  field: string;
  /** Changelog field id when Jira provides it, e.g. `status`, `fixVersions`. */
  fieldId?: string;
  /** Raw old value (an id for status, an account id for assignee). */
  from: string | null;
  /** Human-readable old value. */
  fromText: string | null;
  to: string | null;
  toText: string | null;
  /** Status category of the target status (status changes only). */
  toCategory?: StatusCategory;
}

/** One changelog entry: everything one person changed in one save. */
export interface HistoryEvent {
  id: string;
  at: string;
  author: Person | null;
  changes: FieldChange[];
}

export interface IssueComment {
  id: string;
  author: Person | null;
  created: string;
  /** Last edit time, or null when the comment was never edited. */
  updated: string | null;
  /** Who made the last edit (Jira `updateAuthor`); null or absent when unknown. */
  updateAuthor?: Person | null;
  /** Plain text of the comment body. */
  body: string;
}

export interface LinkedIssue {
  key: string;
  summary: string;
  issueType: string;
  status: string;
  statusCategory: StatusCategory;
}

export interface IssueLink {
  id: string;
  /** Link type name, e.g. `Blocks`, `Tests`. */
  type: string;
  /** Relation as read from this issue, e.g. `is tested by`. */
  relation: string;
  direction: 'inward' | 'outward';
  issue: LinkedIssue;
}

export interface RemoteLink {
  id: string;
  url: string;
  title: string;
  /** Jira's relationship text, e.g. `Wiki Page`, or `mentioned in` for a page that only mentions the item. */
  relationship?: string;
}

export interface Attachment {
  id: string;
  filename: string;
  created: string;
  author: Person | null;
}

export interface FixVersion {
  id: string;
  name: string;
  released: boolean;
  /** Calendar date `YYYY-MM-DD`, or null when no release date is set. */
  releaseDate: string | null;
}

/** A person as a code host reports them through Teamwork Graph (`id` is an identity ARI). */
export interface CodePerson {
  id: string;
  name: string;
}

/** A pull request linked to the work item, from Teamwork Graph. */
export interface PullRequest {
  /** The host's display id, e.g. `#1`. */
  number: string;
  title: string;
  /** OPEN, MERGED, DECLINED, DRAFT or UNKNOWN. */
  status: string;
  url: string | null;
  author: CodePerson | null;
  /** approvalStatus: APPROVED, NEEDSWORK or UNAPPROVED. */
  reviewers: (CodePerson & { approvalStatus: string })[];
}

/** A deployment linked to the work item, from Teamwork Graph. */
export interface Deployment {
  /** Environment name, e.g. `production`. */
  environment: string;
  /** DEVELOPMENT, TESTING, STAGING, PRODUCTION or UNMAPPED. */
  environmentType: string;
  /** e.g. SUCCESSFUL, FAILED, IN_PROGRESS, CANCELLED, ROLLED_BACK. */
  state: string;
  /** Last update time, or null when the graph has none. */
  at: string | null;
  url: string | null;
}

/** What Teamwork Graph links to the work item, or why there is no data. */
export type CodeActivity =
  /** pullRequestsIncomplete: a fixed reason why the list may miss pull requests (then C8 can never pass). */
  | { ok: true; pullRequests: PullRequest[]; deployments: Deployment[]; pullRequestsIncomplete?: string }
  | { ok: false; reason: string };

/** Everything ChangeProof needs to know about one work item. */
export interface ChangeRecord {
  key: string;
  id: string;
  projectKey: string;
  summary: string;
  /** Browser URL of the work item, e.g. `https://acme.atlassian.net/browse/PAY-12`. */
  url: string;
  /** Site base URL without a trailing slash, used to build evidence links. */
  siteUrl: string;
  issueType: string;
  status: string;
  statusCategory: StatusCategory;
  created: string;
  reporter: Person | null;
  assignee: Person | null;
  labels: string[];
  /** Plain text of the description. */
  description: string;
  /** Every URL found in the description (links and smart-link cards). */
  descriptionLinks: string[];
  fixVersions: FixVersion[];
  /** Changelog entries, oldest first. */
  history: HistoryEvent[];
  comments: IssueComment[];
  issueLinks: IssueLink[];
  remoteLinks: RemoteLink[];
  attachments: Attachment[];
  /** Pull requests and deployments from Teamwork Graph; absent when the graph was not read (no signed-in user). */
  codeActivity?: CodeActivity;
}

/** The controls of the audit-ready verdict, the sealed pack, its fingerprint, drift and export. */
export type ControlId = 'C1' | 'C2' | 'C3' | 'C4' | 'C5' | 'C6' | 'C7';

export const CONTROL_IDS: readonly ControlId[] = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7'];

/** C8 (code reviewed, from Teamwork Graph) is supplementary: shown, never part of the verdict or a pack. */
export type CheckId = ControlId | 'C8';

export const SUPPLEMENTARY_NOTE = 'Supplementary (not in the audit-ready verdict)';

/** `NA` = not applicable to this change. */
export type ControlStatus = 'PASS' | 'FAIL' | 'WARN' | 'NA';

export interface EvidenceLink {
  label: string;
  url: string;
}

export interface ControlResult<Id extends CheckId = ControlId> {
  id: Id;
  title: string;
  status: ControlStatus;
  /** One human-readable sentence: who, when, why. */
  evidence: string;
  /** Itemised facts behind the verdict, e.g. each edit after approval. */
  findings: string[];
  links: EvidenceLink[];
  /**
   * The same evidence and findings without any text typed by Jira users (comment excerpts,
   * edited values, link titles, file names); present only when the evidence quotes such text.
   * The Rovo actions send this version, so the model never reads user text as app evidence.
   */
  redacted?: { evidence: string; findings: string[] };
  /** The user-typed text quoted in `evidence` / `findings`, for the actions' untrustedText fields. */
  userText?: string[];
  /**
   * The status this control has without a label that was added too late (core/labels.ts), so the
   * next step addresses the real gap; never part of a sealed pack.
   */
  withoutLabel?: ControlStatus;
  /** What a person can do about a FAIL or WARN (core/next-step.ts); never part of a sealed pack. */
  nextStep?: string;
}

/** An approval found in the history: a transition into an approval status, or an approval comment. */
export interface Approval {
  source: 'transition' | 'comment';
  by: Person | null;
  at: string;
  atMs: number;
  /** Changelog entry id (transition) or comment id. */
  ref: string;
  /** Target status name, or the first line of the comment. */
  detail: string;
}

export type Verdict = 'AUDIT_READY' | 'NOT_READY';

export interface ChangeEvaluation {
  issueKey: string;
  summary: string;
  url: string;
  status: string;
  assignee: Person | null;
  /** The approval of record (earliest independent valid approval, else earliest valid), or null. */
  approval: Approval | null;
  verdict: Verdict;
  controls: ControlResult[];
  /** The work item's Teamwork Graph data, when it was read (shown in the issue panel). */
  code?: CodeActivity;
  /** C8, supplementary: never part of `verdict` or `controls`, so never in a pack, its fingerprint, drift or export. */
  codeReview?: ControlResult<'C8'>;
  /** Instant the evaluation refers to (matters for time windows such as C7). */
  asOf: string;
}

export type StatusCounts = Record<ControlStatus, number>;

export interface ReleaseGap {
  issueKey: string;
  control: ControlId;
  status: 'FAIL' | 'WARN';
  evidence: string;
}

export interface ReleaseEvaluation {
  total: number;
  auditReady: number;
  /** Rounded percentage of audit-ready changes; null when the release has no changes. */
  auditReadyPercent: number | null;
  /** Number of changes failing C2 (segregation of duties). */
  sodViolations: number;
  /** Number of changes failing C4 (edited after approval). */
  editsAfterApproval: number;
  perControl: Record<ControlId, StatusCounts>;
  gaps: ReleaseGap[];
  changes: ChangeEvaluation[];
}
