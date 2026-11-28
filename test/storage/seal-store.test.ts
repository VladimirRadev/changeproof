import { describe, expect, it } from 'vitest';
import { canonicalJson } from '../../src/core/canonical-json';
import { evaluateRelease } from '../../src/core/evaluate';
import { sha256 } from '../../src/core/hash';
import { buildPackSnapshot, buildSealedDocument, type PackSnapshot } from '../../src/core/pack';
import { DEFAULT_POLICY } from '../../src/core/policy';
import { createSealStore, LEGACY_SEAL_SCHEMA, sealIdFor, splitText, SEAL_SCHEMA } from '../../src/storage/seal-store';
import { memoryKv } from '../helpers/memory-kv';
import { AS_OF, auditReadyRecord, record } from '../helpers/records';

const sealedBy = { accountId: 'acc-auditor', displayName: 'Ivy Auditor' };

function snapshot(keys: string[] = ['PAY-1', 'PAY-2'], versionId = '10020'): PackSnapshot {
  const records = keys.map((key, i) => (i % 2 === 0 ? auditReadyRecord({ key }) : record({ key })));
  return buildPackSnapshot({
    projectKey: 'PAY',
    version: { id: versionId, name: '2.4', releaseDate: '2026-12-10' },
    policy: DEFAULT_POLICY,
    release: evaluateRelease(records, DEFAULT_POLICY, { asOf: AS_OF })
  });
}

describe('splitText', () => {
  it('cuts text into parts of at most the given length that join back exactly', () => {
    expect(splitText('abcdefg', 3)).toEqual(['abc', 'def', 'g']);
    expect(splitText('', 3)).toEqual(['']);
  });

  it('never separates the two halves of a surrogate pair', () => {
    const parts = splitText('ab😀cd', 3);
    expect(parts).toEqual(['ab', '😀c', 'd']);
    expect(parts.join('')).toBe('ab😀cd');
  });

  it('rejects a part size below 2', () => {
    expect(() => splitText('abc', 1)).toThrow('at least 2');
  });
});

describe('sealIdFor', () => {
  it('sorts by time and carries the start of the fingerprint', () => {
    expect(sealIdFor(Date.UTC(2026, 10, 28), 'abcdef0123456789')).toBe('1795824000000-abcdef01');
    expect(sealIdFor(5, 'ff00ff00ff')).toBe('0000000000005-ff00ff00');
  });
});

describe('seal store', () => {
  it('stores the canonical JSON of the pack, who sealed it and when, with its SHA-256, and reads it back verified', async () => {
    const kv = memoryKv();
    const store = createSealStore(kv);
    const pack = snapshot();
    const sealedAt = '2026-11-28T12:00:00.000Z';
    const meta = await store.save({ snapshot: pack, sealedBy, sealedAt, policySource: 'project' });
    const json = canonicalJson(buildSealedDocument({ pack, sealedAt, sealedBy, policySource: 'project' }));

    expect(meta).toEqual({
      schema: SEAL_SCHEMA,
      sealId: sealIdFor(Date.parse(sealedAt), sha256(json)),
      projectKey: 'PAY',
      versionId: '10020',
      versionName: '2.4',
      sha256: sha256(json),
      sealedAt,
      sealedBy,
      policySource: 'project',
      chunks: 1,
      length: json.length,
      summary: pack.summary
    });
    // Parts first, the metadata last, so a seal never becomes visible before its content.
    expect(kv.writes).toEqual([`sealchunk:PAY:10020:${meta.sealId}:0`, `sealmeta:PAY:10020:${meta.sealId}`]);

    const loaded = await store.load('PAY', '10020', meta.sealId);
    expect(loaded).toEqual({ meta, snapshot: pack, verified: true, legacy: false, json });
  });

  it('fingerprints who sealed the pack and when, so changing the seal record is detected (finding 18)', async () => {
    const kv = memoryKv();
    const store = createSealStore(kv);
    const meta = await store.save({ snapshot: snapshot(), sealedBy, sealedAt: '2026-11-28T12:00:00.000Z', policySource: 'default' });
    const chunk = kv.data.get(`sealchunk:PAY:10020:${meta.sealId}:0`) as string;
    expect(chunk).toContain('"sealedBy":{"accountId":"acc-auditor","displayName":"Ivy Auditor"}');
    expect(chunk).toContain('"sealedAt":"2026-11-28T12:00:00.000Z"');

    const metaKey = `sealmeta:PAY:10020:${meta.sealId}`;
    kv.data.set(metaKey, { ...meta, sealedBy: { accountId: 'acc-mallory', displayName: 'Mallory' } });
    expect(await store.load('PAY', '10020', meta.sealId)).toMatchObject({
      verified: false,
      problem: 'The seal record (who sealed it, when, or with which policy) does not match the fingerprinted pack.'
    });
    kv.data.set(metaKey, { ...meta, sealedAt: '2026-11-01T00:00:00.000Z' });
    expect((await store.load('PAY', '10020', meta.sealId))?.verified).toBe(false);
  });

  it('still reads a seal written by the first version, whose fingerprint covers only the pack', async () => {
    const kv = memoryKv();
    const pack = snapshot();
    const text = canonicalJson(pack);
    const sealId = sealIdFor(Date.parse('2026-11-28T12:00:00.000Z'), sha256(text));
    kv.data.set(`sealchunk:PAY:10020:${sealId}:0`, text);
    const meta = {
      schema: LEGACY_SEAL_SCHEMA, sealId, projectKey: 'PAY', versionId: '10020', versionName: '2.4', sha256: sha256(text),
      sealedAt: '2026-11-28T12:00:00.000Z', sealedBy, policySource: 'default', chunks: 1, length: text.length, summary: pack.summary
    };
    kv.data.set(`sealmeta:PAY:10020:${sealId}`, meta);
    expect(await createSealStore(kv).load('PAY', '10020', sealId)).toEqual({ meta, snapshot: pack, verified: true, legacy: true, json: text });
  });

  it('splits a large pack into several parts that stay under the storage limit', async () => {
    const kv = memoryKv();
    const store = createSealStore(kv, { maxChunkChars: 500 });
    const pack = snapshot(Array.from({ length: 6 }, (_, i) => `PAY-${i + 1}`));
    const meta = await store.save({ snapshot: pack, sealedBy, sealedAt: '2026-11-28T12:00:00.000Z', policySource: 'default' });
    expect(meta.chunks).toBe(Math.ceil(meta.length / 500));
    expect(meta.chunks).toBeGreaterThan(3);
    const loaded = await store.load('PAY', '10020', meta.sealId);
    expect(loaded?.verified).toBe(true);
    expect(loaded?.snapshot).toEqual(pack);
  });

  it('keeps the default part size within the 240 KiB value limit even for 3-byte characters', async () => {
    const kv = memoryKv();
    const store = createSealStore(kv);
    const pack = snapshot();
    pack.changes[0]!.summary = '€'.repeat(150_000);
    const meta = await store.save({ snapshot: pack, sealedBy, sealedAt: '2026-11-28T12:00:00.000Z', policySource: 'default' });
    expect(meta.chunks).toBeGreaterThan(2);
    expect((await store.load('PAY', '10020', meta.sealId))?.verified).toBe(true);
  });

  it('lists the seals of a version newest first, without other versions or projects', async () => {
    const kv = memoryKv();
    const store = createSealStore(kv);
    const first = await store.save({ snapshot: snapshot(), sealedBy, sealedAt: '2026-11-28T10:00:00.000Z', policySource: 'default' });
    const second = await store.save({ snapshot: snapshot(['PAY-1']), sealedBy, sealedAt: '2026-11-28T11:00:00.000Z', policySource: 'default' });
    await store.save({ snapshot: snapshot(['PAY-1'], '100201'), sealedBy, sealedAt: '2026-11-28T12:00:00.000Z', policySource: 'default' });

    expect((await store.list('PAY', '10020')).map((m) => m.sealId)).toEqual([second.sealId, first.sealId]);
    expect((await store.latest('PAY', '10020'))?.sealId).toBe(second.sealId);
    expect(await store.latest('PAY', '999')).toBeNull();
  });

  it('reports a seal that does not exist', async () => {
    expect(await createSealStore(memoryKv()).load('PAY', '10020', '0000000000001-deadbeef')).toBeNull();
  });

  it('detects a part that was changed after sealing', async () => {
    const kv = memoryKv();
    const store = createSealStore(kv);
    const meta = await store.save({ snapshot: snapshot(), sealedBy, sealedAt: '2026-11-28T12:00:00.000Z', policySource: 'default' });
    const key = `sealchunk:PAY:10020:${meta.sealId}:0`;
    kv.data.set(key, (kv.data.get(key) as string).replace('AUDIT_READY', 'NOT_READY'));
    expect(await store.load('PAY', '10020', meta.sealId)).toEqual({
      meta,
      snapshot: null,
      verified: false,
      problem: 'The stored pack no longer matches its SHA-256 fingerprint.'
    });
  });

  it('detects a missing part', async () => {
    const kv = memoryKv();
    const store = createSealStore(kv, { maxChunkChars: 500 });
    const meta = await store.save({ snapshot: snapshot(), sealedBy, sealedAt: '2026-11-28T12:00:00.000Z', policySource: 'default' });
    kv.data.delete(`sealchunk:PAY:10020:${meta.sealId}:1`);
    expect(await store.load('PAY', '10020', meta.sealId)).toMatchObject({
      verified: false,
      snapshot: null,
      problem: `Part 2 of ${meta.chunks} of the stored pack is missing.`
    });
  });

  it('rejects ids that would build invalid storage keys', async () => {
    const store = createSealStore(memoryKv());
    await expect(store.list('PAY', 'v1')).rejects.toThrow('Invalid version id');
    await expect(store.list('bad key', '1')).rejects.toThrow('Invalid project key');
    await expect(store.load('PAY', '1', '../x')).rejects.toThrow('Invalid seal id');
  });
});
