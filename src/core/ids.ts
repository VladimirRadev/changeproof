/** Validation of the identifiers that end up in storage keys, JQL and REST paths. */

/** Jira project keys: a letter, then letters, digits or underscores. */
const PROJECT_KEY = /^[A-Z][A-Z0-9_]{0,49}$/i;

/** Returns the project key in upper case, or throws for anything that is not a project key. */
export function checkProjectKey(projectKey: string): string {
  if (typeof projectKey !== 'string' || !PROJECT_KEY.test(projectKey)) {
    throw new Error(`Invalid project key: ${JSON.stringify(projectKey)}`);
  }
  return projectKey.toUpperCase();
}
