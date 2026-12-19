import { describe, expect, it } from 'vitest';
import { summarizeDrift } from '../../src/core/drift';
import { evaluateRelease } from '../../src/core/evaluate';
import { buildPackSnapshot, diffPacks, type PackSnapshot } from '../../src/core/pack';
import { DEFAULT_POLICY, resolvePolicy, type Policy } from '../../src/core/policy';
import type { ChangeRecord } from '../../src/core/types';
import { alice, AS_OF, auditReadyRecord, edit, record, transition } from '../helpers/records';

const version = { id: '10020', name: '2.4', releaseDate: '2026-12-10' };

function pack(records: ChangeRecord[], policy: Policy = DEFAULT_POLICY, releaseDate = version.releaseDate, asOf = AS_OF): PackSnapshot {
  return buildPackSnapshot({
    projectKey: 'PAY',
    version: { ...version, releaseDate },
    policy,
    release: evaluateRelease(records, policy, { asOf })
  });
}

describe('summarizeDrift', () => {
  it('reports no drift for identical packs', () => {
    const sealed = pack([auditReadyRecord({ key: 'PAY-1' })]);
    expect(summarizeDrift(diffPacks(sealed, sealed))).toEqual({
      identical: true,
      added: [],
      removed: [],
      verdictChanges: [],
      controlChanges: [],
      evidenceChanges: [],
      timeBased: [],
      summaryChanges: [],
      policyChanged: false,
      versionChanges: []
    });
  });

  it('leaves a control that did not exist when the pack was sealed out of the comparison', () => {
    const current = pack([auditReadyRecord({ key: 'PAY-1' })]);
    const { C8: _c8, ...perControl } = current.summary.perControl;
    const sealed = {
      ...current,
      summary: { ...current.summary, perControl },
      changes: current.changes.map((c) => ({ ...c, controls: c.controls.filter((control) => control.id !== 'C8') }))
    } as PackSnapshot;
    expect(summarizeDrift(diffPacks(sealed, current)).identical).toBe(true);
  });

  it('names added and removed changes, changed verdicts and changed control statuses', () => {
    const one = auditReadyRecord({ key: 'PAY-1' });
    const sealed = pack([one, auditReadyRecord({ key: 'PAY-2' })]);
    const editedLater = { ...one, history: [...one.history, edit('2026-11-20T09:00:00.000Z', alice, 'summary', 'Old', 'New')] };
    const current = pack([editedLater, auditReadyRecord({ key: 'PAY-3' })]);

    const drift = summarizeDrift(diffPacks(sealed, current));
    expect(drift.identical).toBe(false);
    expect(drift.added).toEqual(['PAY-3']);
    expect(drift.removed).toEqual(['PAY-2']);
    expect(drift.verdictChanges).toEqual([{ key: 'PAY-1', before: 'AUDIT_READY', after: 'NOT_READY' }]);
    expect(drift.controlChanges).toEqual([{ key: 'PAY-1', control: 'C4', before: 'PASS', after: 'FAIL', timeBased: false }]);
    expect(drift.timeBased).toEqual([]);
    expect(drift.evidenceChanges).toEqual([]);
    expect(drift.summaryChanges).toContain('auditReady');
  });

  it('lists changes whose evidence changed without a status change', () => {
    const sealed = pack([auditReadyRecord({ key: 'PAY-1' })]);
    const current = pack([auditReadyRecord({ key: 'PAY-1', summary: 'Renamed change' })]);
    const drift = summarizeDrift(diffPacks(sealed, current));
    expect(drift.verdictChanges).toEqual([]);
    expect(drift.controlChanges).toEqual([]);
    expect(drift.evidenceChanges).toEqual(['PAY-1']);
  });

  it('labels drift caused only by time passing (the C7 window closing) as time-based (finding 18)', () => {
    const emergency = record({
      key: 'PAY-14',
      labels: ['emergency-change'],
      status: 'Done',
      statusCategory: 'done',
      history: [
        transition('2026-11-26T09:00:00.000Z', alice, 'To Do', 'In Progress'),
        transition('2026-11-26T10:00:00.000Z', alice, 'In Progress', 'Done')
      ]
    });
    const sealed = pack([emergency]);
    const later = pack([emergency], DEFAULT_POLICY, version.releaseDate, '2026-11-30T00:00:00.000Z');
    const drift = summarizeDrift(diffPacks(sealed, later));
    expect(drift.controlChanges).toEqual([{ key: 'PAY-14', control: 'C7', before: 'WARN', after: 'FAIL', timeBased: true }]);
    expect(drift.timeBased).toEqual(['PAY-14']);
    expect(drift.evidenceChanges).toEqual([]);

    const approvedLate = { ...emergency, comments: [] };
    approvedLate.history = [...emergency.history, transition('2026-11-29T11:00:00.000Z', alice, 'Done', 'Approved')];
    const changed = summarizeDrift(diffPacks(sealed, pack([approvedLate], DEFAULT_POLICY, version.releaseDate, '2026-11-30T00:00:00.000Z')));
    expect(changed.timeBased).toEqual([]);
  });

  it('flags a different policy and a moved release date', () => {
    const sealed = pack([auditReadyRecord({ key: 'PAY-1' })]);
    const current = pack([auditReadyRecord({ key: 'PAY-1' })], resolvePolicy({ testedLabel: 'qa' }), '2026-12-11');
    const drift = summarizeDrift(diffPacks(sealed, current));
    expect(drift.policyChanged).toBe(true);
    expect(drift.versionChanges).toEqual([{ path: 'releaseDate', before: '2026-12-10', after: '2026-12-11' }]);
  });
});
