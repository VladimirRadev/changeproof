import { describe, expect, it } from 'vitest';
import {
  assigneeBefore,
  assigneesBefore,
  firstDoneTransition,
  implementationTransitions,
  statusTransitions
} from '../../src/core/history';
import { DEFAULT_POLICY, resolvePolicy } from '../../src/core/policy';
import { toMillis } from '../../src/core/time';
import { alice, assign, bob, carol, edit, record, transition } from '../helpers/records';

const ms = toMillis;

describe('statusTransitions', () => {
  it('lists status changes oldest first even when the history is unsorted', () => {
    const r = record({
      history: [
        transition('2026-11-05T10:00:00.000Z', bob, 'In Review', 'Approved'),
        edit('2026-11-03T10:00:00.000Z', alice, 'summary', 'a', 'b'),
        transition('2026-11-02T08:00:00.000Z', alice, 'To Do', 'In Progress')
      ]
    });
    const result = statusTransitions(r);
    expect(result.map((t) => t.to)).toEqual(['In Progress', 'Approved']);
    expect(result[0]?.author).toEqual(alice);
    expect(result[0]?.atMs).toBe(ms('2026-11-02T08:00:00.000Z'));
  });
});

describe('implementationTransitions', () => {
  it('returns moves into an implementation status before the given instant', () => {
    const r = record({
      history: [
        transition('2026-11-02T08:00:00.000Z', alice, 'To Do', 'In Progress'),
        transition('2026-11-03T08:00:00.000Z', carol, 'In Review', 'in progress'),
        transition('2026-11-09T08:00:00.000Z', bob, 'Approved', 'In Progress')
      ]
    });
    const before = implementationTransitions(r, DEFAULT_POLICY, ms('2026-11-05T00:00:00.000Z'));
    expect(before.map((t) => t.author?.displayName)).toEqual(['Alice Author', 'Carol Coder']);
    expect(implementationTransitions(r, DEFAULT_POLICY)).toHaveLength(3);
  });
});

describe('firstDoneTransition', () => {
  it('uses the status category when Jira provides it', () => {
    const r = record({
      history: [
        transition('2026-11-02T08:00:00.000Z', alice, 'To Do', 'Shipped', 'done'),
        transition('2026-11-03T08:00:00.000Z', alice, 'Shipped', 'In Progress'),
        transition('2026-11-04T08:00:00.000Z', alice, 'In Progress', 'Shipped', 'done')
      ]
    });
    expect(firstDoneTransition(r, DEFAULT_POLICY)?.atMs).toBe(ms('2026-11-02T08:00:00.000Z'));
  });

  it('falls back to the configured done status names when the category is unknown', () => {
    const r = record({
      history: [
        transition('2026-11-02T08:00:00.000Z', alice, 'To Do', 'Closed', undefined),
        transition('2026-11-01T08:00:00.000Z', alice, 'To Do', 'Released', 'unknown')
      ]
    });
    expect(firstDoneTransition(r, DEFAULT_POLICY)?.to).toBe('Released');
    expect(firstDoneTransition(r, resolvePolicy({ doneStatuses: ['Closed'] }))?.to).toBe('Closed');
  });

  it('does not treat a status in another category as done because of its name', () => {
    const r = record({ history: [transition('2026-11-02T08:00:00.000Z', alice, 'To Do', 'Done', 'indeterminate')] });
    expect(firstDoneTransition(r, DEFAULT_POLICY)).toBeNull();
  });

  it('returns null when the item never reached done', () => {
    expect(firstDoneTransition(record(), DEFAULT_POLICY)).toBeNull();
  });
});

describe('assigneeBefore', () => {
  it('uses the current assignee when the assignee never changed', () => {
    expect(assigneeBefore(record({ assignee: carol }), ms('2026-11-05T00:00:00.000Z'))).toEqual({
      accountId: carol.accountId,
      displayName: carol.displayName
    });
  });

  it('reconstructs the assignee at a past instant from the changelog', () => {
    // Created unassigned, Alice from 2 Nov, Bob from 10 Nov (current).
    const r = record({
      assignee: bob,
      history: [
        assign('2026-11-02T08:00:00.000Z', alice, null, alice),
        assign('2026-11-10T08:00:00.000Z', alice, alice, bob)
      ]
    });
    expect(assigneeBefore(r, ms('2026-11-01T00:00:00.000Z'))).toBeNull();
    expect(assigneeBefore(r, ms('2026-11-05T00:00:00.000Z'))?.accountId).toBe(alice.accountId);
    expect(assigneeBefore(r, ms('2026-11-11T00:00:00.000Z'))?.accountId).toBe(bob.accountId);
  });

  it('ignores a reassignment made at the same instant (the state just before counts)', () => {
    const r = record({ assignee: bob, history: [assign('2026-11-05T10:00:00.000Z', bob, alice, bob)] });
    expect(assigneeBefore(r, ms('2026-11-05T10:00:00.000Z'))?.accountId).toBe(alice.accountId);
  });

  it('lists every account that was assignee before an instant', () => {
    const r = record({
      assignee: bob,
      history: [
        assign('2026-11-02T08:00:00.000Z', carol, carol, alice),
        assign('2026-11-04T08:00:00.000Z', alice, alice, bob),
        assign('2026-11-09T08:00:00.000Z', bob, bob, carol),
        assign('2026-11-10T08:00:00.000Z', carol, carol, bob)
      ]
    });
    const ids = assigneesBefore(r, ms('2026-11-05T00:00:00.000Z')).map((p) => p.accountId);
    expect(ids).toEqual([carol.accountId, alice.accountId, bob.accountId]);
  });
});
