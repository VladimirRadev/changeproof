/**
 * Auditor exports of an evidence pack: a Markdown report, a CSV table and the canonical
 * JSON. The JSON export is byte-for-byte the text that was fingerprinted (for a seal: the
 * stored sealed document with who sealed it and when), so `sha256sum <file>.json`
 * reproduces the SHA-256 shown on the seal.
 */
import { canonicalJson } from './canonical-json';
import { CONTROL_TITLES } from './evidence';
import { sha256 as sha256Hex } from './hash';
import { fingerprintPack, type PackEntry, type PackPerson, type PackSnapshot } from './pack';
import { formatUtc } from './time';
import { CONTROL_IDS, type ControlStatus } from './types';

export interface ExportSeal {
  sealId: string;
  sha256: string;
  sealedAt: string;
  sealedBy: PackPerson;
}

export interface ExportInput {
  snapshot: PackSnapshot;
  /** The seal this snapshot was read from, or null for the current evidence. */
  seal: ExportSeal | null;
  generatedAt: string;
  /** Site base URL for issue links; '' leaves keys unlinked. */
  siteUrl: string;
  /** For a seal: the exact stored text that the seal's SHA-256 was computed over. */
  sealedJson?: string;
  /** Sealed work items left out because the viewer cannot see them in Jira. */
  hiddenCount?: number;
}

export interface ExportFiles {
  /** File name without extension, e.g. `changeproof-PAY-2.4-sealed-<id>`. */
  baseName: string;
  /** SHA-256 of `json`. */
  sha256: string;
  /** Sealed work items left out because the viewer cannot see them. */
  hiddenCount: number;
  markdown: string;
  csv: string;
  json: string;
}

const STATUS_LABEL: Record<ControlStatus, string> = { PASS: 'PASS', FAIL: 'FAIL', WARN: 'WARN', NA: 'N/A' };

/** RFC 4180 quoting, plus a leading apostrophe for cells a spreadsheet would run as a formula. */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * Text from Jira (summaries, names, evidence quoting comments or link titles) as inert
 * Markdown: line breaks flattened and every character that could start an image, a link,
 * HTML, emphasis, code, a heading or a table cell escaped with a backslash.
 */
export function markdownCell(value: string): string {
  return value.replace(/\s*\r?\n\s*/g, ' ').replace(/[\\`*_[\]()!<>#~|]/g, '\\$&');
}

const md = markdownCell;

const fileSafe = (value: string): string => value.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
const nameOf = (person: PackPerson | null | undefined): string => person?.displayName ?? '';
const gapsOf = (entry: PackEntry) => entry.controls.filter((c) => c.status === 'FAIL' || c.status === 'WARN');

function issueLink(key: string, siteUrl: string): string {
  return siteUrl ? `[${key}](${siteUrl}/browse/${key})` : key;
}

function percent(value: number | null): string {
  return value === null ? 'n/a' : `${value} %`;
}

export function hiddenSentence(count: number, sealSha256: string): string {
  const items = count === 1 ? '1 sealed work item is' : `${count} sealed work items are`;
  return (
    `${items} hidden from you or no longer in this version, and left out of this export, so its SHA-256 differs from ` +
    `the seal fingerprint ${sealSha256}.`
  );
}

function markdownReport({ snapshot, seal, generatedAt, siteUrl, hiddenCount = 0 }: ExportInput, sha256: string): string {
  const { summary, version, policy } = snapshot;
  const list = (values: readonly string[]): string => md(values.join(', ')) || '(none)';
  const lines: string[] = [];
  lines.push(`# ChangeProof evidence pack: ${md(snapshot.projectKey)} ${md(version.name)}`, '');
  lines.push(
    `- Project ${md(snapshot.projectKey)}, version ${md(version.name)} ${version.releaseDate ? `(release date ${md(version.releaseDate)})` : '(no release date)'}`
  );
  lines.push(
    seal
      ? `- Sealed ${formatUtc(seal.sealedAt)} by ${md(seal.sealedBy.displayName)} (account ${md(seal.sealedBy.accountId)}), seal ${md(seal.sealId)}`
      : `- Not sealed: current evidence generated ${formatUtc(generatedAt)}.`
  );
  if (seal && hiddenCount > 0) {
    lines.push(`- ${hiddenSentence(hiddenCount, seal.sha256)}`);
    lines.push(`- SHA-256 of the canonical JSON of this export: \`${sha256}\``, '');
  } else {
    lines.push(
      seal
        ? `- SHA-256 of the sealed JSON: \`${sha256}\` (covers the evidence, who sealed it and when; run \`sha256sum\` on the JSON export to check it)`
        : `- SHA-256 of the canonical JSON: \`${sha256}\` (run \`sha256sum\` on the JSON export to check it)`,
      ''
    );
  }

  lines.push('## Summary', '', '| Measure | Value |', '| --- | --- |');
  lines.push(`| Audit-ready | ${summary.auditReady} of ${summary.total} (${percent(summary.auditReadyPercent)}) |`);
  lines.push(`| Segregation-of-duties violations (C2 fail) | ${summary.sodViolations} |`);
  lines.push(`| Edited after approval (C4 fail) | ${summary.editsAfterApproval} |`, '');

  lines.push('| Control | Pass | Fail | Warn | N/A |', '| --- | --- | --- | --- | --- |');
  for (const id of CONTROL_IDS) {
    const c = summary.perControl[id];
    lines.push(`| ${id} ${CONTROL_TITLES[id]} | ${c.PASS} | ${c.FAIL} | ${c.WARN} | ${c.NA} |`);
  }
  lines.push('');

  lines.push('## Changes', '');
  lines.push(`| Issue | Summary | Assignee | Approver | ${CONTROL_IDS.join(' | ')} | Verdict |`);
  lines.push(`| ${Array.from({ length: CONTROL_IDS.length + 5 }, () => '---').join(' | ')} |`);
  for (const entry of snapshot.changes) {
    const statuses = entry.controls.map((c) => STATUS_LABEL[c.status]);
    const verdict = entry.verdict === 'AUDIT_READY' ? 'Audit-ready' : 'Not audit-ready';
    lines.push(
      `| ${issueLink(entry.key, siteUrl)} | ${md(entry.summary)} | ${md(nameOf(entry.assignee)) || '—'} | ` +
        `${md(nameOf(entry.approval?.by)) || '—'} | ${statuses.join(' | ')} | ${verdict} |`
    );
  }
  lines.push('');

  lines.push('## Gaps', '');
  const withGaps = snapshot.changes.filter((e) => gapsOf(e).length > 0);
  if (withGaps.length === 0) lines.push('No gaps: every applicable control passes.', '');
  for (const entry of withGaps) {
    lines.push(`### ${md(entry.key)}: ${md(entry.summary)}`, '');
    for (const control of gapsOf(entry)) {
      lines.push(`- **${control.id} ${CONTROL_TITLES[control.id]}: ${STATUS_LABEL[control.status]}.** ${md(control.evidence)}`);
      for (const finding of control.findings) lines.push(`  - ${md(finding)}`);
    }
    lines.push('');
  }

  lines.push('## Policy used', '');
  lines.push(`- Approval statuses: ${list(policy.approvalStatuses)}`);
  lines.push(`- Approval comment prefixes: ${list(policy.approvalCommentPrefixes)}; commands: ${list(policy.approvalCommentKeywords)}`);
  lines.push(`- Implementation statuses: ${list(policy.implementationStatuses)}; rework revokes approval: ${policy.reworkRevokesApproval ? 'yes' : 'no'}`);
  lines.push(`- Release day ends in time zone ${md(policy.releaseTimeZone)}`);
  lines.push(`- Fields frozen after approval: ${list(policy.frozenFields)}`);
  lines.push(
    `- Risk assessment: Confluence page of this site${policy.riskSpaceKey ? ` in space ${md(policy.riskSpaceKey)}` : ''} or linked issue type ` +
      `${list(policy.riskIssueTypes)}; standard-change label "${md(policy.standardChangeLabel)}"`
  );
  lines.push(`- Test evidence: keyword "${md(policy.testKeyword)}", label "${md(policy.testedLabel)}"`);
  lines.push(`- Emergency changes: label "${md(policy.emergencyLabel)}", approval within ${policy.emergencyFollowUpDays} days after Done`);
  lines.push('');
  return lines.join('\n');
}

const CSV_HEADER = [
  'Issue',
  'Summary',
  'Status',
  'Assignee',
  'Approver',
  'Approved at (UTC)',
  'Approval source',
  ...CONTROL_IDS,
  'Verdict',
  'Gaps',
  'Gap evidence',
  'Link'
];

function csvTable({ snapshot, siteUrl }: ExportInput): string {
  const rows = [CSV_HEADER];
  for (const entry of snapshot.changes) {
    const gaps = gapsOf(entry);
    rows.push([
      entry.key,
      entry.summary,
      entry.status,
      nameOf(entry.assignee),
      nameOf(entry.approval?.by),
      entry.approval ? formatUtc(entry.approval.at) : '',
      entry.approval?.source ?? '',
      ...entry.controls.map((c) => STATUS_LABEL[c.status]),
      entry.verdict,
      gaps.map((c) => c.id).join(' '),
      gaps.map((c) => `${c.id}: ${c.evidence}`).join(' | '),
      siteUrl ? `${siteUrl}/browse/${entry.key}` : ''
    ]);
  }
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function exportPack(input: ExportInput): ExportFiles {
  const json = input.sealedJson ?? canonicalJson(input.snapshot);
  const sha256 = input.sealedJson === undefined ? fingerprintPack(input.snapshot) : sha256Hex(input.sealedJson);
  const { projectKey, version } = input.snapshot;
  const suffix = input.seal ? `sealed-${input.seal.sealId}` : 'current';
  return {
    baseName: ['changeproof', fileSafe(projectKey), fileSafe(version.name), suffix].filter(Boolean).join('-'),
    sha256,
    hiddenCount: input.hiddenCount ?? 0,
    markdown: markdownReport(input, sha256),
    csv: csvTable(input),
    json
  };
}
