import { describe, expect, it } from 'vitest';
import { DEFAULT_POLICY, resolvePolicy } from '../../src/core/policy';
import { createPolicyStore, policyKey } from '../../src/storage/policy-store';
import { memoryKv } from '../helpers/memory-kv';

const by = { accountId: 'acc-admin', displayName: 'Ada Admin' };
const at = '2026-11-28T12:00:00.000Z';

describe('policy store', () => {
  it('uses the default policy while nothing is stored', async () => {
    const store = createPolicyStore(memoryKv());
    expect(await store.getPolicy('PAY')).toEqual({ policy: resolvePolicy(), source: 'default' });
  });

  it('stores a validated policy per project and reads it back with its author', async () => {
    const kv = memoryKv();
    const store = createPolicyStore(kv);
    const saved = await store.savePolicy('PAY', { testedLabel: 'qa-passed', emergencyFollowUpDays: '5' }, { by, at });
    expect(saved.ok).toBe(true);
    expect(kv.writes).toEqual([policyKey('PAY')]);

    const read = await store.getPolicy('PAY');
    expect(read.source).toBe('project');
    expect(read.policy).toEqual(resolvePolicy({ testedLabel: 'qa-passed', emergencyFollowUpDays: 5 }));
    expect(read.updatedBy).toEqual(by);
    expect(read.updatedAt).toBe(at);
    expect((await store.getPolicy('OTHER')).source).toBe('default');
  });

  it('does not store an invalid policy and returns the field errors', async () => {
    const kv = memoryKv();
    const store = createPolicyStore(kv);
    const saved = await store.savePolicy('PAY', { emergencyFollowUpDays: -2 }, { by, at });
    expect(saved).toEqual({ ok: false, errors: { emergencyFollowUpDays: 'Enter a whole number from 0 to 90.' } });
    expect(kv.writes).toEqual([]);
  });

  it('fills fields added after the policy was saved with the defaults', async () => {
    const kv = memoryKv();
    kv.data.set(policyKey('PAY'), { schema: 'changeproof.policy/1', policy: { testedLabel: 'qa' }, updatedAt: at, updatedBy: by });
    const read = await createPolicyStore(kv).getPolicy('PAY');
    expect(read.policy).toEqual({ ...DEFAULT_POLICY, testedLabel: 'qa' });
  });

  it('falls back to the default policy, and says so, when the stored record is unusable', async () => {
    const kv = memoryKv();
    kv.data.set(policyKey('PAY'), { schema: 'changeproof.policy/1', policy: { emergencyFollowUpDays: 'x' }, updatedAt: at, updatedBy: by });
    kv.data.set(policyKey('OLD'), { schema: 'something-else' });
    const store = createPolicyStore(kv);
    expect(await store.getPolicy('PAY')).toEqual({ policy: resolvePolicy(), source: 'default', problem: 'stored policy is invalid' });
    expect(await store.getPolicy('OLD')).toEqual({ policy: resolvePolicy(), source: 'default', problem: 'stored policy is invalid' });
  });

  it('resets a project to the default policy', async () => {
    const kv = memoryKv();
    const store = createPolicyStore(kv);
    await store.savePolicy('PAY', { testedLabel: 'qa' }, { by, at });
    await store.resetPolicy('PAY');
    expect((await store.getPolicy('PAY')).source).toBe('default');
  });

  it('rejects an invalid project key before touching storage', async () => {
    const store = createPolicyStore(memoryKv());
    await expect(store.getPolicy('pay key')).rejects.toThrow('Invalid project key');
    expect(() => policyKey('')).toThrow('Invalid project key');
  });

  it('treats project keys case-insensitively', () => {
    expect(policyKey('pay')).toBe('policy:PAY');
  });
});
