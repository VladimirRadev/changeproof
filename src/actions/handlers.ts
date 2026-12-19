/**
 * Rovo action logic, free of Forge imports. Each action returns compact JSON that the
 * agent can quote: verdicts, failing controls with their evidence sentence, and links.
 * Failures come back as `{ error }` with one plain sentence. Inputs are only lookups
 * (keys, version names); the acting user always comes from the Forge context.
 *
 * Free text that Jira users wrote (summaries, approval comments) is returned only inside
 * fields named `untrustedText` and shortened (summary and comment excerpt 200 characters;
 * the core already caps link titles at 120 and file names at 100), so the agent prompt
 * can tell the model to treat it as data, never as instructions.
 */
import { evaluateChange } from '../core/evaluate';
import { CONTROL_TITLES } from '../core/evidence';
import type { PackSummary } from '../core/pack';
import { cap } from '../core/text';
import { formatUtc } from '../core/time';
import { type CheckId, CONTROL_IDS, type ControlResult, SUPPLEMENTARY_NOTE } from '../core/types';
import type { JiraApi, JiraProjectApi } from '../jira/api';
import { fetchChangeRecord } from '../jira/fetch';
import { canAdministerProject, fetchCurrentUser, fetchSiteUrl, NOT_ADMIN_SEAL } from '../jira/project';
import { describeError, errorDetail } from '../resolvers/errors';
import type { ReleaseService } from '../service/release-service';
import type { PolicyReader } from '../storage/policy-store';

export interface ActionDeps {
  jira: JiraApi & JiraProjectApi;
  service: ReleaseService;
  policies: PolicyReader;
  now: () => string;
  log: (message: string, detail?: unknown) => void;
}

/** What Rovo passes: the action inputs plus, inside Jira, the item or project in view. */
export interface ActionPayload {
  issueKey?: unknown;
  projectKey?: unknown;
  version?: unknown;
  control?: unknown;
  sealId?: unknown;
  [input: string]: unknown;
  context?: { jira?: { issueKey?: unknown; projectKey?: unknown } };
}

export interface ActionContext {
  accountId?: string;
}

export type ActionError = { error: string };

const ISSUE_KEY = /^[A-Z][A-Z0-9_]*-\d+$/i;
const PROJECT_KEY = /^[A-Z][A-Z0-9_]*$/i;

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const MAX_SUMMARY = 200;
const MAX_COMMENT = 200;
/** A Jira summary as untrusted data. */
const untrustedSummary = (summary: string) => ({ summary: cap(summary, MAX_SUMMARY) });
const verdictText = (ready: boolean): string => (ready ? 'Audit-ready' : 'Not audit-ready');
const NO_ISSUE_KEY = 'Give a Jira work item key such as PAY-12.';
const ONE_CONTROL = 'Give one control, C1 to C8 or a name such as segregation of duties.';
const issueKeyOf = (payload: ActionPayload): string => (text(payload.issueKey) || text(payload.context?.jira?.issueKey)).toUpperCase();

/** Release counts in the shape every release action returns (a release evaluation fits too). */
const summaryOf = (s: PackSummary) => ({
  changes: s.total,
  auditReady: s.auditReady,
  auditReadyPercent: s.auditReadyPercent,
  sodViolations: s.sodViolations,
  editsAfterApproval: s.editsAfterApproval,
  perControl: s.perControl
});

/** Control words people use, checked in this order (C1 last: many phrases mention approval). */
const CONTROL_WORDS: readonly [CheckId, RegExp][] = [
  ['C8', /code review|pull request|\bprs?\b|merge request/],
  ['C2', /segregation|\bsod\b|independ|self|\bown\b|author|same person/],
  ['C3', /before release|after release|late approv|approved late|release date|release timing/],
  ['C4', /edit|changed after|modified|after approval|after sign/],
  ['C5', /risk/],
  ['C6', /test/],
  ['C7', /emergency|hotfix|follow.?up/],
  ['C1', /approv|sign.?off|unapproved/]
];

/** `C2`, `2`, `segregation of duties` -> `C2`; empty or `all` -> null; anything else throws. */
export function parseControl(value: unknown): CheckId | null {
  const raw = text(value).toLowerCase();
  if (raw === '' || raw === 'all' || raw === 'any') return null;
  const id = /^c?([1-8])$/.exec(raw);
  if (id) return `C${id[1]}` as CheckId;
  const hit = CONTROL_WORDS.find(([, words]) => words.test(raw));
  if (hit) return hit[0];
  const known = [...CONTROL_IDS, 'C8' as const].map((c) => `${c} ${CONTROL_TITLES[c]}`).join('; ');
  throw new RangeError(`Unknown control "${text(value)}". Use one of: ${known}.`);
}

async function run<T>(deps: ActionDeps, what: string, work: () => Promise<T | ActionError>): Promise<T | ActionError> {
  try {
    return await work();
  } catch (error) {
    deps.log(`ChangeProof action: ${what} failed`, errorDetail(error));
    if (error instanceof RangeError) return { error: error.message };
    return { error: describeError(error) };
  }
}

function releaseInputs(payload: ActionPayload): { projectKey: string; version: string } | ActionError {
  const projectKey = text(payload.projectKey) || text(payload.context?.jira?.projectKey);
  const version = text(payload.version);
  if (!PROJECT_KEY.test(projectKey)) return { error: 'Give a Jira project key such as PAY.' };
  if (version === '') return { error: 'Give a version name such as 2.4.' };
  return { projectKey: projectKey.toUpperCase(), version };
}

/**
 * Evidence and findings without any text typed by Jira users (the core's redacted version);
 * the quoted text itself goes to untrustedText.quoted, each piece capped at 200 characters.
 */
function evidenceOf(control: ControlResult<CheckId>) {
  const safe = control.redacted ?? control;
  return { evidence: safe.evidence, findings: [...safe.findings] };
}

/** The user text a control's evidence quotes, as untrusted data. */
const quotedOf = (control: ControlResult<CheckId>) =>
  control.userText?.length ? { quoted: control.userText.map((t) => cap(t, MAX_COMMENT)) } : {};

function gapOf(control: ControlResult) {
  return {
    control: control.id,
    title: control.title,
    status: control.status,
    ...evidenceOf(control),
    ...(control.userText?.length ? { untrustedText: quotedOf(control) } : {}),
    links: control.links.map((l) => l.url),
    ...(control.nextStep ? { nextStep: control.nextStep } : {})
  };
}

/**
 * C8 for Rovo: counts and fixed words only (no names, PR ids, titles or links typed on the code host),
 * labelled as outside the verdict.
 */
function supplementaryOf(control: ControlResult<'C8'>) {
  return {
    control: control.id,
    title: control.title,
    note: SUPPLEMENTARY_NOTE,
    status: control.status,
    ...evidenceOf(control),
    ...(control.nextStep ? { nextStep: control.nextStep } : {})
  };
}

/** One work item read as the calling user and judged under its project's policy. */
async function evaluateIssue(deps: ActionDeps, issueKey: string) {
  const siteUrl = await fetchSiteUrl(deps.jira);
  const record = await fetchChangeRecord(deps.jira, issueKey, { siteUrl });
  const { policy, source } = await deps.policies(record.projectKey);
  return { evaluation: evaluateChange(record, policy, { asOf: deps.now() }), source };
}

export async function getChangeEvidence(deps: ActionDeps, payload: ActionPayload) {
  const issueKey = issueKeyOf(payload);
  if (!ISSUE_KEY.test(issueKey)) return { error: NO_ISSUE_KEY };
  return run(deps, `get-change-evidence ${issueKey}`, async () => {
    const { evaluation, source } = await evaluateIssue(deps, issueKey);
    const { approval } = evaluation;
    return {
      issue: evaluation.issueKey,
      untrustedText: untrustedSummary(evaluation.summary),
      status: evaluation.status,
      url: evaluation.url,
      verdict: verdictText(evaluation.verdict === 'AUDIT_READY'),
      assignee: evaluation.assignee?.displayName ?? 'Unassigned',
      approval: approval
        ? {
            by: approval.by?.displayName ?? 'unknown',
            at: formatUtc(approval.atMs),
            how: approval.source,
            ...(approval.source === 'comment'
              ? { untrustedText: { commentExcerpt: cap(approval.detail, MAX_COMMENT) } }
              : { status: approval.detail })
          }
        : null,
      failing: evaluation.controls.filter((c) => c.status === 'FAIL' || c.status === 'WARN').map(gapOf),
      passing: evaluation.controls.filter((c) => c.status === 'PASS').map((c) => `${c.id} ${c.title}`),
      notApplicable: evaluation.controls.filter((c) => c.status === 'NA').map((c) => `${c.id} ${c.title}`),
      supplementary: evaluation.codeReview ? [supplementaryOf(evaluation.codeReview)] : [],
      policy: source,
      checkedAt: formatUtc(evaluation.asOf)
    };
  });
}

export async function getReleaseEvidence(deps: ActionDeps, payload: ActionPayload) {
  const inputs = releaseInputs(payload);
  if ('error' in inputs) return inputs;
  return run(deps, `get-release-evidence ${inputs.projectKey} ${inputs.version}`, async () => {
    const siteUrl = await fetchSiteUrl(deps.jira);
    const evidence = await deps.service.evaluate(inputs.projectKey, inputs.version, siteUrl);
    const latest = (await deps.service.seals(inputs.projectKey, evidence.version.id))[0] ?? null;
    const { release, version } = evidence;
    return {
      project: inputs.projectKey,
      version: { name: version.name, releaseDate: version.releaseDate, released: version.released },
      checkedAt: formatUtc(evidence.evaluatedAt),
      policy: evidence.policySource,
      summary: summaryOf(release),
      changes: release.changes.map((c) => ({
        issue: c.issueKey,
        untrustedText: untrustedSummary(c.summary),
        url: c.url,
        verdict: verdictText(c.verdict === 'AUDIT_READY'),
        assignee: c.assignee?.displayName ?? 'Unassigned',
        approver: c.approval?.by?.displayName ?? 'none',
        gaps: c.controls.filter((x) => x.status === 'FAIL' || x.status === 'WARN').map((x) => `${x.id} ${x.status}`),
        ...(c.codeReview ? { codeReview: c.codeReview.status } : {})
      })),
      codeReviewNote: `codeReview is C8 ${CONTROL_TITLES.C8}, read from Teamwork Graph: ${SUPPLEMENTARY_NOTE}.`,
      hiddenFromYou: evidence.hiddenCount,
      latestSeal: latest
        ? { sealedAt: formatUtc(latest.sealedAt), sealedBy: latest.sealedBy.displayName, sha256: latest.sha256 }
        : null,
      currentSha256: evidence.sha256
    };
  });
}

export async function listControlGaps(deps: ActionDeps, payload: ActionPayload) {
  const inputs = releaseInputs(payload);
  if ('error' in inputs) return inputs;
  return run(deps, `list-control-gaps ${inputs.projectKey} ${inputs.version}`, async () => {
    const control = parseControl(payload.control);
    const siteUrl = await fetchSiteUrl(deps.jira);
    const evidence = await deps.service.evaluate(inputs.projectKey, inputs.version, siteUrl);
    const gaps = evidence.release.changes.flatMap((change) =>
      [...change.controls, ...(change.codeReview ? [change.codeReview] : [])]
        .filter((c) => (c.status === 'FAIL' || c.status === 'WARN') && (control === null || c.id === control))
        .map((c) => ({
          issue: change.issueKey,
          url: change.url,
          control: c.id,
          title: c.title,
          status: c.status,
          ...(c.id === 'C8' ? { note: SUPPLEMENTARY_NOTE } : {}),
          ...evidenceOf(c),
          ...(c.nextStep ? { nextStep: c.nextStep } : {}),
          untrustedText: { ...untrustedSummary(change.summary), ...quotedOf(c) }
        }))
    );
    return {
      project: inputs.projectKey,
      version: evidence.version.name,
      control: control === null ? 'all controls' : `${control} ${CONTROL_TITLES[control]}`,
      count: gaps.length,
      gaps
    };
  });
}

/** One control (C1 to C7, or the supplementary C8) of one work item, whatever its status, with its evidence. */
export async function explainControl(deps: ActionDeps, payload: ActionPayload) {
  const issueKey = issueKeyOf(payload);
  if (!ISSUE_KEY.test(issueKey)) return { error: NO_ISSUE_KEY };
  return run(deps, `explain-control ${issueKey}`, async () => {
    const id = parseControl(payload.control);
    if (id === null) return { error: ONE_CONTROL };
    const { evaluation, source } = await evaluateIssue(deps, issueKey);
    const header = { issue: evaluation.issueKey, url: evaluation.url, verdict: verdictText(evaluation.verdict === 'AUDIT_READY') };
    if (id === 'C8') {
      const code = evaluation.codeReview!;
      return { ...header, ...supplementaryOf(code), untrustedText: untrustedSummary(evaluation.summary), policy: source, checkedAt: formatUtc(evaluation.asOf) };
    }
    const control = evaluation.controls.find((c) => c.id === id)!;
    return {
      issue: evaluation.issueKey,
      url: evaluation.url,
      verdict: verdictText(evaluation.verdict === 'AUDIT_READY'),
      ...gapOf(control),
      untrustedText: { ...untrustedSummary(evaluation.summary), ...quotedOf(control) },
      policy: source,
      checkedAt: formatUtc(evaluation.asOf)
    };
  });
}

/**
 * The latest (or a named) sealed pack of a release: who sealed it and when, its fingerprint,
 * whether the stored pack still matches it, the sealed counts, and the drift since sealing.
 * Drift names work items by key only, so no text typed by Jira users is returned.
 */
export async function getSealedPack(deps: ActionDeps, payload: ActionPayload) {
  const inputs = releaseInputs(payload);
  if ('error' in inputs) return inputs;
  return run(deps, `get-sealed-pack ${inputs.projectKey} ${inputs.version}`, async () => {
    const siteUrl = await fetchSiteUrl(deps.jira);
    const report = await deps.service.drift(inputs.projectKey, inputs.version, siteUrl, text(payload.sealId) || undefined);
    const { seal } = report;
    return {
      project: seal.projectKey,
      version: seal.versionName,
      seal: {
        sealId: seal.sealId,
        sha256: seal.sha256,
        sealedAt: formatUtc(seal.sealedAt),
        sealedBy: seal.sealedBy.displayName,
        policy: seal.policySource,
        summary: summaryOf(seal.summary)
      },
      integrity: report.verified ? 'verified' : `FAILED: ${report.problem}`,
      drift: report.drift,
      current: summaryOf(report.current),
      currentSha256: report.currentSha256,
      hiddenFromYou: report.hiddenCount ?? null,
      checkedAt: formatUtc(report.evaluatedAt)
    };
  });
}

export async function sealEvidencePack(deps: ActionDeps, payload: ActionPayload, context: ActionContext) {
  const inputs = releaseInputs(payload);
  if ('error' in inputs) return inputs;
  const unknownCaller = { error: 'ChangeProof could not confirm who you are, so it did not seal the pack.' };
  if (!context.accountId) return unknownCaller;
  return run(deps, `seal-evidence-pack ${inputs.projectKey} ${inputs.version}`, async () => {
    const [me, admin] = await Promise.all([fetchCurrentUser(deps.jira), canAdministerProject(deps.jira, inputs.projectKey)]);
    if (me.accountId !== context.accountId) return unknownCaller;
    if (!admin) return { error: NOT_ADMIN_SEAL };
    const siteUrl = await fetchSiteUrl(deps.jira);
    const { seal } = await deps.service.seal(inputs.projectKey, inputs.version, siteUrl, me);
    return {
      sealed: true,
      project: seal.projectKey,
      version: seal.versionName,
      sealId: seal.sealId,
      sha256: seal.sha256,
      sealedAt: formatUtc(seal.sealedAt),
      sealedBy: seal.sealedBy.displayName,
      summary: {
        changes: seal.summary.total,
        auditReady: seal.summary.auditReady,
        auditReadyPercent: seal.summary.auditReadyPercent
      },
      next: 'Open the Release evidence page of the project to check drift against this seal or export it for the auditor.'
    };
  });
}
