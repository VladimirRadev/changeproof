import { describe, expect, it } from 'vitest';
import { DEFAULT_POLICY, resolvePolicy } from '../../src/core/policy';
import { POLICY_LIMITS, parseList, validatePolicyInput } from '../../src/core/policy-input';

function expectErrors(input: unknown) {
  const result = validatePolicyInput(input);
  if (result.ok) throw new Error('expected validation errors');
  return result.errors;
}

function expectPolicy(input: unknown) {
  const result = validatePolicyInput(input);
  if (!result.ok) throw new Error(`unexpected errors: ${JSON.stringify(result.errors)}`);
  return result.policy;
}

describe('parseList', () => {
  it('splits text on commas and new lines, trims and drops empty entries', () => {
    expect(parseList(' Approved , Ready for release\nReady to deploy,, \n')).toEqual([
      'Approved',
      'Ready for release',
      'Ready to deploy'
    ]);
  });

  it('accepts arrays and removes case-insensitive duplicates, keeping the first spelling', () => {
    expect(parseList(['Approved', ' approved ', 'Done'])).toEqual(['Approved', 'Done']);
  });

  it('returns null for anything that is not text or a list of text', () => {
    expect(parseList(42)).toBeNull();
    expect(parseList(['ok', 3])).toBeNull();
    expect(parseList(null)).toBeNull();
  });
});

describe('validatePolicyInput', () => {
  it('returns the default policy for an empty object', () => {
    expect(expectPolicy({})).toEqual(resolvePolicy());
  });

  it('fills fields that are missing with the defaults and ignores unknown fields', () => {
    const policy = expectPolicy({ testedLabel: 'qa-passed', unknownField: 'x' });
    expect(policy.testedLabel).toBe('qa-passed');
    expect(policy.approvalStatuses).toEqual(DEFAULT_POLICY.approvalStatuses);
    expect(policy).not.toHaveProperty('unknownField');
  });

  it('accepts form text for lists, numbers and booleans', () => {
    const policy = expectPolicy({
      approvalStatuses: 'Approved, CAB approved',
      emergencyFollowUpDays: ' 5 ',
      reworkRevokesApproval: false,
      frozenFields: ['summary', 'description', 'Fix Version', 'Pull request']
    });
    expect(policy.approvalStatuses).toEqual(['Approved', 'CAB approved']);
    expect(policy.emergencyFollowUpDays).toBe(5);
    expect(policy.reworkRevokesApproval).toBe(false);
    expect(policy.frozenFields).toContain('Pull request');
  });

  it('trims single values and normalises the time zone name', () => {
    const policy = expectPolicy({ releaseTimeZone: ' europe/sofia ', emergencyLabel: ' hotfix ', riskSpaceKey: ' PAYRISK ' });
    expect(policy.releaseTimeZone).toBe('Europe/Sofia');
    expect(policy.emergencyLabel).toBe('hotfix');
    expect(policy.riskSpaceKey).toBe('PAYRISK');
  });

  it('rejects input that is not an object', () => {
    expect(expectErrors('nope')).toEqual({ form: 'The policy must be an object.' });
    expect(expectErrors(null)).toEqual({ form: 'The policy must be an object.' });
    expect(expectErrors([])).toEqual({ form: 'The policy must be an object.' });
  });

  it('requires at least one way to record an approval', () => {
    const errors = expectErrors({ approvalStatuses: '', approvalCommentPrefixes: [], approvalCommentKeywords: ' ' });
    expect(errors.approvalStatuses).toMatch(/at least one approval status, comment prefix or keyword/);
  });

  it('accepts comment-only approval rules', () => {
    expect(expectPolicy({ approvalStatuses: [], approvalCommentKeywords: '/approve' }).approvalStatuses).toEqual([]);
  });

  it('rejects lists of the wrong type, too long lists and too long names', () => {
    const tooMany = Array.from({ length: POLICY_LIMITS.maxListItems + 1 }, (_, i) => `Status ${i}`);
    const errors = expectErrors({
      doneStatuses: 7,
      implementationStatuses: tooMany,
      riskIssueTypes: ['x'.repeat(POLICY_LIMITS.maxTextLength + 1)]
    });
    expect(errors.doneStatuses).toBe('Enter names separated by commas.');
    expect(errors.implementationStatuses).toBe(`Enter at most ${POLICY_LIMITS.maxListItems} names.`);
    expect(errors.riskIssueTypes).toBe(`Each name can have at most ${POLICY_LIMITS.maxTextLength} characters.`);
  });

  it('requires at least one frozen field', () => {
    expect(expectErrors({ frozenFields: '' }).frozenFields).toMatch(/at least one field/);
  });

  it('validates the optional risk space key; Confluence pages always count, so no risk issue type is needed', () => {
    expect(expectPolicy({ riskSpaceKey: '', riskIssueTypes: '' }).riskIssueTypes).toEqual([]);
    expect(expectErrors({ riskSpaceKey: 'PAY RISK' }).riskSpaceKey).toBe('Enter one Confluence space key, for example PAYRISK.');
    expect(expectPolicy({ riskSpaceKey: '~712020abc' }).riskSpaceKey).toBe('~712020abc');
  });

  it('rejects text fields of the wrong type or length', () => {
    const errors = expectErrors({ riskSpaceKey: 5, standardChangeLabel: 'x'.repeat(POLICY_LIMITS.maxTextLength + 1) });
    expect(errors.riskSpaceKey).toBe('Enter one Confluence space key, for example PAYRISK.');
    expect(errors.standardChangeLabel).toBe(`Use at most ${POLICY_LIMITS.maxTextLength} characters.`);
  });

  it('rejects labels with spaces, because Jira labels cannot contain spaces', () => {
    const errors = expectErrors({ testedLabel: 'qa passed', emergencyLabel: 'emergency change', standardChangeLabel: 'std change' });
    expect(errors.testedLabel).toBe('A Jira label cannot contain spaces.');
    expect(errors.emergencyLabel).toBe('A Jira label cannot contain spaces.');
    expect(errors.standardChangeLabel).toBe('A Jira label cannot contain spaces.');
  });

  it('allows an empty label, which turns that rule off', () => {
    const policy = expectPolicy({ standardChangeLabel: '', testedLabel: '', emergencyLabel: '' });
    expect([policy.standardChangeLabel, policy.testedLabel, policy.emergencyLabel]).toEqual(['', '', '']);
  });

  it('requires a single-word test keyword', () => {
    expect(expectErrors({ testKeyword: '' }).testKeyword).toBe('Enter one word, for example "test".');
    expect(expectErrors({ testKeyword: 'qa check' }).testKeyword).toBe('Enter one word, for example "test".');
    expect(expectErrors({ testKeyword: 'x'.repeat(31) }).testKeyword).toBe('Enter one word, for example "test".');
  });

  it('rejects an unknown time zone', () => {
    expect(expectErrors({ releaseTimeZone: 'Mars/Olympus' }).releaseTimeZone).toBe(
      'Enter an IANA time zone such as UTC or Europe/Berlin.'
    );
    expect(expectErrors({ releaseTimeZone: '' }).releaseTimeZone).toBe('Enter an IANA time zone such as UTC or Europe/Berlin.');
    expect(expectErrors({ releaseTimeZone: 3 }).releaseTimeZone).toBe('Enter an IANA time zone such as UTC or Europe/Berlin.');
  });

  it('requires a whole number of follow-up days between 0 and the maximum', () => {
    const message = `Enter a whole number from 0 to ${POLICY_LIMITS.maxFollowUpDays}.`;
    expect(expectErrors({ emergencyFollowUpDays: -1 }).emergencyFollowUpDays).toBe(message);
    expect(expectErrors({ emergencyFollowUpDays: 2.5 }).emergencyFollowUpDays).toBe(message);
    expect(expectErrors({ emergencyFollowUpDays: 'three' }).emergencyFollowUpDays).toBe(message);
    expect(expectErrors({ emergencyFollowUpDays: '' }).emergencyFollowUpDays).toBe(message);
    expect(expectErrors({ emergencyFollowUpDays: POLICY_LIMITS.maxFollowUpDays + 1 }).emergencyFollowUpDays).toBe(message);
    expect(expectPolicy({ emergencyFollowUpDays: 0 }).emergencyFollowUpDays).toBe(0);
  });

  it('requires a boolean for the rework rule', () => {
    expect(expectErrors({ reworkRevokesApproval: 'yes' }).reworkRevokesApproval).toBe('Choose on or off.');
  });
});
