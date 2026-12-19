/**
 * Evidence packs: a compact, deterministic snapshot of a release evaluation that can be
 * sealed (fingerprinted with SHA-256 over its canonical JSON) and later compared with a
 * fresh evaluation to show drift. The snapshot holds no evaluation timestamp, so the
 * fingerprint changes only when the evidence itself changes.
 */
import { canonicalJson } from './canonical-json';
import { compareIssueKeys } from './evaluate';
import { sha256 } from './hash';
import type { Policy } from './policy';
import {
  CONTROL_IDS,
  type ChangeEvaluation,
  type ControlId,
  type ControlStatus,
  type Person,
  type ReleaseEvaluation,
  type StatusCounts,
  type Verdict
} from './types';

export const PACK_SCHEMA = 'changeproof.evidence-pack/1' as const;

export interface PackPerson {
  accountId: string;
  displayName: string;
}

export interface PackControl {
  id: ControlId;
  status: ControlStatus;
  evidence: string;
  findings: string[];
}

export interface PackEntry {
  key: string;
  summary: string;
  status: string;
  assignee: PackPerson | null;
  approval: { by: PackPerson | null; at: string; source: 'transition' | 'comment'; detail: string } | null;
  verdict: Verdict;
  controls: PackControl[];
}

export interface PackVersion {
  id: string;
  name: string;
  releaseDate: string | null;
}

export interface PackSummary {
  total: number;
  auditReady: number;
  auditReadyPercent: number | null;
  sodViolations: number;
  editsAfterApproval: number;
  perControl: Record<ControlId, StatusCounts>;
}

export interface PackSnapshot {
  schema: typeof PACK_SCHEMA;
  projectKey: string;
  version: PackVersion;
  policy: Policy;
  summary: PackSummary;
  changes: PackEntry[];
}

export interface FieldDiff {
  /** Dotted path, e.g. `controls.C4.status`. */
  path: string;
  before: unknown;
  after: unknown;
}

export interface PackDiff {
  identical: boolean;
  added: string[];
  removed: string[];
  changed: { key: string; changes: FieldDiff[] }[];
  summary: FieldDiff[];
  policy: FieldDiff[];
  version: FieldDiff[];
}

const packPerson = (person: Person | null): PackPerson | null =>
  person ? { accountId: person.accountId, displayName: person.displayName } : null;

function packEntry(change: ChangeEvaluation): PackEntry {
  const { approval } = change;
  return {
    key: change.issueKey,
    summary: change.summary,
    status: change.status,
    assignee: packPerson(change.assignee),
    approval: approval
      ? { by: packPerson(approval.by), at: approval.at, source: approval.source, detail: approval.detail }
      : null,
    verdict: change.verdict,
    controls: change.controls.map((c) => ({ id: c.id, status: c.status, evidence: c.evidence, findings: [...c.findings] }))
  };
}

export interface BuildPackInput {
  projectKey: string;
  version: PackVersion;
  policy: Policy;
  release: ReleaseEvaluation;
}

export function buildPackSnapshot({ projectKey, version, policy, release }: BuildPackInput): PackSnapshot {
  return {
    schema: PACK_SCHEMA,
    projectKey,
    version: { id: version.id, name: version.name, releaseDate: version.releaseDate },
    policy: JSON.parse(JSON.stringify(policy)) as Policy,
    summary: {
      total: release.total,
      auditReady: release.auditReady,
      auditReadyPercent: release.auditReadyPercent,
      sodViolations: release.sodViolations,
      editsAfterApproval: release.editsAfterApproval,
      perControl: JSON.parse(JSON.stringify(release.perControl)) as Record<ControlId, StatusCounts>
    },
    changes: release.changes.map(packEntry).sort((a, b) => compareIssueKeys(a.key, b.key))
  };
}

const emptyCounts = (): StatusCounts => ({ PASS: 0, FAIL: 0, WARN: 0, NA: 0 });

/** The release counts of a list of entries, computed exactly as evaluateRelease computes them. */
function summarizeEntries(changes: readonly PackEntry[]): PackSummary {
  const perControl = Object.fromEntries(CONTROL_IDS.map((id) => [id, emptyCounts()])) as Record<ControlId, StatusCounts>;
  for (const entry of changes) for (const control of entry.controls) perControl[control.id][control.status] += 1;
  const auditReady = changes.filter((c) => c.verdict === 'AUDIT_READY').length;
  return {
    total: changes.length,
    auditReady,
    auditReadyPercent: changes.length === 0 ? null : Math.round((100 * auditReady) / changes.length),
    sodViolations: perControl.C2.FAIL,
    editsAfterApproval: perControl.C4.FAIL,
    perControl
  };
}

/**
 * The pack as a viewer may see it: only the work items in `visible`, with the summary
 * counted again over them. Returns the pack itself when nothing is hidden.
 */
export function filterPack(snapshot: PackSnapshot, visible: ReadonlySet<string>): PackSnapshot {
  if (snapshot.changes.every((c) => visible.has(c.key))) return snapshot;
  const changes = snapshot.changes.filter((c) => visible.has(c.key));
  return { ...snapshot, summary: summarizeEntries(changes), changes };
}

/** Fingerprint of the evidence alone: equal for equal evidence, whenever and by whom it is evaluated. */
export function fingerprintPack(snapshot: PackSnapshot): string {
  return sha256(canonicalJson(snapshot));
}

export const SEALED_SCHEMA = 'changeproof.sealed-pack/1' as const;

/**
 * What a seal fingerprints: the evidence (with the policy used) together with who sealed
 * it, when, and whether the policy was the project's or the default one. Changing any of
 * these later changes the SHA-256.
 */
export interface SealedDocument {
  schema: typeof SEALED_SCHEMA;
  sealedAt: string;
  sealedBy: PackPerson;
  policySource: 'default' | 'project';
  pack: PackSnapshot;
}

export function buildSealedDocument(input: {
  pack: PackSnapshot;
  sealedAt: string;
  sealedBy: PackPerson;
  policySource: 'default' | 'project';
}): SealedDocument {
  return {
    schema: SEALED_SCHEMA,
    sealedAt: input.sealedAt,
    sealedBy: { accountId: input.sealedBy.accountId, displayName: input.sealedBy.displayName },
    policySource: input.policySource,
    pack: input.pack
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Flattens nested objects to dotted paths; arrays and scalars are leaves. */
function flatten(value: unknown, prefix = '', out = new Map<string, unknown>()): Map<string, unknown> {
  if (isPlainObject(value) && Object.keys(value).length > 0) {
    for (const [key, child] of Object.entries(value)) {
      flatten(child, prefix === '' ? key : `${prefix}.${key}`, out);
    }
  } else {
    out.set(prefix, value);
  }
  return out;
}

function same(a: unknown, b: unknown): boolean {
  if (a === undefined || b === undefined) return a === b;
  return canonicalJson(a) === canonicalJson(b);
}

function diffValues(before: unknown, after: unknown): FieldDiff[] {
  const a = flatten(before);
  const b = flatten(after);
  const paths = [...new Set([...a.keys(), ...b.keys()])].sort();
  return paths
    .filter((path) => !same(a.get(path), b.get(path)))
    .map((path) => ({ path, before: a.get(path), after: b.get(path) }));
}

/** Controls keyed by id so that a diff names `controls.C4.status`, not an array index. */
function comparable(entry: PackEntry): Record<string, unknown> {
  const { controls, ...rest } = entry;
  return {
    ...rest,
    controls: Object.fromEntries(controls.map(({ id, ...control }) => [id, control]))
  };
}

/**
 * The current pack without the controls the sealed one does not have (added to ChangeProof
 * after sealing, such as C8), so an older seal does not drift only because ChangeProof grew.
 */
function sealedControlsOnly(sealed: PackSnapshot, current: PackSnapshot): PackSnapshot {
  const known = new Set(Object.keys(sealed.summary.perControl));
  if (Object.keys(current.summary.perControl).every((id) => known.has(id))) return current;
  const perControl = Object.fromEntries(Object.entries(current.summary.perControl).filter(([id]) => known.has(id)));
  return {
    ...current,
    summary: { ...current.summary, perControl: perControl as PackSummary['perControl'] },
    changes: current.changes.map((c) => ({ ...c, controls: c.controls.filter((control) => known.has(control.id)) }))
  };
}

/** What changed between a sealed pack and a fresh one. */
export function diffPacks(sealed: PackSnapshot, fresh: PackSnapshot): PackDiff {
  if (sealed.schema !== PACK_SCHEMA || fresh.schema !== PACK_SCHEMA) {
    throw new Error(`Cannot compare evidence packs of schema ${sealed.schema} and ${fresh.schema}`);
  }
  const current = sealedControlsOnly(sealed, fresh);
  const before = new Map(sealed.changes.map((e) => [e.key, e]));
  const after = new Map(current.changes.map((e) => [e.key, e]));

  const added = [...after.keys()].filter((k) => !before.has(k)).sort(compareIssueKeys);
  const removed = [...before.keys()].filter((k) => !after.has(k)).sort(compareIssueKeys);
  const changed = [...after.keys()]
    .filter((k) => before.has(k))
    .sort(compareIssueKeys)
    .map((key) => ({ key, changes: diffValues(comparable(before.get(key)!), comparable(after.get(key)!)) }))
    .filter((c) => c.changes.length > 0);

  const summary = diffValues(sealed.summary, current.summary);
  const policy = diffValues(sealed.policy, current.policy);
  const version = diffValues(sealed.version, current.version);
  const identical =
    added.length + removed.length + changed.length + summary.length + policy.length + version.length === 0 &&
    canonicalJson(sealed) === canonicalJson(current);
  return { identical, added, removed, changed, summary, policy, version };
}
