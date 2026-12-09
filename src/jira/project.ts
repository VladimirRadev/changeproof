/**
 * Project-level reads: the versions of a project (for the release picker and the Rovo
 * actions), the site URL (for evidence links where no browser context exists), the
 * calling user (who sealed a pack) and the project-admin check of the settings page.
 */
import { checkProjectKey } from '../core/ids';
import type { JiraProjectApi } from './api';
import type { RawVersion } from './raw-types';

export interface ProjectVersion {
  id: string;
  name: string;
  released: boolean;
  archived: boolean;
  /** `YYYY-MM-DD` or null. */
  releaseDate: string | null;
}

export class VersionNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VersionNotFoundError';
  }
}

export function mapProjectVersion(raw: RawVersion): ProjectVersion {
  return {
    id: String(raw.id ?? ''),
    name: raw.name ?? '',
    released: raw.released === true,
    archived: raw.archived === true,
    releaseDate: raw.releaseDate ?? null
  };
}

/** 0 = upcoming, 1 = released, 2 = archived. */
const group = (v: ProjectVersion): number => (v.archived ? 2 : v.released ? 1 : 0);
const NO_DATE = '9999-12-31';

function compareVersions(a: ProjectVersion, b: ProjectVersion): number {
  const byGroup = group(a) - group(b);
  if (byGroup !== 0) return byGroup;
  const da = a.releaseDate ?? (group(a) === 0 ? NO_DATE : '');
  const db = b.releaseDate ?? (group(b) === 0 ? NO_DATE : '');
  // Upcoming: soonest first. Released and archived: newest first.
  const byDate = group(a) === 0 ? da.localeCompare(db) : db.localeCompare(da);
  return byDate !== 0 ? byDate : a.name.localeCompare(b.name);
}

/** The versions of a project in picker order: upcoming, released, archived. */
export async function fetchProjectVersions(api: JiraProjectApi, projectKey: string): Promise<ProjectVersion[]> {
  const key = checkProjectKey(projectKey);
  const raw = await api.getProjectVersions(key);
  return raw.map(mapProjectVersion).sort(compareVersions);
}

function normalizeName(value: string, projectKey: string): string {
  let name = value.trim().toLowerCase();
  const prefix = `${projectKey.toLowerCase()} `;
  if (name.startsWith(prefix)) name = name.slice(prefix.length).trim();
  if (/^v\d/.test(name)) name = name.slice(1);
  return name;
}

/** Finds a version by id or by name (case-insensitive; "v2.4" and "PAY 2.4" also find "2.4"). */
export function findVersion(versions: readonly ProjectVersion[], projectKey: string, ref: string): ProjectVersion {
  const wanted = ref.trim();
  const byId = versions.find((v) => v.id === wanted);
  if (byId) return byId;
  const exact = versions.find((v) => v.name.trim().toLowerCase() === wanted.toLowerCase());
  if (exact) return exact;
  const loose = normalizeName(wanted, projectKey);
  const match = versions.find((v) => normalizeName(v.name, projectKey) === loose);
  if (match && loose !== '') return match;
  const names = versions.map((v) => v.name);
  throw new VersionNotFoundError(
    `Version ${JSON.stringify(wanted)} was not found in ${projectKey}. ` +
      (names.length > 0 ? `Versions: ${names.join(', ')}.` : 'The project has no versions.')
  );
}

/** The https origin of the Jira site, or '' when Jira does not give one. */
export async function fetchSiteUrl(api: JiraProjectApi): Promise<string> {
  const { baseUrl } = await api.getServerInfo();
  try {
    const url = new URL(baseUrl ?? '');
    return url.protocol === 'https:' ? url.origin : '';
  } catch {
    return '';
  }
}

export interface CurrentUser {
  accountId: string;
  displayName: string;
}

export async function fetchCurrentUser(api: JiraProjectApi): Promise<CurrentUser> {
  const me = await api.getMyself();
  if (!me.accountId) throw new Error('Jira returned no account id for the current user');
  return { accountId: me.accountId, displayName: me.displayName || me.accountId };
}

/**
 * True when the calling user may change the project's policy: a project administrator
 * (ADMINISTER_PROJECTS) or a Jira administrator (ADMINISTER), the same people Jira lets
 * open the project settings.
 */
export const NOT_ADMIN_ENABLE =
  'Only project administrators can enable ChangeProof. Ask one of them to turn it on in Space settings → Apps → ChangeProof.';
export const NOT_ADMIN_SEAL =
  'Only project administrators or Jira administrators can seal an evidence pack. Ask one of them to seal this release.';

export async function canAdministerProject(api: JiraProjectApi, projectKey: string): Promise<boolean> {
  const result = await api.getMyPermissions(checkProjectKey(projectKey), ['ADMINISTER_PROJECTS', 'ADMINISTER']);
  const has = (key: string): boolean => result.permissions?.[key]?.havePermission === true;
  return has('ADMINISTER_PROJECTS') || has('ADMINISTER');
}
