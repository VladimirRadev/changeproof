/**
 * The "Create sample release" plan: twelve payments changes (taken from scripts/seed-demo.mjs)
 * and the steps each one gets through the Jira REST API. Two real accounts act, so Jira
 * stamps every step with who did it and when: the ChangeProof app account plays the engineer
 * (it is assigned the work and moves it through the workflow) and the administrator who
 * pressed the button plays the approver. The plan holds no verdicts: the engine judges the
 * resulting history exactly as it judges any other work item.
 */
import type { Policy } from '../core/policy';
import { inNames, sameName } from '../core/text';
import type { RawIssueTypeStatuses, RawTransition } from '../jira/raw-types';

/** `you` = the administrator who pressed the button; `app` = the ChangeProof app account. */
export type Actor = 'you' | 'app';

export type SampleStep =
  /** A move into an implementation status. */
  | { kind: 'start'; by: Actor }
  /** A move into a done status. */
  | { kind: 'finish'; by: Actor }
  /** An approval comment by you, worded by the project policy. */
  | { kind: 'approve'; text: string }
  /** A plain comment by you, no approval. */
  | { kind: 'comment'; text: string }
  /** You hand the work item to someone else. */
  | { kind: 'assign'; to: Actor }
  /** Summary and description edited. */
  | { kind: 'edit'; by: Actor; summary: string; description: string };

export interface SampleItem {
  summary: string;
  description: string;
  /** Set at creation, mapped to the project policy's label names. */
  labels: ('standard' | 'tested' | 'emergency')[];
  assignee: Actor;
  steps: SampleStep[];
}

export const SAMPLE_VERSION = 'Sample 2.4';
/** Days from today to the sample version's release date. */
export const SAMPLE_RELEASE_IN_DAYS = 14;

const start = (by: Actor): SampleStep => ({ kind: 'start', by });
const finish = (by: Actor): SampleStep => ({ kind: 'finish', by });
const approve = (text: string): SampleStep => ({ kind: 'approve', text });

export const SAMPLE_ITEMS: readonly SampleItem[] = [
  {
    summary: 'Rotate HSM key for SEPA Instant signing',
    description:
      'Rotate the HSM signing key used for SEPA Instant (SCT Inst) messages before the annual expiry. Pre-approved standard change (annual key rotation).',
    labels: ['standard', 'tested'],
    assignee: 'app',
    steps: [start('app'), approve('Key ceremony log reviewed; signatures verified in the test environment.'), finish('app')]
  },
  {
    summary: 'Update ISO 20022 pacs.008 mapping for SEPA Credit Transfer',
    description:
      'Map the new structured remittance fields of the 2025 SEPA Credit Transfer rulebook in the pacs.008 builder. Pre-approved standard change (rulebook update).',
    labels: ['standard', 'tested'],
    assignee: 'app',
    steps: [start('app'), approve('Mapping regression reviewed: 412 of 412 cases passed.'), finish('app')]
  },
  {
    summary: 'Renew TLS certificates on the acquirer gateway',
    description: 'Renew the TLS server and client certificates of the acquirer gateway 30 days before expiry. Pre-approved standard change.',
    labels: ['standard', 'tested'],
    assignee: 'app',
    steps: [start('app'), approve('Certificate chain and OCSP stapling checked on all three endpoints.')]
  },
  {
    summary: 'Raise velocity-limit alerts for corporate cards',
    description:
      'Alert the card-risk desk when a corporate card exceeds 25 authorisations per hour or EUR 20,000 per day. Pre-approved standard change (alert threshold).',
    labels: ['standard', 'tested'],
    assignee: 'you',
    steps: [start('you'), approve('Thresholds match the card-risk policy.')]
  },
  {
    summary: 'Tokenize stored PANs with network tokens (VTS / MDES)',
    description:
      'Replace stored card numbers with Visa Token Service and Mastercard MDES network tokens for card-on-file merchants; keep the PAN only in the vault.',
    labels: ['tested'],
    assignee: 'app',
    steps: [start('you'), approve('Token vault design reviewed.')]
  },
  {
    summary: 'Raise AML monitoring threshold for instant payments',
    description:
      'Raise the transaction monitoring alert threshold for SCT Inst from EUR 10,000 to EUR 15,000 after the Q3 alert tuning review. Pre-approved standard change (threshold within the approved range).',
    labels: ['standard', 'tested'],
    assignee: 'you',
    steps: [{ kind: 'assign', to: 'app' }, start('app'), approve('Tuning review results accepted.')]
  },
  {
    summary: 'Move SEPA batch settlement cut-off to 16:00 CET',
    description:
      'Move the daily SEPA Credit Transfer batch settlement cut-off from 15:00 to 16:00 CET to match the new CSM window. Pre-approved standard change (cut-off schedule).',
    labels: ['standard', 'tested'],
    assignee: 'app',
    steps: [
      start('app'),
      approve('Cut-off change agreed with treasury.'),
      {
        kind: 'edit',
        by: 'app',
        summary: 'Move SEPA batch settlement cut-off to 17:00 CET',
        description: 'Move the daily SEPA Credit Transfer batch settlement cut-off from 15:00 to 17:00 CET; treasury asked for one more hour.'
      }
    ]
  },
  {
    summary: 'Retry merchant webhooks with exponential backoff',
    description: 'Retry failed merchant webhook deliveries with exponential backoff (1 min to 12 h, 10 attempts) and a dead-letter queue.',
    labels: ['tested'],
    assignee: 'app',
    steps: [start('app'), approve('Retry schedule and dead-letter handling reviewed.')]
  },
  {
    summary: 'Apply PSD2 SCA exemption for low-value contactless',
    description:
      'Apply the low-value contactless SCA exemption (EUR 50 per transaction, EUR 150 or 5 transactions cumulative) of PSD2 RTS Article 11. Pre-approved standard change (limits set by the RTS).',
    labels: ['standard'],
    assignee: 'app',
    steps: [start('app'), approve('Exemption limits match RTS Article 11.')]
  },
  {
    summary: 'Enable Apple Pay merchant tokens for recurring payments',
    description: 'Use Apple Pay merchant tokens (MPAN) for subscriptions so recurring charges survive a device change.',
    labels: ['tested'],
    assignee: 'app',
    steps: [start('app'), { kind: 'comment', text: 'Waiting for the payments architecture board before sign-off.' }]
  },
  {
    summary: 'Hotfix: block duplicate refunds on partial captures',
    description:
      'Production incident: a retried refund call on a partially captured payment could refund twice. Block a second refund while the first is pending.',
    labels: ['emergency', 'tested'],
    assignee: 'app',
    steps: [
      start('app'),
      finish('app'),
      approve('Emergency change reviewed after the fix: the duplicate-refund block is verified in production and the incident is closed.')
    ]
  },
  {
    summary: 'Emergency fix: reject malformed IBANs in bulk payment files',
    description:
      'Production incident: bulk payment files with malformed IBANs stopped the whole batch. Reject the bad lines and process the rest.',
    labels: ['emergency', 'tested'],
    assignee: 'app',
    steps: [start('app'), finish('app')]
  }
];

const first = (names: readonly string[]): string | undefined => names.map((n) => n.trim()).find((n) => n !== '');

/** The item's labels under the project policy's names; a label the policy turned off (empty) is left out. */
export function sampleLabels(item: SampleItem, policy: Policy): string[] {
  const names = { standard: policy.standardChangeLabel, tested: policy.testedLabel, emergency: policy.emergencyLabel };
  return item.labels.map((label) => names[label].trim()).filter((label) => label !== '');
}

/** An approval comment as the policy defines one: its first prefix as a statement, else its first command on its own line. */
export function approvalComment(policy: Policy, reason: string): string | null {
  const prefix = first(policy.approvalCommentPrefixes);
  if (prefix) return `${prefix}. ${reason}`;
  const command = first(policy.approvalCommentKeywords);
  return command ? `${reason}\n${command}` : null;
}

/** `Sample 2.4`, or `Sample 2.4 (n)` with the first n not yet taken in the project. */
export function nextSampleVersionName(existing: readonly string[]): string {
  for (let n = 1; ; n++) {
    const name = n === 1 ? SAMPLE_VERSION : `${SAMPLE_VERSION} (${n})`;
    if (!inNames(name, existing)) return name;
  }
}

export const isSampleVersionName = (name: string): boolean =>
  name === SAMPLE_VERSION || new RegExp(`^${SAMPLE_VERSION.replace('.', '\\.')} \\(\\d+\\)$`).test(name);

/**
 * The transition for a step. `start` needs a status the policy names as implementation
 * status (the engine matches those by name); `finish` takes any status of the done category.
 */
export function pickTransition(transitions: readonly RawTransition[], goal: 'start' | 'finish', policy: Policy): string | null {
  const fits = (t: RawTransition): boolean =>
    goal === 'start' ? inNames(t.to?.name, policy.implementationStatuses) : t.to?.statusCategory?.key === 'done';
  return transitions.find(fits)?.id ?? null;
}

const PREFERRED_TYPES = ['Task', 'Story', 'Bug'];

/** A standard work item type (Task first) whose workflow has an implementation status and a done status. */
export function chooseIssueType(types: readonly RawIssueTypeStatuses[], policy: Policy): { id: string; name: string } | null {
  const usable = types.filter(
    (t) =>
      t.id &&
      !t.subtask &&
      !sameName(t.name, 'Epic') &&
      (t.statuses ?? []).some((s) => inNames(s.name, policy.implementationStatuses)) &&
      (t.statuses ?? []).some((s) => s.statusCategory?.key === 'done')
  );
  const rank = (name: string | undefined): number => {
    const index = PREFERRED_TYPES.findIndex((p) => sameName(p, name));
    return index < 0 ? PREFERRED_TYPES.length : index;
  };
  const best = [...usable].sort((a, b) => rank(a.name) - rank(b.name))[0];
  return best ? { id: String(best.id), name: best.name ?? '' } : null;
}
