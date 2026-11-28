import type { KeyValueStore } from '../../src/storage/kv';

/** The Forge KVS key rule and value limit, enforced so that tests catch keys or values Forge would reject. */
const KEY_RULE = /^(?!\s+$)[a-zA-Z0-9:._\s\-#]+$/;
const MAX_KEY_LENGTH = 500;
const MAX_VALUE_BYTES = 240 * 1024;

export interface MemoryKv extends KeyValueStore {
  data: Map<string, unknown>;
  writes: string[];
}

export function memoryKv(): MemoryKv {
  const data = new Map<string, unknown>();
  const writes: string[] = [];
  return {
    data,
    writes,
    async get<T>(key: string) {
      return data.has(key) ? (structuredClone(data.get(key)) as T) : undefined;
    },
    async set<T>(key: string, value: T) {
      if (!KEY_RULE.test(key) || key.length > MAX_KEY_LENGTH) throw new Error(`Invalid KVS key: ${key}`);
      if (value === null || value === undefined) throw new Error('KVS cannot store null');
      const bytes = Buffer.byteLength(JSON.stringify(value), 'utf8');
      if (bytes > MAX_VALUE_BYTES) throw new Error(`KVS value too large: ${bytes} bytes for ${key}`);
      writes.push(key);
      data.set(key, structuredClone(value));
    },
    async delete(key: string) {
      data.delete(key);
    },
    async listByPrefix<T>(prefix: string) {
      return [...data.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, value]) => ({ key, value: structuredClone(value) as T }));
    }
  };
}
