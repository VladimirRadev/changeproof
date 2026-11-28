/**
 * KeyValueStore over Forge KVS (`@forge/kvs`, scope `storage:app`). Data stays in the
 * Atlassian-hosted storage of this app installation.
 */
import { kvs, WhereConditions } from '@forge/kvs';
import type { KeyValueStore } from './kv';

const PAGE_SIZE = 100;
/** Hard stop against a misbehaving cursor: 100 pages x 100 entries. */
const MAX_PAGES = 100;

export function createForgeKvs(): KeyValueStore {
  return {
    get: <T>(key: string) => kvs.get<T>(key),
    set: <T>(key: string, value: T) => kvs.set<T>(key, value),
    delete: (key: string) => kvs.delete(key),
    async listByPrefix<T>(prefix: string) {
      const entries: { key: string; value: T }[] = [];
      let cursor: string | undefined;
      for (let page = 0; ; page++) {
        if (page >= MAX_PAGES) throw new Error(`Forge storage listing of ${prefix} has more than ${MAX_PAGES} pages; stopped instead of returning part of it.`);
        let query = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(PAGE_SIZE);
        if (cursor) query = query.cursor(cursor);
        const result = await query.getMany<T>();
        entries.push(...result.results.map((r) => ({ key: r.key, value: r.value })));
        cursor = result.nextCursor;
        if (!cursor) break;
      }
      return entries.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    }
  };
}
