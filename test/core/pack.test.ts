import { describe, expect, it } from 'vitest';
import { evaluateRelease } from '../../src/core/evaluate';
import { buildPackSnapshot, diffPacks, filterPack, fingerprintPack, PACK_SCHEMA, type PackSnapshot } from '../../src/core/pack';
import { DEFAULT_POLICY, resolvePolicy, type Policy } from '../../src/core/policy';
import type { ChangeRecord } from '../../src/core/types';
import { alice, AS_OF, auditReadyRecord, edit, record, transition } from '../helpers/records';

const version = { id: '10020', name: '2.4', releaseDate: '2026-11-20' };

function pack(records: ChangeRecord[], policy: Policy = DEFAULT_POLICY, asOf = AS_OF): PackSnapshot {
  return buildPackSnapshot({ projectKey: 'PAY', version, policy, release: evaluateRelease(records, policy, { asOf }) });
}

describe('buildPackSnapshot', () => {
  it('captures the release, the policy and one compact entry per change', () => {
    const snapshot = pack([auditReadyRecord({ key: 'PAY-1' })]);
    expect(snapshot.schema).toBe(PACK_SCHEMA);
    expect(snapshot.projectKey).toBe('PAY');
    expect(snapshot.version).toEqual(version);
    expect(snapshot.policy).toEqual(DEFAULT_POLICY);
    expect(snapshot.summary).toMatchObject({ total: 1, auditReady: 1, auditReadyPercent: 100, sodViolations: 0 });
    expect(snapshot.changes).toEqual([
      expect.objectContaining({
        key: 'PAY-1',
        verdict: 'AUDIT_READY',
        assignee: { accountId: 'acc-alice', displayName: 'Alice Author' },
        approval: {
          by: { accountId: 'acc-bob', displayName: 'Bob Approver' },
          at: '2026-11-05T10:00:00.000Z',
          source: 'transition',
          detail: 'Approved'
        }
      })
    ]);
    const c4 = snapshot.changes[0]?.controls.find((c) => c.id === 'C4');
    expect(c4).toEqual({ id: 'C4', status: 'PASS', evidence: expect.any(String), findings: [] });
  });

  it('does not depend on the evaluation instant when nothing time-based changed', () => {
    expect(fingerprintPack(pack([auditReadyRecord()], DEFAULT_POLICY, '2026-11-28T00:00:00.000Z'))).toBe(
      fingerprintPack(pack([auditReadyRecord()], DEFAULT_POLICY, '2026-12-28T00:00:00.000Z'))
    );
  });
});

describe('filterPack (finding 10)', () => {
  it('keeps only the work items the viewer may see and recounts the summary', () => {
    const selfApproved = auditReadyRecord({
      key: 'PAY-2',
      history: [transition('2026-11-02T08:00:00.000Z', alice, 'To Do', 'In Progress'), transition('2026-11-05T10:00:00.000Z', alice, 'In Review', 'Approved')]
    });
    const full = pack([auditReadyRecord({ key: 'PAY-1' }), selfApproved, record({ key: 'PAY-3' })]);
    const visible = filterPack(full, new Set(['PAY-1', 'PAY-3']));
    expect(visible.changes.map((c) => c.key)).toEqual(['PAY-1', 'PAY-3']);
    expect(visible.summary).toEqual(pack([auditReadyRecord({ key: 'PAY-1' }), record({ key: 'PAY-3' })]).summary);
    expect(visible.summary).toMatchObject({ total: 2, auditReady: 1, auditReadyPercent: 50, sodViolations: 0 });
    expect(filterPack(full, new Set(['PAY-1', 'PAY-2', 'PAY-3']))).toEqual(full);
    expect(filterPack(full, new Set()).summary).toMatchObject({ total: 0, auditReadyPercent: null });
  });
});

describe('fingerprintPack', () => {
  it('is a SHA-256 hex digest that is stable for the same evidence', () => {
    const a = fingerprintPack(pack([auditReadyRecord({ key: 'PAY-1' }), record({ key: 'PAY-2' })]));
    const b = fingerprintPack(pack([record({ key: 'PAY-2' }), auditReadyRecord({ key: 'PAY-1' })]));
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(b);
  });

  it('does not depend on Teamwork Graph data, which differs per viewer and per moment', () => {
    const pullRequests = [{ number: '#1', title: 't', status: 'OPEN', url: null, author: { id: 'a', name: 'A' }, reviewers: [] }];
    const codeActivity = { ok: true as const, pullRequests, deployments: [] };
    expect(fingerprintPack(pack([{ ...auditReadyRecord(), codeActivity }]))).toBe(fingerprintPack(pack([auditReadyRecord()])));
  });

  it('changes when any evidence changes', () => {
    const edited = auditReadyRecord();
    edited.history.push(edit('2026-11-07T09:00:00.000Z', alice, 'summary', 'a', 'b'));
    expect(fingerprintPack(pack([auditReadyRecord()]))).not.toBe(fingerprintPack(pack([edited])));
  });
});

describe('diffPacks', () => {
  it('reports no drift for identical evidence', () => {
    const diff = diffPacks(pack([auditReadyRecord()]), pack([auditReadyRecord()]));
    expect(diff).toEqual({ identical: true, added: [], removed: [], changed: [], summary: [], policy: [], version: [] });
  });

  it('reports changes added to and removed from the release', () => {
    const sealed = pack([auditReadyRecord({ key: 'PAY-1' }), record({ key: 'PAY-2' })]);
    const current = pack([auditReadyRecord({ key: 'PAY-1' }), record({ key: 'PAY-3' })]);
    const diff = diffPacks(sealed, current);
    expect(diff.identical).toBe(false);
    expect(diff.added).toEqual(['PAY-3']);
    expect(diff.removed).toEqual(['PAY-2']);
  });

  it('reports each changed control field of a change', () => {
    const edited = auditReadyRecord();
    edited.history.push(edit('2026-11-07T09:00:00.000Z', alice, 'summary', 'a', 'b'));
    const diff = diffPacks(pack([auditReadyRecord()]), pack([edited]));
    expect(diff.changed).toHaveLength(1);
    expect(diff.changed[0]?.key).toBe('PAY-1');
    const paths = diff.changed[0]?.changes.map((c) => c.path);
    expect(paths).toEqual(['controls.C4.evidence', 'controls.C4.findings', 'controls.C4.status', 'verdict']);
    expect(diff.changed[0]?.changes.find((c) => c.path === 'controls.C4.status')).toEqual({
      path: 'controls.C4.status',
      before: 'PASS',
      after: 'FAIL'
    });
    expect(diff.summary.map((s) => s.path)).toContain('auditReady');
  });

  it('reports a policy change', () => {
    const diff = diffPacks(pack([auditReadyRecord()]), pack([auditReadyRecord()], resolvePolicy({ emergencyFollowUpDays: 5 })));
    expect(diff.policy).toEqual([{ path: 'emergencyFollowUpDays', before: 3, after: 5 }]);
    expect(diff.identical).toBe(false);
  });

  it('reports a change of the version details', () => {
    const sealed = pack([auditReadyRecord()]);
    const current: PackSnapshot = { ...sealed, version: { ...sealed.version, releaseDate: '2026-11-27' } };
    expect(diffPacks(sealed, current).version).toEqual([{ path: 'releaseDate', before: '2026-11-20', after: '2026-11-27' }]);
  });

  it('reports values that appear or disappear', () => {
    const sealed = pack([auditReadyRecord()]);
    const current: PackSnapshot = {
      ...sealed,
      changes: sealed.changes.map((c) => ({ ...c, approval: null }))
    };
    const changes = diffPacks(sealed, current).changed[0]?.changes ?? [];
    expect(changes.find((c) => c.path === 'approval.at')).toEqual({ path: 'approval.at', before: '2026-11-05T10:00:00.000Z', after: undefined });
  });

  it('refuses to compare packs of different schemas', () => {
    const sealed = pack([auditReadyRecord()]);
    const other = { ...sealed, schema: 'changeproof.evidence-pack/0' } as unknown as PackSnapshot;
    expect(() => diffPacks(other, sealed)).toThrow(/schema/i);
  });
});
