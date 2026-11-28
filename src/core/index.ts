/** Public surface of the ChangeProof engine. Pure TypeScript: no Forge or Jira imports. */
export * from './types';
export { DEFAULT_POLICY, resolvePolicy, type Policy } from './policy';
export { evaluateChange, evaluateRelease, compareIssueKeys, type EvaluateOptions } from './evaluate';
export { analyzeApprovals, findApprovals, type ApprovalAnalysis, type RejectedApproval } from './approvals';
export { CONTROL_TITLES } from './evidence';
export { canonicalJson, type JsonValue } from './canonical-json';
export { sha256 } from './hash';
export {
  PACK_SCHEMA,
  buildPackSnapshot,
  diffPacks,
  fingerprintPack,
  type BuildPackInput,
  type FieldDiff,
  type PackDiff,
  type PackEntry,
  type PackSnapshot,
  type PackVersion
} from './pack';
