import { describe, expect, it } from 'vitest';
import { checkApprovedBeforeRelease } from '../../../src/core/controls/c3-approved-before-release';
import { resolvePolicy } from '../../../src/core/policy';
import { alice, auditReadyRecord, bob, comment, record, SITE, transition, version } from '../../helpers/records';
import { run } from '../../helpers/run-control';

describe('C3 approved before release', () => {
  it('PASS: approval before the fixVersion release date, with a link to the version', () => {
    const result = run(checkApprovedBeforeRelease, auditReadyRecord());
    expect(result).toMatchObject({ id: 'C3', title: 'Approved before release', status: 'PASS' });
    expect(result.evidence).toBe('Approved on 2026-11-05 10:00 UTC, before release 2.4 (2026-11-20, end of day UTC).');
    expect(result.links).toEqual([{ label: 'Release 2.4', url: `${SITE}/projects/PAY/versions/v-2.4` }]);
  });

  it('WARN: approved before the release date but after it was first moved to Done (finding 7, reviewer F8)', () => {
    const r = auditReadyRecord({
      history: [
        transition('2026-11-02T08:00:00.000Z', alice, 'To Do', 'In Progress'),
        transition('2026-11-06T09:30:00.000Z', alice, 'In Progress', 'Done'),
        transition('2026-11-19T10:00:00.000Z', bob, 'Done', 'Approved')
      ]
    });
    const result = run(checkApprovedBeforeRelease, r);
    expect(result.status).toBe('WARN');
    expect(result.evidence).toBe(
      'Approved on 2026-11-19 10:00 UTC, before release 2.4 (2026-11-20, end of day UTC), but after it was first moved to "Done" ' +
        'on 2026-11-06 09:30 UTC; confirm it was not deployed before the approval.'
    );
    expect(result.links).toEqual([{ label: 'Release 2.4', url: `${SITE}/projects/PAY/versions/v-2.4` }]);
  });

  it('PASS: approval on the release day itself counts as before release', () => {
    const r = auditReadyRecord({
      fixVersions: [version('2.4', '2026-11-05')],
      history: [transition('2026-11-05T23:59:00.000Z', bob, 'In Review', 'Approved')]
    });
    expect(run(checkApprovedBeforeRelease, r).status).toBe('PASS');
  });

  it('FAIL: approval after the release date', () => {
    const r = auditReadyRecord({ fixVersions: [version('2.3', '2026-11-04', true)] });
    const result = run(checkApprovedBeforeRelease, r);
    expect(result.status).toBe('FAIL');
    expect(result.evidence).toBe('Approved on 2026-11-05 10:00 UTC, after release 2.3 (2026-11-04, end of day UTC).');
  });

  it('uses the earliest release date when the change ships in several versions', () => {
    const r = auditReadyRecord({ fixVersions: [version('2.5', '2026-12-01'), version('2.4.1', '2026-11-03'), version('3.0', null)] });
    const result = run(checkApprovedBeforeRelease, r);
    expect(result.status).toBe('FAIL');
    expect(result.evidence).toContain('release 2.4.1 (2026-11-03');
  });

  it('applies the release day in the configured time zone', () => {
    // 23:30 UTC on 20 Nov is already 21 Nov in Sofia, so it is after a Sofia release day of 20 Nov.
    const r = auditReadyRecord({
      fixVersions: [version('2.4', '2026-11-20')],
      history: [transition('2026-11-20T23:30:00.000Z', bob, 'In Review', 'Approved')]
    });
    expect(run(checkApprovedBeforeRelease, r).status).toBe('PASS');
    const sofia = run(checkApprovedBeforeRelease, r, resolvePolicy({ releaseTimeZone: 'Europe/Sofia' }));
    expect(sofia.status).toBe('FAIL');
    expect(sofia.evidence).toContain('end of day Europe/Sofia');
  });

  it('PASS: without a release date, approval before the first Done transition', () => {
    const r = auditReadyRecord({ fixVersions: [] });
    const result = run(checkApprovedBeforeRelease, r);
    expect(result.status).toBe('PASS');
    expect(result.evidence).toBe('Approved on 2026-11-05 10:00 UTC, before it was first moved to "Done" on 2026-11-06 09:30 UTC.');
  });

  it('FAIL: without a release date, approval after the first Done transition', () => {
    const r = record({
      history: [
        transition('2026-11-02T08:00:00.000Z', alice, 'To Do', 'In Progress'),
        transition('2026-11-04T08:00:00.000Z', alice, 'In Progress', 'Done')
      ],
      comments: [comment('2026-11-05T10:00:00.000Z', bob, 'Approved retroactively')]
    });
    const result = run(checkApprovedBeforeRelease, r);
    expect(result.status).toBe('FAIL');
    expect(result.evidence).toBe('Approved on 2026-11-05 10:00 UTC, after it was first moved to "Done" on 2026-11-04 08:00 UTC.');
  });

  it('WARN: no release date and not Done yet', () => {
    const r = record({ history: [transition('2026-11-05T10:00:00.000Z', bob, 'In Review', 'Approved')] });
    const result = run(checkApprovedBeforeRelease, r);
    expect(result.status).toBe('WARN');
    expect(result.evidence).toBe(
      'Approved on 2026-11-05 10:00 UTC, but there is no release date and the change is not Done yet, so release timing cannot be checked.'
    );
  });

  it('N/A: no valid approval', () => {
    expect(run(checkApprovedBeforeRelease, record()).status).toBe('NA');
  });

  it('N/A: emergency changes are checked by C7 instead', () => {
    const result = run(checkApprovedBeforeRelease, auditReadyRecord({ labels: ['emergency-change'] }));
    expect(result.status).toBe('NA');
    expect(result.evidence).toBe('Emergency change: approval after release is allowed and checked by C7.');
  });
});
