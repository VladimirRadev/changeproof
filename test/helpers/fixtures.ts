import { readFileSync } from 'node:fs';
import type { ChangeRecord } from '../../src/core/types';
import { buildChangeRecord, mapStatusCategories, mapVersion } from '../../src/jira/mapping';
import type { RawChangelogPage, RawCommentPage, RawIssue, RawRemoteLink, RawStatus, RawVersion } from '../../src/jira/raw-types';

/** Recorded from a real Jira Cloud site on 28 Nov 2026, then sanitized (host and account id replaced). */
export const FIXTURE_SITE = 'https://changeproof-test.atlassian.net';
export const FIXTURE_ACCOUNT = '557058:00000001-test-4000-8000-account00000';

export function fixture<T = unknown>(name: string): T {
  return JSON.parse(readFileSync(new URL(`../fixtures/jira/${name}`, import.meta.url), 'utf8')) as T;
}

export function fixtureRecord(key: 'CPT-1' | 'CPT-2'): ChangeRecord {
  const histories =
    key === 'CPT-1'
      ? [
          ...fixture<RawChangelogPage>('CPT-1.changelog.page0.json').values!,
          ...fixture<RawChangelogPage>('CPT-1.changelog.page1.json').values!
        ]
      : fixture<RawChangelogPage>('CPT-2.changelog.json').values!;
  const version = mapVersion(fixture<RawVersion>('version.json'));
  return buildChangeRecord({
    siteUrl: FIXTURE_SITE,
    issue: fixture<RawIssue>(`${key}.issue.json`),
    histories,
    comments: fixture<RawCommentPage>(`${key}.comments.json`).comments ?? [],
    remoteLinks: fixture<RawRemoteLink[]>(`${key}.remotelinks.json`),
    versions: new Map([[version.id, version]]),
    statusCategories: mapStatusCategories(fixture<RawStatus[]>('statuses.json'))
  });
}
