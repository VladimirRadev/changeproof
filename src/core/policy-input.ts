/**
 * Validation of a policy that a person typed into the project settings page (or that
 * was read back from storage). Lists may arrive as arrays or as comma / new-line
 * separated text; missing fields take the defaults; unknown fields are dropped.
 * The result is either a complete Policy or one error message per field.
 */
import { resolvePolicy, type Policy } from './policy';

export const POLICY_LIMITS = Object.freeze({ maxListItems: 20, maxTextLength: 100, maxKeywordLength: 30, maxFollowUpDays: 90 });

export type PolicyField = keyof Policy;
export type PolicyErrors = Partial<Record<PolicyField | 'form', string>>;
export type PolicyValidation = { ok: true; policy: Policy } | { ok: false; errors: PolicyErrors };

type ListField =
  | 'approvalStatuses'
  | 'approvalCommentPrefixes'
  | 'approvalCommentKeywords'
  | 'implementationStatuses'
  | 'doneStatuses'
  | 'frozenFields'
  | 'riskIssueTypes';

const LIST_FIELDS: readonly ListField[] = [
  'approvalStatuses',
  'approvalCommentPrefixes',
  'approvalCommentKeywords',
  'implementationStatuses',
  'doneStatuses',
  'frozenFields',
  'riskIssueTypes'
];

const LABEL_FIELDS = ['standardChangeLabel', 'testedLabel', 'emergencyLabel'] as const;

/** `"A, B\nC"` or `["A", " b "]` -> trimmed, non-empty, case-insensitively unique names; null if not text. */
export function parseList(value: unknown): string[] | null {
  let items: unknown[];
  if (typeof value === 'string') items = value.split(/[,\n]/);
  else if (Array.isArray(value)) items = value;
  else return null;
  if (!items.every((item) => typeof item === 'string')) return null;
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items as string[]) {
    const name = item.trim();
    const folded = name.toLowerCase();
    if (name === '' || seen.has(folded)) continue;
    seen.add(folded);
    result.push(name);
  }
  return result;
}

function canonicalTimeZone(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: value.trim() }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

function parseDays(value: unknown): number | null {
  const text = typeof value === 'string' ? value.trim() : value;
  const days = typeof text === 'number' ? text : typeof text === 'string' && /^\d+$/.test(text) ? Number(text) : NaN;
  return Number.isInteger(days) && days >= 0 && days <= POLICY_LIMITS.maxFollowUpDays ? days : null;
}

export function validatePolicyInput(input: unknown): PolicyValidation {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, errors: { form: 'The policy must be an object.' } };
  }
  const raw = input as Record<string, unknown>;
  const has = (field: PolicyField): boolean => raw[field] !== undefined;
  const errors: PolicyErrors = {};
  const policy: Policy = resolvePolicy();

  for (const field of LIST_FIELDS) {
    if (!has(field)) continue;
    const list = parseList(raw[field]);
    if (list === null) errors[field] = 'Enter names separated by commas.';
    else if (list.length > POLICY_LIMITS.maxListItems) errors[field] = `Enter at most ${POLICY_LIMITS.maxListItems} names.`;
    else if (list.some((name) => name.length > POLICY_LIMITS.maxTextLength)) {
      errors[field] = `Each name can have at most ${POLICY_LIMITS.maxTextLength} characters.`;
    } else policy[field] = list;
  }

  if (has('riskUrlPattern')) {
    const value = raw.riskUrlPattern;
    if (typeof value !== 'string') errors.riskUrlPattern = 'Enter text.';
    else if (value.trim().length > POLICY_LIMITS.maxTextLength) errors.riskUrlPattern = `Use at most ${POLICY_LIMITS.maxTextLength} characters.`;
    else policy.riskUrlPattern = value.trim();
  }

  for (const field of LABEL_FIELDS) {
    if (!has(field)) continue;
    const value = raw[field];
    if (typeof value !== 'string') errors[field] = 'Enter text.';
    else if (/\s/.test(value.trim())) errors[field] = 'A Jira label cannot contain spaces.';
    else if (value.trim().length > POLICY_LIMITS.maxTextLength) errors[field] = `Use at most ${POLICY_LIMITS.maxTextLength} characters.`;
    else policy[field] = value.trim();
  }

  if (has('testKeyword')) {
    const value = typeof raw.testKeyword === 'string' ? raw.testKeyword.trim() : '';
    if (value === '' || /\s/.test(value) || value.length > POLICY_LIMITS.maxKeywordLength) {
      errors.testKeyword = 'Enter one word, for example "test".';
    } else policy.testKeyword = value;
  }

  if (has('releaseTimeZone')) {
    const zone = canonicalTimeZone(raw.releaseTimeZone);
    if (zone === null) errors.releaseTimeZone = 'Enter an IANA time zone such as UTC or Europe/Berlin.';
    else policy.releaseTimeZone = zone;
  }

  if (has('emergencyFollowUpDays')) {
    const days = parseDays(raw.emergencyFollowUpDays);
    if (days === null) errors.emergencyFollowUpDays = `Enter a whole number from 0 to ${POLICY_LIMITS.maxFollowUpDays}.`;
    else policy.emergencyFollowUpDays = days;
  }

  if (has('reworkRevokesApproval')) {
    if (typeof raw.reworkRevokesApproval !== 'boolean') errors.reworkRevokesApproval = 'Choose on or off.';
    else policy.reworkRevokesApproval = raw.reworkRevokesApproval;
  }

  // Rules that span fields: only checked when the fields themselves are valid.
  const approvalRules = policy.approvalStatuses.length + policy.approvalCommentPrefixes.length + policy.approvalCommentKeywords.length;
  if (!errors.approvalStatuses && approvalRules === 0) {
    errors.approvalStatuses =
      'Give at least one approval status, comment prefix or keyword; otherwise no change can ever be approved.';
  }
  if (!errors.frozenFields && policy.frozenFields.length === 0) {
    errors.frozenFields = 'List at least one field; otherwise edits after approval cannot be detected.';
  }
  if (!errors.riskUrlPattern && !errors.riskIssueTypes && policy.riskUrlPattern === '' && policy.riskIssueTypes.length === 0) {
    errors.riskUrlPattern = 'Give a URL pattern or at least one risk issue type; otherwise no risk assessment can ever be found.';
  }

  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, policy };
}
