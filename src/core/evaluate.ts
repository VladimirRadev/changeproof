import { createContext, type ControlCheck } from './context';
import { checkApprovalRecorded } from './controls/c1-approval-recorded';
import { checkIndependentApprover } from './controls/c2-independent-approver';
import { checkApprovedBeforeRelease } from './controls/c3-approved-before-release';
import { checkNoChangeAfterApproval } from './controls/c4-no-change-after-approval';
import { checkRiskAssessment } from './controls/c5-risk-assessment';
import { checkTestEvidence } from './controls/c6-test-evidence';
import { checkEmergencyFollowUp } from './controls/c7-emergency-follow-up';
import { checkCodeReviewed } from './controls/c8-code-reviewed';
import type { Policy } from './policy';
import { withNextStep } from './next-step';
import {
  CONTROL_IDS,
  type ChangeEvaluation,
  type ChangeRecord,
  type ControlId,
  type ReleaseEvaluation,
  type ReleaseGap,
  type StatusCounts
} from './types';

/** Controls of the verdict in display order C1..C7; C8 runs apart (supplementary). */
const CHECKS: readonly ControlCheck[] = [
  checkApprovalRecorded,
  checkIndependentApprover,
  checkApprovedBeforeRelease,
  checkNoChangeAfterApproval,
  checkRiskAssessment,
  checkTestEvidence,
  checkEmergencyFollowUp
];

export interface EvaluateOptions {
  /** ISO timestamp the evaluation refers to; the caller passes "now". */
  asOf: string;
}

/** Runs C1..C7 on one change (audit-ready only when every applicable one passes), and C8 apart from the verdict. */
export function evaluateChange(record: ChangeRecord, policy: Policy, { asOf }: EvaluateOptions): ChangeEvaluation {
  const context = createContext(record, policy, asOf);
  const controls = CHECKS.map((check) => withNextStep(check(context), policy));
  const ready = controls.every((c) => c.status === 'PASS' || c.status === 'NA');
  return {
    issueKey: record.key,
    summary: record.summary,
    url: record.url,
    status: record.status,
    assignee: record.assignee,
    approval: context.approvals.effective,
    verdict: ready ? 'AUDIT_READY' : 'NOT_READY',
    controls,
    ...(record.codeActivity ? { code: record.codeActivity } : {}),
    codeReview: checkCodeReviewed(context),
    asOf
  };
}

/** Orders `PAY-9` before `PAY-10`: project key as text, then the number. */
export function compareIssueKeys(a: string, b: string): number {
  const [pa = '', na = ''] = a.split('-');
  const [pb = '', nb = ''] = b.split('-');
  if (pa !== pb) return pa < pb ? -1 : 1;
  const diff = Number(na) - Number(nb);
  if (diff !== 0 && !Number.isNaN(diff)) return diff;
  return a < b ? -1 : a > b ? 1 : 0;
}

const emptyCounts = (): StatusCounts => ({ PASS: 0, FAIL: 0, WARN: 0, NA: 0 });

/** Evaluates every change of a release and adds the counts the release view shows. */
export function evaluateRelease(records: readonly ChangeRecord[], policy: Policy, options: EvaluateOptions): ReleaseEvaluation {
  const changes = [...records]
    .sort((a, b) => compareIssueKeys(a.key, b.key))
    .map((record) => evaluateChange(record, policy, options));

  const perControl = Object.fromEntries(CONTROL_IDS.map((id) => [id, emptyCounts()])) as Record<ControlId, StatusCounts>;
  const gaps: ReleaseGap[] = [];
  for (const change of changes) {
    for (const control of change.controls) {
      perControl[control.id][control.status] += 1;
      if (control.status === 'FAIL' || control.status === 'WARN') {
        gaps.push({ issueKey: change.issueKey, control: control.id, status: control.status, evidence: control.evidence });
      }
    }
  }

  const auditReady = changes.filter((c) => c.verdict === 'AUDIT_READY').length;
  return {
    total: changes.length,
    auditReady,
    auditReadyPercent: changes.length === 0 ? null : Math.round((100 * auditReady) / changes.length),
    sodViolations: perControl.C2.FAIL,
    editsAfterApproval: perControl.C4.FAIL,
    perControl,
    gaps,
    changes
  };
}
