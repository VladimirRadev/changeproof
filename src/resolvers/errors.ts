/** Turns any failure into one plain sentence for the person using the page. */
import { JiraApiError } from '../jira/api';
import { PageLimitError, ReleaseTooLargeError } from '../jira/fetch';
import { VersionNotFoundError } from '../jira/project';
import { NoSealError, SealIntegrityError } from '../service/release-service';

export function describeError(error: unknown): string {
  if (error instanceof JiraApiError) {
    if (error.status === 401 || error.status === 403) return 'You do not have permission to read this project in Jira.';
    if (error.status === 404) return 'Jira could not find this project or version, or you cannot see it.';
    if (error.status === 429) return 'Jira is rate-limiting requests right now. Try again in a minute.';
    return `Jira answered HTTP ${error.status}. Try again in a moment.`;
  }
  if (
    error instanceof VersionNotFoundError ||
    error instanceof NoSealError ||
    error instanceof SealIntegrityError ||
    error instanceof ReleaseTooLargeError ||
    error instanceof PageLimitError
  ) {
    return error.message;
  }
  return 'ChangeProof could not complete this request. Try again; if it keeps failing, check the app logs.';
}

export const errorDetail = (error: unknown): unknown => (error instanceof Error ? `${error.name}: ${error.message}` : error);
