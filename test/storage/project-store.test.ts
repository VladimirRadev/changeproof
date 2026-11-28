/** Finding 19: ChangeProof is switched on per project; it starts off. */
import { describe, expect, it } from 'vitest';
import { createProjectStore, projectKey } from '../../src/storage/project-store';
import { memoryKv } from '../helpers/memory-kv';

const by = { accountId: 'acc-admin', displayName: 'Ada Admin' };

describe('project store', () => {
  it('is off for a project nobody enabled', async () => {
    const store = createProjectStore(memoryKv());
    expect(await store.isEnabled('PAY')).toBe(false);
    expect(await store.get('PAY')).toEqual({ enabled: false });
  });

  it('remembers who switched it on or off and when, per project', async () => {
    const kv = memoryKv();
    const store = createProjectStore(kv);
    await store.setEnabled('pay', true, { by, at: '2026-11-28T12:00:00.000Z' });
    expect(kv.writes).toEqual([projectKey('PAY')]);
    expect(await store.isEnabled('PAY')).toBe(true);
    expect(await store.get('PAY')).toEqual({ enabled: true, updatedAt: '2026-11-28T12:00:00.000Z', updatedBy: by });
    expect(await store.isEnabled('OTHER')).toBe(false);
    await store.setEnabled('PAY', false, { by, at: '2026-11-28T13:00:00.000Z' });
    expect(await store.isEnabled('PAY')).toBe(false);
  });

  it('treats a damaged record as off', async () => {
    const kv = memoryKv();
    kv.data.set(projectKey('PAY'), { schema: 'something-else', enabled: true });
    expect(await createProjectStore(kv).isEnabled('PAY')).toBe(false);
  });
});
