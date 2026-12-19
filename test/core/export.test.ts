import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { canonicalJson } from '../../src/core/canonical-json';
import { evaluateRelease } from '../../src/core/evaluate';
import { csvCell, exportPack, markdownCell } from '../../src/core/export';
import { buildPackSnapshot, fingerprintPack, type PackSnapshot } from '../../src/core/pack';
import { DEFAULT_POLICY } from '../../src/core/policy';
import { alice, AS_OF, auditReadyRecord, bob, comment, record } from '../helpers/records';

const SITE = 'https://acme.atlassian.net';

function snapshot(): PackSnapshot {
  const ready = auditReadyRecord({ key: 'PAY-1', summary: 'Rotate HSM key | SEPA' });
  const missing = record({ key: 'PAY-2', summary: '=HYPERLINK("http://evil")', assignee: bob });
  return buildPackSnapshot({
    projectKey: 'PAY',
    version: { id: '10020', name: '2.4 / RC', releaseDate: '2026-12-10' },
    policy: DEFAULT_POLICY,
    release: evaluateRelease([missing, ready], DEFAULT_POLICY, { asOf: AS_OF })
  });
}

const seal = {
  sealId: '1795867200000-abcdef01',
  sha256: 'will-be-replaced',
  sealedAt: '2026-11-28T12:00:00.000Z',
  sealedBy: { accountId: 'acc-ivy', displayName: 'Ivy Auditor' }
};

describe('csvCell and markdownCell', () => {
  it('quotes CSV cells with separators, quotes or line breaks', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
  });

  it('neutralises cells that a spreadsheet would run as a formula', () => {
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('+SUM(A1)')).toBe("'+SUM(A1)");
    expect(csvCell('-2')).toBe("'-2");
    expect(csvCell('@cmd')).toBe("'@cmd");
  });

  it('escapes pipes and flattens line breaks in Markdown table cells', () => {
    expect(markdownCell('a | b\nc')).toBe('a \\| b c');
  });
});

describe('exportPack', () => {
  it('writes the canonical JSON, whose SHA-256 is the pack fingerprint', () => {
    const pack = snapshot();
    const files = exportPack({ snapshot: pack, seal: null, generatedAt: AS_OF, siteUrl: SITE });
    expect(files.json).toBe(canonicalJson(pack));
    expect(createHash('sha256').update(files.json, 'utf8').digest('hex')).toBe(fingerprintPack(pack));
    expect(files.sha256).toBe(fingerprintPack(pack));
  });

  it('exports a sealed pack as the exact fingerprinted text, so sha256sum reproduces the seal (finding 18)', () => {
    const pack = snapshot();
    const sealedJson = '{"pack":{},"sealedAt":"2026-11-28T12:00:00.000Z"}';
    const files = exportPack({ snapshot: pack, seal: { ...seal, sha256: 'x' }, generatedAt: AS_OF, siteUrl: SITE, sealedJson });
    expect(files.json).toBe(sealedJson);
    expect(files.sha256).toBe(createHash('sha256').update(sealedJson, 'utf8').digest('hex'));
    expect(files.markdown).toContain(`SHA-256 of the sealed JSON: \`${files.sha256}\` (covers the evidence, who sealed it and when;`);
  });

  it('names files after project, version and seal with characters safe for file systems', () => {
    const pack = snapshot();
    expect(exportPack({ snapshot: pack, seal: null, generatedAt: AS_OF, siteUrl: SITE }).baseName).toBe('changeproof-PAY-2.4-RC-current');
    expect(exportPack({ snapshot: pack, seal, generatedAt: AS_OF, siteUrl: SITE }).baseName).toBe(
      'changeproof-PAY-2.4-RC-sealed-1795867200000-abcdef01'
    );
  });

  it('writes a Markdown report with the seal, the summary, one row per change and every gap', () => {
    const pack = snapshot();
    const { markdown, sha256 } = exportPack({ snapshot: pack, seal: { ...seal, sha256: fingerprintPack(pack) }, generatedAt: AS_OF, siteUrl: SITE });
    expect(markdown).toContain('# ChangeProof evidence pack: PAY 2.4 / RC');
    expect(markdown).toContain('Sealed 2026-11-28 12:00 UTC by Ivy Auditor (account acc-ivy)');
    expect(markdown).toContain(`SHA-256 of the sealed JSON: \`${sha256}\``);
    expect(markdown).toContain('| Audit-ready | 1 of 2 (50 %) |');
    expect(markdown).toContain(`| [PAY-1](${SITE}/browse/PAY-1) | Rotate HSM key \\| SEPA | Alice Author | Bob Approver |`);
    expect(markdown).toMatch(/\| \[PAY-2\]\(.*\) \| =HYPERLINK\\\("http:\/\/evil"\\\) \| Bob Approver \| — \| FAIL \| N\/A /);
    expect(markdown).toContain('### PAY-2: =HYPERLINK\\("http://evil"\\)');
    expect(markdown).toContain('- **C1 Approval recorded: FAIL.** No approval found');
    expect(markdown).toContain('- Approval statuses: Approved, Ready for release, Ready to deploy');
    expect(markdown.indexOf('### PAY-1')).toBe(-1);
  });

  it('escapes Markdown in text from Jira, so no image, link or HTML renders from it (finding 20)', () => {
    const hostile = record({
      key: 'PAY-3',
      summary: '![pixel](https://evil.example/t.png) [click](https://evil.example) <img src=x> **bold** `code`',
      assignee: { ...bob, displayName: '[Bob](https://evil.example)' },
      comments: [comment('2026-11-05T10:00:00.000Z', alice, 'Approved ![x](https://evil.example/y.png)')]
    });
    const pack = buildPackSnapshot({
      projectKey: 'PAY',
      version: { id: '1', name: '2.5 <b>', releaseDate: null },
      policy: DEFAULT_POLICY,
      release: evaluateRelease([hostile], DEFAULT_POLICY, { asOf: AS_OF })
    });
    const { markdown } = exportPack({ snapshot: pack, seal: null, generatedAt: AS_OF, siteUrl: SITE });
    expect(markdown).not.toMatch(/!\[(pixel|x)\]\(/);
    expect(markdown).not.toMatch(/(^|[^\\])\[(click|Bob)\]\(/m);
    expect(markdown).not.toMatch(/(^|[^\\])<(img|b)\b/m);
    expect(markdown).toContain('\\!\\[pixel\\]\\(https://evil.example/t.png\\) \\[click\\]\\(https://evil.example\\) \\<img src=x\\>');
    expect(markdown).toContain('\\*\\*bold\\*\\* \\`code\\`');
    expect(markdown).toContain('# ChangeProof evidence pack: PAY 2.5 \\<b\\>');
  });

  it('marks an unsealed export as the current evidence', () => {
    const { markdown } = exportPack({ snapshot: snapshot(), seal: null, generatedAt: AS_OF, siteUrl: '' });
    expect(markdown).toContain('Not sealed: current evidence generated 2026-11-28 12:00 UTC.');
    expect(markdown).toContain('| PAY-1 | Rotate HSM key');
  });

  it('says so when a release has no gaps or no changes', () => {
    const empty = buildPackSnapshot({
      projectKey: 'PAY',
      version: { id: '1', name: '2.5', releaseDate: null },
      policy: DEFAULT_POLICY,
      release: evaluateRelease([], DEFAULT_POLICY, { asOf: AS_OF })
    });
    const { markdown, csv } = exportPack({ snapshot: empty, seal: null, generatedAt: AS_OF, siteUrl: SITE });
    expect(markdown).toContain('| Audit-ready | 0 of 0 (n/a) |');
    expect(markdown).toContain('No gaps: every applicable control passes.');
    expect(markdown).toContain('(no release date)');
    expect(csv.split('\r\n')).toHaveLength(2);
  });

  it('writes one CSV row per change with every control status and the gaps', () => {
    const { csv } = exportPack({ snapshot: snapshot(), seal: null, generatedAt: AS_OF, siteUrl: SITE });
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe(
      'Issue,Summary,Status,Assignee,Approver,Approved at (UTC),Approval source,C1,C2,C3,C4,C5,C6,C7,C8,Verdict,Gaps,Gap evidence,Link'
    );
    expect(lines[1]).toMatch(/^PAY-1,Rotate HSM key \| SEPA,Done,Alice Author,Bob Approver,2026-11-05 10:00 UTC,transition,PASS,PASS,/);
    expect(lines[1]).toContain(`,AUDIT_READY,,,${SITE}/browse/PAY-1`);
    expect(lines[2]).toMatch(/^PAY-2,"'=HYPERLINK\(""http:\/\/evil""\)",To Do,Bob Approver,,,,FAIL,N\/A,/);
    expect(lines[2]).toContain('NOT_READY,C1 C5 C6,');
    expect(lines).toHaveLength(4);
    expect(lines[3]).toBe('');
    expect(alice.displayName).toBe('Alice Author');
  });
});
