import { analyzeApprovals, type ApprovalAnalysis } from './approvals';
import type { Policy } from './policy';
import { toMillis } from './time';
import type { ChangeRecord, ControlResult } from './types';

/** Everything a control needs, computed once per evaluation. */
export interface ControlContext {
  record: ChangeRecord;
  policy: Policy;
  /** Instant the evaluation refers to, as given and as epoch milliseconds. */
  asOf: string;
  asOfMs: number;
  approvals: ApprovalAnalysis;
}

export type ControlCheck = (context: ControlContext) => ControlResult;

export function createContext(record: ChangeRecord, policy: Policy, asOf: string): ControlContext {
  return { record, policy, asOf, asOfMs: toMillis(asOf), approvals: analyzeApprovals(record, policy) };
}
