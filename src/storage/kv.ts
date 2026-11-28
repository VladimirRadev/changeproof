/**
 * The small key-value surface ChangeProof needs from Forge KVS. The Forge implementation
 * is `forge-kvs.ts`; tests use an in-memory one that enforces the same key rule and
 * value limit.
 */
export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
  /** Every entry whose key starts with `prefix`, in key order. */
  listByPrefix<T>(prefix: string): Promise<{ key: string; value: T }[]>;
}

export { checkProjectKey } from '../core/ids';
