/**
 * Types shared by the "Release evidence" project page and its resolver. Types only:
 * importing this file never pulls backend or frontend code into the other side.
 */
import type { DriftSummary } from '../core/drift';
import type { PackSummary } from '../core/pack';
import type { ReleaseEvaluation } from '../core/types';
import type { ProjectVersion } from '../jira/project';
import type { SealMeta } from '../storage/seal-store';
import type { PolicySource } from './panel-contract';

export type Failure = { ok: false; error: string };

export interface ReleaseView {
  projectKey: string;
  version: ProjectVersion;
  policySource: PolicySource;
  /** IANA time zone of the policy in which a release date ends (C3). */
  releaseTimeZone: string;
  release: ReleaseEvaluation;
  /** Fingerprint the evidence would get if it were sealed now. */
  sha256: string;
  evaluatedAt: string;
  elapsedMs: number;
  /** Seals of this version, newest first. */
  seals: SealMeta[];
  /** True when the viewer may seal: a project administrator or a Jira administrator. */
  canSeal: boolean;
  /** Work items of the version the viewer cannot see (a count only), or null when unknown. */
  hiddenCount: number | null;
  /** Whether ChangeProof is enabled for the project (the work item badge evaluates only then). */
  enabled: boolean;
}

export interface DriftView {
  seal: SealMeta;
  verified: boolean;
  problem?: string;
  legacy?: boolean;
  drift: DriftSummary | null;
  sealedEvidenceSha256?: string;
  /** Sealed work items the viewer cannot see; left out of the comparison. */
  hiddenCount?: number;
  currentSha256: string;
  current: PackSummary;
  evaluatedAt: string;
  elapsedMs: number;
}

export interface ExportView {
  source: 'current' | 'sealed';
  baseName: string;
  sha256: string;
  /** Sealed work items left out because the viewer cannot see them. */
  hiddenCount: number;
  markdown: string;
  csv: string;
  json: string;
}

export type VersionsResponse = { ok: true; versions: ProjectVersion[] } | Failure;
export type ReleaseResponse = { ok: true; view: ReleaseView } | Failure;
export type SealResponse = { ok: true; seal: SealMeta; view: ReleaseView } | Failure;
export type DriftResponse = { ok: true; report: DriftView } | Failure;
export type ExportResponse = { ok: true; files: ExportView } | Failure;

export type ReleaseDefs = {
  listVersions: () => VersionsResponse;
  getRelease: (args: { versionId: string }) => ReleaseResponse;
  sealRelease: (args: { versionId: string }) => SealResponse;
  checkDrift: (args: { versionId: string; sealId?: string }) => DriftResponse;
  exportPack: (args: { versionId: string; sealId?: string }) => ExportResponse;
  enableProject: (args: { versionId: string }) => ReleaseResponse;
};
