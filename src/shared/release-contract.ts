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
  release: ReleaseEvaluation;
  /** Fingerprint the evidence would get if it were sealed now. */
  sha256: string;
  evaluatedAt: string;
  elapsedMs: number;
  /** Seals of this version, newest first. */
  seals: SealMeta[];
}

export interface DriftView {
  seal: SealMeta;
  verified: boolean;
  problem?: string;
  drift: DriftSummary | null;
  currentSha256: string;
  current: PackSummary;
  evaluatedAt: string;
  elapsedMs: number;
}

export interface ExportView {
  source: 'current' | 'sealed';
  baseName: string;
  sha256: string;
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
  getRelease: (args: { versionId: string; siteUrl?: string }) => ReleaseResponse;
  sealRelease: (args: { versionId: string; siteUrl?: string }) => SealResponse;
  checkDrift: (args: { versionId: string; sealId?: string; siteUrl?: string }) => DriftResponse;
  exportPack: (args: { versionId: string; sealId?: string; siteUrl?: string }) => ExportResponse;
};
