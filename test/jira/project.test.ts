import { describe, expect, it } from 'vitest';
import type { JiraProjectApi } from '../../src/jira/api';
import {
  canAdministerProject,
  fetchCurrentUser,
  fetchProjectVersions,
  fetchSiteUrl,
  findVersion,
  mapProjectVersion,
  VersionNotFoundError
} from '../../src/jira/project';
import type { RawVersion } from '../../src/jira/raw-types';

const raw = (id: string, name: string, extra: Partial<RawVersion> = {}): RawVersion => ({ id, name, released: false, archived: false, ...extra });

function projectApi(overrides: Partial<JiraProjectApi> = {}): JiraProjectApi {
  return {
    getProjectVersions: async () => [],
    getMyself: async () => ({ accountId: 'acc-me', displayName: 'Me Myself', accountType: 'atlassian' }),
    getServerInfo: async () => ({ baseUrl: 'https://acme.atlassian.net/' }),
    getMyPermissions: async () => ({ permissions: { ADMINISTER_PROJECTS: { havePermission: true } } }),
    countIssuesAsApp: async () => ({ count: 0, isLast: true }),
    ...overrides
  };
}

describe('mapProjectVersion', () => {
  it('maps the fields the version picker needs and tolerates missing ones', () => {
    expect(mapProjectVersion(raw('10', '2.4', { releaseDate: '2026-12-10', description: 'Payments' }))).toEqual({
      id: '10',
      name: '2.4',
      released: false,
      archived: false,
      releaseDate: '2026-12-10'
    });
    expect(mapProjectVersion({})).toEqual({ id: '', name: '', released: false, archived: false, releaseDate: null });
  });
});

describe('fetchProjectVersions', () => {
  it('lists unreleased versions first (soonest first), then released (newest first), then archived', async () => {
    const api = projectApi({
      getProjectVersions: async (key) => {
        expect(key).toBe('PAY');
        return [
          raw('1', '2.2', { released: true, releaseDate: '2026-10-01' }),
          raw('2', '2.3', { released: true, releaseDate: '2026-11-28' }),
          raw('3', '2.5'),
          raw('4', '2.4', { releaseDate: '2026-12-10' }),
          raw('5', '1.0', { released: true, archived: true, releaseDate: '2025-01-01' }),
          raw('6', 'Backlog dump', { released: true })
        ];
      }
    });
    expect((await fetchProjectVersions(api, 'PAY')).map((v) => v.name)).toEqual(['2.4', '2.5', '2.3', '2.2', 'Backlog dump', '1.0']);
  });

  it('rejects an invalid project key without calling Jira', async () => {
    await expect(fetchProjectVersions(projectApi(), 'PAY; DROP')).rejects.toThrow('Invalid project key');
  });
});

describe('findVersion', () => {
  const versions = [
    { id: '10', name: '2.4', released: false, archived: false, releaseDate: null },
    { id: '11', name: 'Payments 2.5', released: false, archived: false, releaseDate: null }
  ];

  it('finds a version by id, by exact name, ignoring case, a "v" prefix or the project key', () => {
    expect(findVersion(versions, 'PAY', '10').name).toBe('2.4');
    expect(findVersion(versions, 'PAY', ' 2.4 ').id).toBe('10');
    expect(findVersion(versions, 'PAY', 'v2.4').id).toBe('10');
    expect(findVersion(versions, 'PAY', 'PAY 2.4').id).toBe('10');
    expect(findVersion(versions, 'PAY', 'payments 2.5').id).toBe('11');
  });

  it('names the versions that exist when nothing matches', () => {
    expect(() => findVersion(versions, 'PAY', '9.9')).toThrow(VersionNotFoundError);
    expect(() => findVersion(versions, 'PAY', '')).toThrow('Version "" was not found in PAY. Versions: 2.4, Payments 2.5.');
    expect(() => findVersion([], 'PAY', '2.4')).toThrow('Version "2.4" was not found in PAY. The project has no versions.');
  });
});

describe('fetchSiteUrl', () => {
  it('returns the https origin of the site without a trailing slash', async () => {
    expect(await fetchSiteUrl(projectApi())).toBe('https://acme.atlassian.net');
  });

  it('returns an empty string when Jira gives no usable https URL', async () => {
    expect(await fetchSiteUrl(projectApi({ getServerInfo: async () => ({}) }))).toBe('');
    expect(await fetchSiteUrl(projectApi({ getServerInfo: async () => ({ baseUrl: 'http://insecure.example' }) }))).toBe('');
    expect(await fetchSiteUrl(projectApi({ getServerInfo: async () => ({ baseUrl: 'not a url' }) }))).toBe('');
  });
});

describe('fetchCurrentUser', () => {
  it('returns the account id and display name of the calling user', async () => {
    expect(await fetchCurrentUser(projectApi())).toEqual({ accountId: 'acc-me', displayName: 'Me Myself' });
  });

  it('fails when Jira returns no account', async () => {
    await expect(fetchCurrentUser(projectApi({ getMyself: async () => ({}) }))).rejects.toThrow('no account id');
  });

  it('falls back to the account id when the display name is hidden', async () => {
    expect(await fetchCurrentUser(projectApi({ getMyself: async () => ({ accountId: 'acc-x' }) }))).toEqual({
      accountId: 'acc-x',
      displayName: 'acc-x'
    });
  });
});

describe('canAdministerProject', () => {
  it('asks Jira for the ADMINISTER_PROJECTS permission of the calling user in that project', async () => {
    const asked: string[] = [];
    const api = projectApi({
      getMyPermissions: async (key, permissions) => {
        asked.push(`${key}:${permissions.join(',')}`);
        return { permissions: { ADMINISTER_PROJECTS: { havePermission: false } } };
      }
    });
    expect(await canAdministerProject(api, 'PAY')).toBe(false);
    expect(asked).toEqual(['PAY:ADMINISTER_PROJECTS,ADMINISTER']);
    expect(await canAdministerProject(projectApi(), 'PAY')).toBe(true);
    expect(await canAdministerProject(projectApi({ getMyPermissions: async () => ({}) }), 'PAY')).toBe(false);
  });

  it('also accepts Jira administrators, who can open every project settings page', async () => {
    const api = projectApi({
      getMyPermissions: async () => ({
        permissions: { ADMINISTER_PROJECTS: { havePermission: false }, ADMINISTER: { havePermission: true } }
      })
    });
    expect(await canAdministerProject(api, 'PAY')).toBe(true);
  });
});
