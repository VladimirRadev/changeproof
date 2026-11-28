/**
 * Sealed evidence packs in Forge KVS. A seal stores the canonical JSON of a sealed
 * document (the pack snapshot with the policy, who sealed it, when, and the policy
 * source), split into parts that stay below the 240 KiB value limit, plus one small
 * metadata record (fingerprint, who sealed, when, summary). Parts are written first
 * and the metadata last, so a seal is listed only once its content is complete.
 * Reading a seal recomputes the SHA-256 of the stored text, compares it with the
 * fingerprint recorded at sealing time, and checks that the metadata says the same
 * about who sealed it and when as the fingerprinted text. Seals of the first schema
 * (fingerprint over the pack alone) are still read and marked as legacy.
 *
 * Keys: `sealmeta:<PROJECT>:<versionId>:<sealId>` and
 *       `sealchunk:<PROJECT>:<versionId>:<sealId>:<n>`.
 */
import { canonicalJson } from '../core/canonical-json';
import { sha256 } from '../core/hash';
import { buildSealedDocument, SEALED_SCHEMA, type PackSnapshot, type PackSummary, type SealedDocument } from '../core/pack';
import type { PolicySource } from '../shared/panel-contract';
import { checkProjectKey, type KeyValueStore } from './kv';

export const SEAL_SCHEMA = 'changeproof.seal/2' as const;
/** First schema: the stored text was the bare pack snapshot. */
export const LEGACY_SEAL_SCHEMA = 'changeproof.seal/1' as const;

/**
 * Characters per part. A UTF-16 code unit takes at most 3 bytes in UTF-8, and canonical
 * JSON escapes control characters, so 60,000 characters stay below 180 KB even after the
 * store adds its own quoting: well inside the 240 KiB limit.
 */
export const DEFAULT_CHUNK_CHARS = 60_000;

export interface SealPerson {
  accountId: string;
  displayName: string;
}

export interface SealMeta {
  schema: typeof SEAL_SCHEMA | typeof LEGACY_SEAL_SCHEMA;
  sealId: string;
  projectKey: string;
  versionId: string;
  versionName: string;
  /** SHA-256 of the stored canonical JSON (schema 2: the sealed document; schema 1: the snapshot). */
  sha256: string;
  sealedAt: string;
  sealedBy: SealPerson;
  policySource: PolicySource;
  chunks: number;
  /** Length of the canonical JSON in characters. */
  length: number;
  summary: PackSummary;
}

export type LoadedSeal =
  | {
      meta: SealMeta;
      snapshot: PackSnapshot;
      verified: true;
      /** True for a first-schema seal, whose fingerprint does not cover who sealed it and when. */
      legacy: boolean;
      /** The exact stored text the fingerprint was computed over. */
      json: string;
    }
  | { meta: SealMeta; snapshot: null; verified: false; problem: string };

export interface SaveSealInput {
  snapshot: PackSnapshot;
  sealedBy: SealPerson;
  sealedAt: string;
  policySource: PolicySource;
}

export interface SealStore {
  save(input: SaveSealInput): Promise<SealMeta>;
  /** Seals of one version, newest first. */
  list(projectKey: string, versionId: string): Promise<SealMeta[]>;
  latest(projectKey: string, versionId: string): Promise<SealMeta | null>;
  load(projectKey: string, versionId: string, sealId: string): Promise<LoadedSeal | null>;
}

/** Splits text into parts of at most `maxChars` code units without cutting a surrogate pair. */
export function splitText(text: string, maxChars: number): string[] {
  if (maxChars < 2) throw new RangeError('A part must hold at least 2 characters');
  const parts: string[] = [];
  let start = 0;
  do {
    let end = Math.min(start + maxChars, text.length);
    const last = text.charCodeAt(end - 1);
    if (end < text.length && last >= 0xd800 && last <= 0xdbff) end -= 1;
    parts.push(text.slice(start, end));
    start = end;
  } while (start < text.length);
  return parts;
}

/** `<13-digit epoch ms>-<first 8 hex of the fingerprint>`: unique per seal and sortable by time. */
export function sealIdFor(sealedAtMs: number, fingerprint: string): string {
  return `${String(sealedAtMs).padStart(13, '0')}-${fingerprint.slice(0, 8)}`;
}

const VERSION_ID = /^\d{1,18}$/;
const SEAL_ID = /^\d{13}-[0-9a-f]{8}$/;

function checkVersionId(versionId: string): string {
  if (typeof versionId !== 'string' || !VERSION_ID.test(versionId)) throw new Error(`Invalid version id: ${JSON.stringify(versionId)}`);
  return versionId;
}

function checkSealId(sealId: string): string {
  if (typeof sealId !== 'string' || !SEAL_ID.test(sealId)) throw new Error(`Invalid seal id: ${JSON.stringify(sealId)}`);
  return sealId;
}

const metaPrefix = (projectKey: string, versionId: string): string =>
  `sealmeta:${checkProjectKey(projectKey)}:${checkVersionId(versionId)}:`;
const chunkKey = (projectKey: string, versionId: string, sealId: string, n: number): string =>
  `sealchunk:${checkProjectKey(projectKey)}:${checkVersionId(versionId)}:${checkSealId(sealId)}:${n}`;

export function createSealStore(kv: KeyValueStore, options: { maxChunkChars?: number } = {}): SealStore {
  const maxChunkChars = options.maxChunkChars ?? DEFAULT_CHUNK_CHARS;

  async function list(projectKey: string, versionId: string): Promise<SealMeta[]> {
    const entries = await kv.listByPrefix<SealMeta>(metaPrefix(projectKey, versionId));
    return entries.map((e) => e.value).sort((a, b) => (a.sealId < b.sealId ? 1 : a.sealId > b.sealId ? -1 : 0));
  }

  return {
    async save({ snapshot, sealedBy, sealedAt, policySource }) {
      const text = canonicalJson(buildSealedDocument({ pack: snapshot, sealedAt, sealedBy, policySource }));
      const fingerprint = sha256(text);
      const sealId = sealIdFor(Date.parse(sealedAt), fingerprint);
      const parts = splitText(text, maxChunkChars);
      for (const [n, part] of parts.entries()) {
        await kv.set(chunkKey(snapshot.projectKey, snapshot.version.id, sealId, n), part);
      }
      const meta: SealMeta = {
        schema: SEAL_SCHEMA,
        sealId,
        projectKey: checkProjectKey(snapshot.projectKey),
        versionId: snapshot.version.id,
        versionName: snapshot.version.name,
        sha256: fingerprint,
        sealedAt,
        sealedBy: { accountId: sealedBy.accountId, displayName: sealedBy.displayName },
        policySource,
        chunks: parts.length,
        length: text.length,
        summary: snapshot.summary
      };
      await kv.set(`${metaPrefix(snapshot.projectKey, snapshot.version.id)}${sealId}`, meta);
      return meta;
    },

    list,

    async latest(projectKey, versionId) {
      return (await list(projectKey, versionId))[0] ?? null;
    },

    async load(projectKey, versionId, sealId) {
      const meta = await kv.get<SealMeta>(`${metaPrefix(projectKey, versionId)}${checkSealId(sealId)}`);
      if (meta === undefined) return null;
      const parts = await Promise.all(
        Array.from({ length: meta.chunks }, (_, n) => kv.get<string>(chunkKey(projectKey, versionId, sealId, n)))
      );
      const missing = parts.findIndex((part) => typeof part !== 'string');
      if (missing >= 0) {
        return { meta, snapshot: null, verified: false, problem: `Part ${missing + 1} of ${meta.chunks} of the stored pack is missing.` };
      }
      const text = parts.join('');
      if (sha256(text) !== meta.sha256) {
        return { meta, snapshot: null, verified: false, problem: 'The stored pack no longer matches its SHA-256 fingerprint.' };
      }
      if (meta.schema === LEGACY_SEAL_SCHEMA) {
        return { meta, snapshot: JSON.parse(text) as PackSnapshot, verified: true, legacy: true, json: text };
      }
      const document = JSON.parse(text) as SealedDocument;
      const matches =
        document.schema === SEALED_SCHEMA &&
        document.sealedAt === meta.sealedAt &&
        document.sealedBy?.accountId === meta.sealedBy.accountId &&
        document.sealedBy?.displayName === meta.sealedBy.displayName &&
        document.policySource === meta.policySource;
      if (!matches) {
        return {
          meta,
          snapshot: null,
          verified: false,
          problem: 'The seal record (who sealed it, when, or with which policy) does not match the fingerprinted pack.'
        };
      }
      return { meta, snapshot: document.pack, verified: true, legacy: false, json: text };
    }
  };
}
