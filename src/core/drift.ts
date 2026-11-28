/**
 * A reader-friendly summary of a PackDiff: which changes were added or removed since
 * sealing, which verdicts and control statuses flipped, and which changes only changed
 * their evidence text (for example a new approval comment or a renamed summary).
 */
import type { FieldDiff, PackDiff } from './pack';
import type { ControlId, ControlStatus, Verdict } from './types';

export interface DriftSummary {
  identical: boolean;
  added: string[];
  removed: string[];
  verdictChanges: { key: string; before: Verdict; after: Verdict }[];
  controlChanges: { key: string; control: ControlId; before: ControlStatus; after: ControlStatus }[];
  /** Keys of changes whose evidence changed while no verdict or control status changed. */
  evidenceChanges: string[];
  /** Summary fields that differ, e.g. `auditReady`, `perControl.C4.FAIL`. */
  summaryChanges: string[];
  policyChanged: boolean;
  versionChanges: FieldDiff[];
}

const CONTROL_STATUS_PATH = /^controls\.(C[1-7])\.status$/;

export function summarizeDrift(diff: PackDiff): DriftSummary {
  const verdictChanges: DriftSummary['verdictChanges'] = [];
  const controlChanges: DriftSummary['controlChanges'] = [];
  const evidenceChanges: string[] = [];

  for (const { key, changes } of diff.changed) {
    let statusChanged = false;
    for (const change of changes) {
      if (change.path === 'verdict') {
        verdictChanges.push({ key, before: change.before as Verdict, after: change.after as Verdict });
        statusChanged = true;
        continue;
      }
      const control = CONTROL_STATUS_PATH.exec(change.path);
      if (control) {
        controlChanges.push({
          key,
          control: control[1] as ControlId,
          before: change.before as ControlStatus,
          after: change.after as ControlStatus
        });
        statusChanged = true;
      }
    }
    if (!statusChanged) evidenceChanges.push(key);
  }

  return {
    identical: diff.identical,
    added: [...diff.added],
    removed: [...diff.removed],
    verdictChanges,
    controlChanges,
    evidenceChanges,
    summaryChanges: diff.summary.map((d) => d.path),
    policyChanged: diff.policy.length > 0,
    versionChanges: [...diff.version]
  };
}
