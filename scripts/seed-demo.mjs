#!/usr/bin/env node
/**
 * Seeds the ChangeProof demo project PAY "Payments Core" with real Jira history.
 *
 * Every step is a real REST call made as the token owner, so Jira stamps the
 * changelog and the comments with the real server time (nothing is backdated).
 * Segregation of duties: only the token owner acts, so independent changes are
 * assigned to OTHER users of the site and never moved to "In Progress" by us;
 * self-approval cases are assigned to us on purpose.
 *
 * Usage:
 *   node scripts/seed-demo.mjs [--site one-atlas-dnpu.atlassian.net] [--reset]
 *
 *   --reset  permanently deletes project PAY (no recycle bin) and the pages of the
 *            Confluence space PAYRISK, then seeds again. Without it, an already
 *            seeded site is left untouched.
 *
 * Credentials (never printed): env ATLASSIAN_EMAIL + ATLASSIAN_API_TOKEN, or the
 * JSON file ~/.config/codegeist-2026/atlassian-api-token.json ({"email","token"}).
 * Node 24+, no dependencies.
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// ---------------------------------------------------------------- arguments

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const SITE = option('--site', 'one-atlas-dnpu.atlassian.net').replace(/^https?:\/\//, '').replace(/\/+$/, '');
const RESET = flag('--reset');
const BASE = `https://${SITE}`;

const PROJECT_KEY = 'PAY';
const PROJECT_NAME = 'Payments Core';
const SPACE_KEY = 'PAYRISK';
const SPACE_NAME = 'PAY Risk';
const WORKFLOW_NAME = 'PAY change workflow';
const WORKFLOW_SCHEME_NAME = 'PAY change workflow scheme';
const ISSUE_TYPE_SCHEME_NAME = 'PAY change issue types';
const LINK_TYPE = { name: 'Tests', outward: 'tests', inward: 'is tested by' };
const SEED_PROPERTY = 'changeproof-seed';
const SEED_VERSION = 1;

const DAY_MS = 86_400_000;
const today = new Date();
const isoDay = (date) => date.toISOString().slice(0, 10);
const SEED_DAY = isoDay(today);
const HOTFIX_DAY = isoDay(new Date(today.getTime() - 7 * DAY_MS));
const VERSIONS = [
  { name: '2.2.1', released: true, releaseDate: HOTFIX_DAY, description: 'Hotfix release' },
  { name: '2.3', released: true, releaseDate: SEED_DAY, description: 'SEPA Instant and 3-D Secure 2.2' },
  { name: '2.4', released: false, releaseDate: '2026-12-10', description: 'Network tokens, payouts API, SCT Inst recalls' }
];

// ---------------------------------------------------------------- credentials and HTTP

function credentials() {
  if (process.env.ATLASSIAN_EMAIL && process.env.ATLASSIAN_API_TOKEN) {
    return { email: process.env.ATLASSIAN_EMAIL, token: process.env.ATLASSIAN_API_TOKEN };
  }
  const file = join(homedir(), '.config', 'codegeist-2026', 'atlassian-api-token.json');
  const { email, token } = JSON.parse(readFileSync(file, 'utf8'));
  if (!email || !token) throw new Error(`No email/token in ${file}`);
  return { email, token };
}

const { email, token } = credentials();
const AUTH = `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let requestCount = 0;

class HttpError extends Error {
  constructor(method, path, status, body) {
    super(`${method} ${path} -> HTTP ${status}: ${String(body).slice(0, 600)}`);
    this.status = status;
    this.body = body;
  }
}

/** One REST call with retries on 429/5xx. `form` sends multipart (attachments). */
async function call(method, path, { body, form, accept = [], headers = {} } = {}) {
  for (let attempt = 0; ; attempt++) {
    requestCount++;
    const init = { method, headers: { Authorization: AUTH, Accept: 'application/json', ...headers } };
    if (form) {
      init.body = form;
      init.headers['X-Atlassian-Token'] = 'no-check';
    } else if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers['Content-Type'] = 'application/json';
    }
    const response = await fetch(`${BASE}${path}`, init);
    const text = await response.text();
    if ((response.status === 429 || response.status >= 500) && attempt < 5) {
      const wait = Number(response.headers.get('retry-after')) * 1000 || 2000 * (attempt + 1);
      console.log(`  ... HTTP ${response.status} on ${method} ${path}, retrying in ${Math.round(wait / 1000)} s`);
      await sleep(wait);
      continue;
    }
    if (!response.ok && !accept.includes(response.status)) throw new HttpError(method, path, response.status, text);
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: response.status, json, text, headers: response.headers };
  }
}
const get = (path, opts) => call('GET', path, opts).then((r) => r.json);
const post = (path, body, opts = {}) => call('POST', path, { ...opts, body }).then((r) => r.json);
const put = (path, body, opts = {}) => call('PUT', path, { ...opts, body }).then((r) => r.json);
const q = encodeURIComponent;

// ---------------------------------------------------------------- ADF helpers

const textNode = (text, href) => (href ? { type: 'text', text, marks: [{ type: 'link', attrs: { href } }] } : { type: 'text', text });
const paragraph = (...nodes) => ({ type: 'paragraph', content: nodes.map((n) => (typeof n === 'string' ? textNode(n) : n)) });
const doc = (...paragraphs) => ({ type: 'doc', version: 1, content: paragraphs.map((p) => (typeof p === 'string' ? paragraph(p) : p)) });

// ---------------------------------------------------------------- demo content

/**
 * The change issues, in creation order (PAY-1..PAY-17 on a fresh project).
 * risk: 'remote' = remote link to its Confluence page, 'description' = page URL in
 * the description, 'issue:<helper>' = linked Risk issue, null = none.
 * Steps run in order; `to` moves the issue through a global transition.
 */
const CHANGES = [
  // ---------------- release 2.3 (released on the seed day)
  {
    n: 1, type: 'Story', versions: ['2.3'], assignee: 'Ryan Lee', labels: ['tested'], risk: 'remote',
    summary: 'Rotate HSM key for SEPA Instant signing',
    description: 'Rotate the HSM signing key used for SEPA Instant (SCT Inst) messages before the annual expiry. New key ceremony with dual control; old key kept for verification only for 30 days.',
    steps: [['to', 'In Review'], ['comment', 'Key ceremony log attached to the HSM change ticket; signatures verified in the EBA CLEARING test environment.'], ['to', 'Approved'], ['to', 'Done']],
    expect: { verdict: 'Audit-ready', gaps: '' }
  },
  {
    n: 2, type: 'Story', versions: ['2.3'], assignee: 'Alana Grant', labels: [], risk: 'description', test: 'T1',
    summary: 'Add 3-D Secure 2.2 fallback for card-not-present payments',
    description: 'When the issuer ACS does not support EMV 3-D Secure 2.2, fall back to a frictionless 2.1 flow with the SCA exemption logic of the PSD2 RTS.',
    steps: [['to', 'In Review'], ['comment', 'Approved for release 2.3 — fraud team reviewed the risk assessment.'], ['to', 'Done']],
    expect: { verdict: 'Audit-ready', gaps: '' }
  },
  {
    n: 3, type: 'Task', versions: ['2.3'], assignee: 'Mitch Davis', labels: ['standard-change'], risk: null,
    attachment: { name: 'pacs008-test-report.txt', text: 'pacs.008 mapping regression: 412 cases, 412 passed, 0 failed (SEPA Credit Transfer rulebook 2025 v1.0).\n' },
    summary: 'Update ISO 20022 pacs.008 mapping for SEPA Credit Transfer',
    description: 'Map the new structured remittance fields of the 2025 SEPA Credit Transfer rulebook in the pacs.008 builder. Pre-approved standard change (rulebook update).',
    steps: [['to', 'In Review'], ['to', 'Approved'], ['to', 'Done']],
    expect: { verdict: 'Audit-ready', gaps: 'C5 N/A (standard change)' }
  },
  {
    n: 4, type: 'Bug', versions: ['2.3'], assignee: 'Jennifer Evans', labels: ['emergency-change', 'tested'], risk: 'remote',
    summary: 'Hotfix: block duplicate refunds on partial captures',
    description: 'Production incident: a retried refund call on a partially captured payment could refund twice. Block a second refund while the first is pending.',
    steps: [['to', 'In Review'], ['to', 'Done'], ['comment', 'Approved retrospectively as emergency change: duplicate-refund block verified in production, incident closed.']],
    expect: { verdict: 'Audit-ready', gaps: 'C3 N/A (emergency), C7 PASS' }
  },
  {
    n: 5, type: 'Story', versions: ['2.3'], assignee: 'Kevin Campbell', labels: [], risk: 'remote',
    summary: 'Raise velocity-limit alerts for corporate cards',
    description: 'Alert the card-risk desk when a corporate card exceeds 25 authorisations per hour or EUR 20,000 per day.',
    steps: [['to', 'In Review'], ['to', 'Approved'], ['to', 'Done']],
    expect: { verdict: 'Not audit-ready', gaps: 'C6 FAIL (no test evidence)' }
  },
  // ---------------- release 2.4 (in flight, release date 2026-12-10)
  {
    n: 6, type: 'Story', versions: ['2.4'], assignee: 'Ada Isadora', labels: [], risk: 'remote', test: 'T2',
    summary: 'Support SCT Inst recall requests (camt.056)',
    description: 'Accept and answer camt.056 recall requests for SEPA Instant payments within the 10 business day window, with camt.029 resolution messages.',
    steps: [['to', 'In Review'], ['to', 'Approved']],
    expect: { verdict: 'Audit-ready', gaps: '' }
  },
  {
    n: 7, type: 'Story', versions: ['2.4'], assignee: 'me', labels: ['tested'], risk: 'remote',
    summary: 'Tokenize stored PANs with network tokens (VTS / MDES)',
    description: 'Replace stored card numbers with Visa Token Service and Mastercard MDES network tokens for card-on-file merchants; keep the PAN only in the vault.',
    steps: [['to', 'In Review'], ['to', 'Approved']],
    expect: { verdict: 'Not audit-ready', gaps: 'C2 FAIL (approved by the assignee)' }
  },
  {
    n: 8, type: 'Story', versions: ['2.4'], assignee: 'me', labels: ['tested'], risk: 'remote',
    summary: 'Add idempotency keys to the payouts API',
    description: 'Require an Idempotency-Key header on POST /payouts and return the stored response for a repeated key for 24 hours.',
    steps: [['to', 'In Progress'], ['assign', 'Emma Paris'], ['to', 'In Review'], ['comment', 'Approved. Idempotency-key design reviewed against the payouts API contract.']],
    expect: { verdict: 'Not audit-ready', gaps: 'C2 FAIL (approver moved it to In Progress)' }
  },
  {
    n: 9, type: 'Story', versions: ['2.4'], assignee: 'Max Taylor', labels: ['tested'], risk: 'issue:R1',
    summary: 'Move SEPA batch settlement cut-off to 16:00 CET',
    description: 'Move the daily SEPA Credit Transfer batch settlement cut-off from 15:00 to 16:00 CET to match the new CSM window.',
    steps: [
      ['to', 'In Review'], ['to', 'Approved'],
      ['edit', { summary: 'Move SEPA batch settlement cut-off to 17:00 CET' }],
      ['edit', { description: 'Move the daily SEPA Credit Transfer batch settlement cut-off from 15:00 to 17:00 CET; treasury asked for one more hour.' }]
    ],
    expect: { verdict: 'Not audit-ready', gaps: 'C4 FAIL (summary and description edited after approval)' }
  },
  {
    n: 10, type: 'Story', versions: ['2.4'], assignee: 'Cassi Owens', labels: ['tested'], risk: null,
    summary: 'Retry merchant webhooks with exponential backoff',
    description: 'Retry failed merchant webhook deliveries with exponential backoff (1 min to 12 h, 10 attempts) and a dead-letter queue.',
    steps: [['to', 'In Review'], ['to', 'Approved']],
    expect: { verdict: 'Not audit-ready', gaps: 'C5 FAIL (no risk assessment)' }
  },
  {
    n: 11, type: 'Story', versions: ['2.4'], assignee: 'Alana Grant', labels: [], risk: 'issue:R2', test: 'T3',
    summary: 'Migrate chargeback evidence upload to the new acquirer API',
    description: 'Move chargeback evidence uploads from SFTP to the acquirer disputes REST API before the SFTP endpoint is retired.',
    steps: [['to', 'In Review'], ['to', 'Approved']],
    expect: { verdict: 'Not audit-ready', gaps: 'C5 WARN (risk issue open), C6 WARN (test not done)' }
  },
  {
    n: 12, type: 'Story', versions: ['2.4'], assignee: 'Mitch Davis', labels: ['tested'], risk: 'remote',
    summary: 'Enable Apple Pay merchant tokens for recurring payments',
    description: 'Use Apple Pay merchant tokens (MPAN) for subscriptions so recurring charges survive a device change.',
    steps: [['to', 'In Review'], ['comment', 'Waiting for the payments architecture board before sign-off.']],
    expect: { verdict: 'Not audit-ready', gaps: 'C1 FAIL (no approval yet)' }
  },
  {
    n: 13, type: 'Story', versions: ['2.4'], assignee: 'Jennifer Evans', labels: ['tested'], risk: 'remote',
    summary: 'Raise AML monitoring threshold for instant payments',
    description: 'Raise the transaction monitoring alert threshold for SCT Inst from EUR 10,000 to EUR 15,000 after the Q3 alert tuning review.',
    steps: [['to', 'In Review'], ['to', 'Approved'], ['comment', 'Compliance asked for a second tuning run; back to development.'], ['to', 'In Progress']],
    expect: { verdict: 'Not audit-ready', gaps: 'C1 FAIL (approval revoked by rework)' }
  },
  {
    n: 14, type: 'Bug', versions: ['2.4'], assignee: 'Kevin Campbell', labels: ['emergency-change', 'tested'], risk: 'remote',
    summary: 'Emergency fix: reject malformed IBANs in bulk payment files',
    description: 'Production incident: bulk payment files with malformed IBANs stopped the whole batch. Reject the bad lines and process the rest.',
    steps: [['to', 'In Review'], ['to', 'Done']],
    expect: { verdict: 'Not audit-ready', gaps: 'C1 FAIL, C7 WARN (FAIL from seed day + 3)' }
  },
  {
    n: 15, type: 'Bug', versions: ['2.2.1', '2.4'], assignee: 'Ryan Lee', labels: ['tested'], risk: 'remote',
    summary: 'Hotfix: correct FX fee rounding in cross-border payouts',
    description: 'Round FX fees half-even to the minor unit of the payout currency. Shipped in hotfix 2.2.1 and carried into 2.4.',
    steps: [['to', 'In Review'], ['to', 'Done'], ['comment', 'Approved: FX fee rounding fix verified against the reconciliation report.']],
    expect: { verdict: 'Not audit-ready', gaps: 'C3 FAIL (approved after the 2.2.1 release)' }
  },
  {
    n: 16, type: 'Story', versions: ['2.4'], assignee: 'me', labels: ['tested'], risk: 'remote',
    summary: 'Apply PSD2 SCA exemption for low-value contactless',
    description: 'Apply the low-value contactless SCA exemption (EUR 50 per transaction, EUR 150 or 5 transactions cumulative) of PSD2 RTS Article 11.',
    steps: [['assign', 'Max Taylor'], ['to', 'In Review'], ['to', 'Approved']],
    expect: { verdict: 'Not audit-ready', gaps: 'C2 WARN (approver was an earlier assignee)' }
  },
  {
    n: 17, type: 'Task', versions: ['2.4'], assignee: 'Emma Paris', labels: ['standard-change'], risk: null,
    attachment: { name: 'tls-renewal-test-evidence.txt', text: 'TLS renewal checks: chain valid, OCSP stapling on, TLS 1.2+ only, acquirer handshake OK (3 of 3 endpoints).\n' },
    summary: 'Renew TLS certificates on the acquirer gateway',
    description: 'Renew the TLS server and client certificates of the acquirer gateway 30 days before expiry. Pre-approved standard change.',
    steps: [['to', 'In Review'], ['to', 'Approved']],
    expect: { verdict: 'Audit-ready', gaps: 'C5 N/A (standard change)' }
  }
];

/** Helper issues without a fixVersion: test executions and risk assessments. */
const HELPERS = [
  { id: 'T1', type: 'Task', status: 'Done', summary: 'Test: 3-D Secure 2.2 fallback regression suite', description: 'ACS simulator: 2.2 and 2.1 issuers, frictionless and challenge flows; 96 of 96 passed.' },
  { id: 'T2', type: 'Task', status: 'Done', summary: 'Test: camt.056 recall end-to-end on the SCT Inst sandbox', description: 'Recall accepted, rejected and timed-out paths; camt.029 answers validated.' },
  { id: 'T3', type: 'Task', status: 'In Progress', summary: 'Test: chargeback evidence upload against the acquirer sandbox', description: 'Upload, replace and size-limit cases; blocked on sandbox credentials.' },
  { id: 'R1', type: 'Risk', status: 'Done', summary: 'Risk: settlement cut-off change and merchant payout timing', description: 'Impact medium, likelihood low; treasury liquidity buffer covers one extra hour.' },
  { id: 'R2', type: 'Risk', status: 'To Do', summary: 'Risk: acquirer API migration for chargeback evidence', description: 'Assessment not started; owner to be named by the disputes team.' }
];

const RISK_PAGE = (change) => ({
  title: `Risk assessment: ${change.summary}`,
  body:
    `<h2>Change</h2><p>${escapeXml(change.summary)}. ${escapeXml(change.description)}</p>` +
    `<h2>Impact</h2><p>${change.n % 3 === 0 ? 'High' : 'Medium'}: payment processing for EU merchants.</p>` +
    `<h2>Likelihood</h2><p>${change.n % 2 === 0 ? 'Low' : 'Medium'}, given the test coverage and staged rollout.</p>` +
    '<h2>Controls</h2><ul><li>Four-eyes review of the change</li><li>Feature flag with instant rollback</li><li>Monitoring alert on error rate</li></ul>' +
    '<h2>Residual risk</h2><p>Low, accepted.</p>' +
    '<h2>Reviewer</h2><p>Payments risk office.</p>'
});

function escapeXml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ---------------------------------------------------------------- Jira configuration

async function ensureLinkType() {
  const { issueLinkTypes } = await get('/rest/api/3/issueLinkType');
  const existing = issueLinkTypes.find((t) => t.name.toLowerCase() === LINK_TYPE.name.toLowerCase());
  if (existing) return existing.name;
  await post('/rest/api/3/issueLinkType', LINK_TYPE);
  console.log(`  created link type "${LINK_TYPE.name}"`);
  return LINK_TYPE.name;
}

async function issueTypeIds() {
  const types = await get('/rest/api/3/issuetype');
  const pick = (name) => {
    const found = types.find((t) => !t.scope && t.name === name);
    if (!found) throw new Error(`Issue type "${name}" not found on the site`);
    return found.id;
  };
  return { Story: pick('Story'), Task: pick('Task'), Bug: pick('Bug'), Risk: pick('Risk') };
}

async function ensureIssueTypeScheme(ids) {
  const page = await get(`/rest/api/3/issuetypescheme?queryString=${q(ISSUE_TYPE_SCHEME_NAME)}&maxResults=50`);
  const existing = (page.values ?? []).find((s) => s.name === ISSUE_TYPE_SCHEME_NAME);
  if (existing) return Number(existing.id);
  const created = await post('/rest/api/3/issuetypescheme', {
    name: ISSUE_TYPE_SCHEME_NAME,
    description: 'ChangeProof demo: stories, tasks, bugs and risk assessments.',
    defaultIssueTypeId: ids.Story,
    issueTypeIds: [ids.Story, ids.Task, ids.Bug, ids.Risk]
  });
  console.log(`  created issue type scheme ${created.issueTypeSchemeId}`);
  return Number(created.issueTypeSchemeId);
}

async function statusIds() {
  const wanted = ['To Do', 'In Progress', 'In Review', 'Approved', 'Done'];
  const page = await get('/rest/api/3/statuses/search?maxResults=200');
  const out = {};
  for (const name of wanted) {
    const found = (page.values ?? []).find((s) => s.name === name && s.scope?.type === 'GLOBAL');
    if (found) out[name] = { id: found.id, category: found.statusCategory };
  }
  return out;
}

const STATUS_SPECS = [
  { name: 'To Do', category: 'TODO', ref: 's-todo', transition: 'Back to To Do', x: 0 },
  { name: 'In Progress', category: 'IN_PROGRESS', ref: 's-progress', transition: 'Start work', x: 220 },
  { name: 'In Review', category: 'IN_PROGRESS', ref: 's-review', transition: 'Request review', x: 440 },
  { name: 'Approved', category: 'IN_PROGRESS', ref: 's-approved', transition: 'Approve', x: 660 },
  { name: 'Done', category: 'DONE', ref: 's-done', transition: 'Done', x: 880 }
];

async function ensureWorkflow() {
  const found = await get(`/rest/api/3/workflows/search?queryString=${q(WORKFLOW_NAME)}&maxResults=50`);
  if ((found.values ?? []).some((w) => w.name === WORKFLOW_NAME)) return WORKFLOW_NAME;

  const existing = await statusIds();
  const statuses = STATUS_SPECS.map((s) => ({
    ...(existing[s.name] ? { id: existing[s.name].id } : {}),
    name: s.name,
    statusCategory: s.category,
    statusReference: s.ref,
    description: ''
  }));
  const transitions = [
    { id: '1', type: 'INITIAL', name: 'Create', toStatusReference: 's-todo', links: [], actions: [], validators: [], triggers: [], properties: {} },
    ...STATUS_SPECS.map((s, i) => ({
      id: String(11 + i * 10),
      type: 'GLOBAL',
      name: s.transition,
      description: `Any status to ${s.name}`,
      toStatusReference: s.ref,
      links: [],
      actions: [],
      validators: [],
      triggers: [],
      properties: {}
    }))
  ];
  await post('/rest/api/3/workflows/create', {
    scope: { type: 'GLOBAL' },
    statuses,
    workflows: [
      {
        name: WORKFLOW_NAME,
        description: 'ChangeProof demo: To Do, In Progress, In Review, Approved, Done; every status reachable from any status.',
        startPointLayout: { x: -120, y: 0 },
        statuses: STATUS_SPECS.map((s) => ({ statusReference: s.ref, properties: {}, layout: { x: s.x, y: 0 } })),
        transitions
      }
    ]
  });
  console.log(`  created workflow "${WORKFLOW_NAME}"`);
  return WORKFLOW_NAME;
}

async function ensureWorkflowScheme() {
  for (let startAt = 0; ; startAt += 50) {
    const page = await get(`/rest/api/3/workflowscheme?startAt=${startAt}&maxResults=50`);
    const existing = (page.values ?? []).find((s) => s.name === WORKFLOW_SCHEME_NAME);
    if (existing) return existing.id;
    if (page.isLast || (page.values ?? []).length === 0) break;
  }
  const created = await post('/rest/api/3/workflowscheme', {
    name: WORKFLOW_SCHEME_NAME,
    description: 'ChangeProof demo workflow scheme for PAY.',
    defaultWorkflow: WORKFLOW_NAME
  });
  console.log(`  created workflow scheme ${created.id}`);
  return created.id;
}

async function findProject() {
  const response = await call('GET', `/rest/api/3/project/${PROJECT_KEY}`, { accept: [404] });
  return response.status === 404 ? null : response.json;
}

async function seedMarker() {
  const response = await call('GET', `/rest/api/3/project/${PROJECT_KEY}/properties/${SEED_PROPERTY}`, { accept: [404] });
  return response.status === 404 ? null : response.json?.value ?? null;
}

async function deleteProject() {
  const response = await call('DELETE', `/rest/api/3/project/${PROJECT_KEY}?enableUndo=false`, { accept: [404] });
  if (response.status === 404) return;
  console.log(`  deleted project ${PROJECT_KEY} permanently (HTTP ${response.status})`);
  for (let i = 0; i < 30; i++) {
    if (!(await findProject())) return;
    await sleep(2000);
  }
  throw new Error(`Project ${PROJECT_KEY} still exists after deletion`);
}

async function createProject(me, workflowSchemeId, issueTypeSchemeId) {
  const body = {
    key: PROJECT_KEY,
    name: PROJECT_NAME,
    description: 'Payments Core: card, SEPA and payout services (ChangeProof demo data).',
    projectTypeKey: 'software',
    leadAccountId: me.accountId,
    assigneeType: 'UNASSIGNED',
    workflowScheme: Number(workflowSchemeId),
    issueTypeScheme: issueTypeSchemeId
  };
  for (let attempt = 0; ; attempt++) {
    try {
      const created = await post('/rest/api/3/project', body);
      console.log(`  created project ${created.key} (id ${created.id})`);
      return created;
    } catch (error) {
      // A key freed by a permanent delete can take a moment to become available.
      if (error instanceof HttpError && error.status === 400 && /key/i.test(error.body) && attempt < 10) {
        await sleep(5000);
        continue;
      }
      throw error;
    }
  }
}

async function createVersions(projectId) {
  const out = {};
  for (const v of VERSIONS) {
    const created = await post('/rest/api/3/version', { projectId: Number(projectId), archived: false, ...v });
    out[v.name] = created;
  }
  return out;
}

async function findUser(displayName) {
  const users = await get(`/rest/api/3/user/search?query=${q(displayName)}&maxResults=20`);
  const user = users.find((u) => u.displayName === displayName && u.accountType === 'atlassian' && u.active);
  if (!user) throw new Error(`User "${displayName}" not found or inactive on ${SITE}`);
  const assignable = await get(`/rest/api/3/user/assignable/search?project=${PROJECT_KEY}&query=${q(displayName)}&maxResults=20`);
  if (!assignable.some((u) => u.accountId === user.accountId)) throw new Error(`User "${displayName}" is not assignable in ${PROJECT_KEY}`);
  return user;
}

// ---------------------------------------------------------------- Confluence

async function ensureSpace() {
  const found = await get(`/wiki/api/v2/spaces?keys=${SPACE_KEY}`);
  if (found.results?.length) return found.results[0];
  const v2 = await call('POST', '/wiki/api/v2/spaces', {
    body: { key: SPACE_KEY, name: SPACE_NAME, description: { value: 'Risk assessments for Payments Core changes (ChangeProof demo).', representation: 'plain' } },
    accept: [400, 403, 404, 405, 501]
  });
  if (!v2.json?.id || v2.status >= 300) {
    await post('/wiki/rest/api/space', { key: SPACE_KEY, name: SPACE_NAME, description: { plain: { value: 'Risk assessments for Payments Core changes (ChangeProof demo).', representation: 'plain' } } });
    console.log(`  created Confluence space ${SPACE_KEY} (v1 API)`);
  } else {
    console.log(`  created Confluence space ${SPACE_KEY} (v2 API)`);
  }
  for (let i = 0; i < 10; i++) {
    const again = await get(`/wiki/api/v2/spaces?keys=${SPACE_KEY}`);
    if (again.results?.length) return again.results[0];
    await sleep(1500);
  }
  throw new Error(`Space ${SPACE_KEY} not visible after creation`);
}

async function listPages(spaceId) {
  const pages = [];
  let next = `/wiki/api/v2/spaces/${spaceId}/pages?limit=100&status=current`;
  while (next) {
    const page = await get(next);
    pages.push(...(page.results ?? []));
    const link = page._links?.next;
    next = link ? (link.startsWith('/wiki') ? link : `/wiki${link}`) : null;
  }
  return pages;
}

async function deleteRiskPages(space) {
  const pages = (await listPages(space.id)).filter((p) => p.id !== space.homepageId && p.title.startsWith('Risk assessment:'));
  for (const page of pages) {
    await call('DELETE', `/wiki/api/v2/pages/${page.id}`, { accept: [404] });
    await call('DELETE', `/wiki/api/v2/pages/${page.id}?purge=true`, { accept: [400, 404] });
  }
  if (pages.length) console.log(`  deleted ${pages.length} risk pages from ${SPACE_KEY}`);
}

async function ensureRiskPage(space, existing, change) {
  const { title, body } = RISK_PAGE(change);
  let page = existing.find((p) => p.title === title);
  if (!page) {
    page = await post('/wiki/api/v2/pages', {
      spaceId: space.id,
      status: 'current',
      title,
      ...(space.homepageId ? { parentId: space.homepageId } : {}),
      body: { representation: 'storage', value: body }
    });
  }
  return { title, url: `${BASE}/wiki${page._links.webui}` };
}

// ---------------------------------------------------------------- issues

const transitionCache = new Map();

async function moveTo(key, status) {
  const { transitions } = await get(`/rest/api/3/issue/${key}/transitions`);
  const target = transitions.find((t) => t.to?.name === status);
  if (!target) throw new Error(`${key}: no transition to "${status}" (have ${transitions.map((t) => t.to?.name).join(', ')})`);
  transitionCache.set(status, target.id);
  await post(`/rest/api/3/issue/${key}/transitions`, { transition: { id: target.id } });
}

async function createIssue(fields) {
  const created = await post('/rest/api/3/issue', { fields });
  return created.key;
}

async function comment(key, text) {
  await post(`/rest/api/3/issue/${key}/comment`, { body: doc(text) });
}

async function assign(key, accountId) {
  await put(`/rest/api/3/issue/${key}/assignee`, { accountId });
}

async function attach(key, { name, text }) {
  const form = new FormData();
  form.append('file', new Blob([text], { type: 'text/plain' }), name);
  await call('POST', `/rest/api/3/issue/${key}/attachments`, { form });
}

async function remoteLink(key, { url, title }) {
  await post(`/rest/api/3/issue/${key}/remotelink`, {
    globalId: `changeproof-demo:${key}:${url}`,
    object: { url, title, icon: { url16x16: `${BASE}/wiki/favicon.ico`, title: 'Confluence' } }
  });
}

async function linkIssues(type, fromKey, toKey) {
  // "fromKey <outward> toKey", e.g. "PAY-18 tests PAY-2" (PAY-2 then shows "is tested by PAY-18").
  // Jira's POST puts the issue that carries the outward wording in `inwardIssue` (verified on the demo site).
  await post('/rest/api/3/issueLink', { type: { name: type }, inwardIssue: { key: fromKey }, outwardIssue: { key: toKey } });
}

// ---------------------------------------------------------------- main

async function main() {
  const started = Date.now();
  console.log(`ChangeProof demo seed for ${BASE} (seed day ${SEED_DAY} UTC)${RESET ? ' with --reset' : ''}`);
  const me = await get('/rest/api/3/myself');
  console.log(`  acting as ${me.displayName}`);

  const project = await findProject();
  if (project && !RESET) {
    const marker = await seedMarker();
    if (marker) {
      console.log(`Project ${PROJECT_KEY} is already seeded (seeded ${marker.seededAt}, ${marker.issues?.length ?? '?'} change issues). Nothing to do; use --reset to seed again.`);
      printTable(marker.issues ?? []);
      return;
    }
    throw new Error(`Project ${PROJECT_KEY} exists but has no seed marker (partial or foreign data). Re-run with --reset to replace it.`);
  }

  console.log('Step 1: Confluence space and Jira configuration');
  const space = await ensureSpace();
  if (RESET) {
    await deleteProject();
    await deleteRiskPages(space);
  }
  const linkType = await ensureLinkType();
  const typeIds = await issueTypeIds();
  const issueTypeSchemeId = await ensureIssueTypeScheme(typeIds);
  await ensureWorkflow();
  const workflowSchemeId = await ensureWorkflowScheme();

  console.log('Step 2: project, versions, people');
  const created = await createProject(me, workflowSchemeId, issueTypeSchemeId);
  const versions = await createVersions(created.id);
  const names = [...new Set(CHANGES.flatMap((c) => [c.assignee, ...c.steps.filter((s) => s[0] === 'assign').map((s) => s[1])]))].filter((n) => n !== 'me');
  const people = { me };
  for (const name of names) people[name] = await findUser(name);
  const person = (name) => (name === 'me' ? me : people[name]);

  console.log('Step 3: risk assessment pages');
  const existingPages = await listPages(space.id);
  const pages = {};
  for (const change of CHANGES.filter((c) => c.risk === 'remote' || c.risk === 'description')) {
    pages[change.n] = await ensureRiskPage(space, existingPages, change);
  }

  console.log('Step 4: change issues');
  const keys = {};
  for (const change of CHANGES) {
    const description =
      change.risk === 'description'
        ? doc(change.description, paragraph('Risk assessment: ', textNode(pages[change.n].title, pages[change.n].url)))
        : doc(change.description);
    keys[change.n] = await createIssue({
      project: { key: PROJECT_KEY },
      issuetype: { id: typeIds[change.type] },
      summary: change.summary,
      description,
      labels: change.labels,
      fixVersions: change.versions.map((name) => ({ id: versions[name].id })),
      assignee: { accountId: person(change.assignee).accountId }
    });
  }

  console.log('Step 5: helper test and risk issues');
  const helperKeys = {};
  for (const helper of HELPERS) {
    helperKeys[helper.id] = await createIssue({
      project: { key: PROJECT_KEY },
      issuetype: { id: typeIds[helper.type] },
      summary: helper.summary,
      description: doc(helper.description)
    });
    if (helper.status !== 'To Do') await moveTo(helperKeys[helper.id], helper.status);
  }

  console.log('Step 6: history (links, evidence, transitions, approvals, edits)');
  for (const change of CHANGES) {
    const key = keys[change.n];
    if (change.risk === 'remote') await remoteLink(key, pages[change.n]);
    if (change.risk?.startsWith('issue:')) await linkIssues('Relates', key, helperKeys[change.risk.slice(6)]);
    if (change.test) await linkIssues(linkType, helperKeys[change.test], key);
    if (change.attachment) await attach(key, change.attachment);
    for (const [kind, value] of change.steps) {
      // One second between history steps keeps every event on its own timestamp.
      await sleep(1000);
      if (kind === 'to') await moveTo(key, value);
      else if (kind === 'comment') await comment(key, value);
      else if (kind === 'assign') await assign(key, person(value).accountId);
      else if (kind === 'edit') {
        const fields = {};
        if (value.summary) fields.summary = value.summary;
        if (value.description) fields.description = doc(value.description);
        await put(`/rest/api/3/issue/${key}`, { fields });
      } else throw new Error(`Unknown step ${kind}`);
    }
    process.stdout.write(`  ${key} `);
  }
  process.stdout.write('\n');

  const label = (name) => (name === 'me' ? `${me.displayName} (us)` : name);
  const rows = CHANGES.map((c) => {
    const reassigned = c.steps.filter((s) => s[0] === 'assign').map((s) => s[1]);
    const final = reassigned.at(-1) ?? c.assignee;
    return {
    key: keys[c.n],
    summary: c.steps.find((s) => s[0] === 'edit' && s[1].summary)?.[1].summary ?? c.summary,
    versions: c.versions.join(' + '),
    assignee: final === c.assignee ? label(final) : `${label(final)}, was ${label(c.assignee)}`,
    verdict: c.expect.verdict,
    gaps: c.expect.gaps
    };
  });
  await put(`/rest/api/3/project/${PROJECT_KEY}/properties/${SEED_PROPERTY}`, {
    version: SEED_VERSION,
    seededAt: new Date().toISOString(),
    seedDay: SEED_DAY,
    issues: rows,
    helpers: helperKeys,
    space: SPACE_KEY
  });

  console.log(`Done in ${Math.round((Date.now() - started) / 1000)} s with ${requestCount} REST calls.`);
  console.log(`Helpers: ${Object.entries(helperKeys).map(([id, key]) => `${id}=${key}`).join(', ')}; risk pages in space ${SPACE_KEY}: ${Object.keys(pages).length}.`);
  printTable(rows);
}

function printTable(rows) {
  if (!rows.length) return;
  const cols = ['key', 'versions', 'assignee', 'verdict', 'gaps', 'summary'];
  const width = Object.fromEntries(cols.map((c) => [c, Math.max(c.length, ...rows.map((r) => String(r[c]).length))]));
  const line = (r) => cols.map((c) => String(r[c]).padEnd(width[c])).join(' | ');
  console.log(line(Object.fromEntries(cols.map((c) => [c, c]))));
  console.log(cols.map((c) => '-'.repeat(width[c])).join('-|-'));
  for (const r of rows) console.log(line(r));
}

main().catch((error) => {
  console.error(`Seed failed: ${error.message}`);
  process.exit(1);
});
