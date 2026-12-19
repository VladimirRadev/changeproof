/**
 * The parts of the Jira Cloud REST v3 payloads that ChangeProof reads. Every field is
 * optional because Jira omits fields the caller cannot see; the mapping is defensive.
 */

export interface RawUser {
  accountId?: string;
  displayName?: string;
  accountType?: string;
}

export interface RawStatusCategory {
  key?: string;
}

export interface RawStatus {
  id?: string;
  name?: string;
  statusCategory?: RawStatusCategory;
}

export interface RawVersion {
  id?: string | number;
  name?: string;
  description?: string;
  released?: boolean;
  archived?: boolean;
  releaseDate?: string;
}

export interface RawLinkedIssue {
  key?: string;
  fields?: {
    summary?: string;
    status?: RawStatus;
    issuetype?: { name?: string };
  };
}

export interface RawIssueLink {
  id?: string | number;
  type?: { name?: string; inward?: string; outward?: string };
  inwardIssue?: RawLinkedIssue;
  outwardIssue?: RawLinkedIssue;
}

export interface RawAttachment {
  id?: string | number;
  filename?: string;
  created?: string;
  author?: RawUser | null;
}

export interface RawIssueFields {
  summary?: string;
  status?: RawStatus;
  issuetype?: { name?: string };
  project?: { key?: string };
  created?: string;
  assignee?: RawUser | null;
  reporter?: RawUser | null;
  labels?: string[];
  description?: unknown;
  fixVersions?: RawVersion[];
  issuelinks?: RawIssueLink[];
  attachment?: RawAttachment[];
}

export interface RawIssue {
  id?: string | number;
  key?: string;
  fields?: RawIssueFields;
}

export interface RawHistoryItem {
  field?: string;
  fieldId?: string;
  from?: string | null;
  fromString?: string | null;
  to?: string | null;
  toString?: string | null;
}

export interface RawHistory {
  id?: string | number;
  author?: RawUser | null;
  created?: string;
  items?: RawHistoryItem[];
}

/** `GET /rest/api/3/issue/{key}/changelog` (PageBeanChangelog). */
export interface RawChangelogPage {
  startAt?: number;
  maxResults?: number;
  total?: number;
  isLast?: boolean;
  values?: RawHistory[];
}

export interface RawComment {
  id?: string | number;
  author?: RawUser | null;
  updateAuthor?: RawUser | null;
  created?: string;
  updated?: string;
  body?: unknown;
}

/** `GET /rest/api/3/issue/{key}/comment` (PageOfComments). */
export interface RawCommentPage {
  startAt?: number;
  maxResults?: number;
  total?: number;
  comments?: RawComment[];
}

/** One entry of `GET /rest/api/3/issue/{key}/remotelink`. */
export interface RawRemoteLink {
  id?: string | number;
  relationship?: string;
  object?: { url?: string; title?: string };
}

/** `POST /rest/api/3/search/jql` (enhanced search). */
export interface RawSearchPage {
  issues?: RawIssue[];
  nextPageToken?: string;
  isLast?: boolean;
}

/** `GET /rest/api/3/serverInfo`. */
export interface RawServerInfo {
  baseUrl?: string;
}

/** `GET /rest/api/3/mypermissions`. */
export interface RawMyPermissions {
  permissions?: Record<string, { havePermission?: boolean } | undefined>;
}

/** `GET /rest/api/3/issue/{key}/transitions` (one entry of `transitions`). */
export interface RawTransition {
  id?: string;
  name?: string;
  to?: RawStatus;
}

/** `GET /rest/api/3/project/{key}/statuses` (one entry per work item type). */
export interface RawIssueTypeStatuses {
  id?: string;
  name?: string;
  subtask?: boolean;
  statuses?: RawStatus[];
}
