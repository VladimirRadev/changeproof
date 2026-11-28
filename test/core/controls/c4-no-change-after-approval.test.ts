import { describe, expect, it } from 'vitest';
import { checkNoChangeAfterApproval } from '../../../src/core/controls/c4-no-change-after-approval';
import { resolvePolicy } from '../../../src/core/policy';
import type { HistoryEvent } from '../../../src/core/types';
import { alice, auditReadyRecord, bob, carol, edit, record, transition } from '../../helpers/records';
import { run } from '../../helpers/run-control';

const approvedAt = '2026-11-05T10:00:00.000Z';

function withHistory(...extra: HistoryEvent[]) {
  const base = auditReadyRecord();
  return { ...base, history: [...base.history, ...extra] };
}

describe('C4 no change after approval', () => {
  it('PASS: nothing frozen changed after the approval', () => {
    const r = withHistory(
      edit('2026-11-04T09:00:00.000Z', alice, 'description', 'old', 'new', 'description'),
      edit('2026-11-07T09:00:00.000Z', alice, 'labels', '', 'tested', 'labels')
    );
    const result = run(checkNoChangeAfterApproval, r);
    expect(result).toMatchObject({ id: 'C4', title: 'No change after approval', status: 'PASS', findings: [] });
    expect(result.evidence).toBe('No edits to summary, description or Fix Version after the approval on 2026-11-05 10:00 UTC.');
  });

  it('FAIL: lists each later edit with field, person and time, oldest first', () => {
    const r = withHistory(
      edit('2026-11-08T09:00:00.000Z', carol, 'Fix Version', '2.4', '2.5', 'fixVersions'),
      edit('2026-11-07T09:00:00.000Z', alice, 'description', 'old', 'new', 'description'),
      edit('2026-11-07T11:00:00.000Z', alice, 'Summary', 'a', 'b')
    );
    const result = run(checkNoChangeAfterApproval, r);
    expect(result.status).toBe('FAIL');
    expect(result.evidence).toBe('3 edits after the approval on 2026-11-05 10:00 UTC.');
    expect(result.findings).toEqual([
      'description edited by Alice Author on 2026-11-07 09:00 UTC',
      'Summary edited by Alice Author on 2026-11-07 11:00 UTC: "a" -> "b"',
      'Fix Version edited by Carol Coder on 2026-11-08 09:00 UTC: "2.4" -> "2.5"'
    ]);
  });

  it('never quotes description text and shortens long values', () => {
    const long = 'x'.repeat(200);
    const r = withHistory(
      edit('2026-11-07T09:00:00.000Z', alice, 'description', 'secret old text', 'secret new text', 'description'),
      edit('2026-11-07T10:00:00.000Z', alice, 'summary', null, long)
    );
    const [description, summary] = run(checkNoChangeAfterApproval, r).findings;
    expect(description).toBe('description edited by Alice Author on 2026-11-07 09:00 UTC');
    expect(summary).toBe('summary edited by Alice Author on 2026-11-07 10:00 UTC');
  });

  it('FAIL: one edit uses the singular', () => {
    const result = run(checkNoChangeAfterApproval, withHistory(edit('2026-11-07T09:00:00.000Z', null, 'summary', 'a', 'b')));
    expect(result.evidence).toBe('1 edit after the approval on 2026-11-05 10:00 UTC.');
    expect(result.findings).toEqual(['summary edited by an unknown user on 2026-11-07 09:00 UTC: "a" -> "b"']);
  });

  it('does not count edits saved together with the approval', () => {
    const approval: HistoryEvent = {
      id: 'approval-save',
      at: approvedAt,
      author: bob,
      changes: [
        { field: 'status', fieldId: 'status', from: '3', fromText: 'In Review', to: '4', toText: 'Approved', toCategory: 'indeterminate' },
        { field: 'Fix Version', fieldId: 'fixVersions', from: null, fromText: null, to: '1', toText: '2.4' }
      ]
    };
    const r = record({ history: [transition('2026-11-02T08:00:00.000Z', alice, 'To Do', 'In Progress'), approval] });
    expect(run(checkNoChangeAfterApproval, r).status).toBe('PASS');
  });

  it('matches frozen fields by field id as well as by name', () => {
    const policy = resolvePolicy({ frozenFields: ['customfield_10050'] });
    const r = withHistory(edit('2026-11-07T09:00:00.000Z', alice, 'Pull request', '', '#42', 'customfield_10050'));
    const result = run(checkNoChangeAfterApproval, r, policy);
    expect(result.status).toBe('FAIL');
    expect(result.findings[0]).toContain('Pull request edited by Alice Author');
  });

  it('keeps measuring from the approval of record when another approval follows an edit', () => {
    const r = record({
      history: [
        transition(approvedAt, bob, 'In Review', 'Approved'),
        edit('2026-11-06T09:00:00.000Z', alice, 'description', 'a', 'b'),
        transition('2026-11-07T09:00:00.000Z', carol, 'Approved', 'Ready for release')
      ]
    });
    expect(run(checkNoChangeAfterApproval, r).status).toBe('FAIL');
  });

  it('N/A: no valid approval', () => {
    expect(run(checkNoChangeAfterApproval, record()).status).toBe('NA');
  });
});
