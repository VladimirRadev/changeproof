# ChangeProof

**Audit-ready change evidence for regulated software teams, rebuilt from the Jira history you already have.**

[![Tests](https://github.com/VladimirRadev/changeproof/actions/workflows/test.yml/badge.svg)](https://github.com/VladimirRadev/changeproof/actions/workflows/test.yml)
![Runs on Atlassian](https://img.shields.io/badge/Runs%20on%20Atlassian-Forge-0052CC)
![License: MIT](https://img.shields.io/badge/license-MIT-green)

[Demo video](https://youtu.be/BwJS5zGt92Q) · [Devpost](https://devpost.com/software/changeproof-dnlfya) · Codegeist 2026

![The Release evidence page: audit-ready share, segregation-of-duties violations and one verdict per change](docs/images/release-page.png)

ChangeProof is an Atlassian Forge app for Jira. Banks, payment companies, insurers and other regulated teams must
show auditors that every production change was approved by someone other than its author, approved before it
shipped, tested, risk-assessed and not edited after sign-off. Today that proof is collected by hand from Jira
screenshots in the weeks before an audit.

ChangeProof reads each work item's own history (status changes, comments, field edits, issue links, web links,
attachments and fix versions) and answers, per change and per release: is it audit-ready, and if not, which control
fails and why, with the person, the time and a link. It seals a release's evidence into a SHA-256 fingerprinted pack
and later shows any drift since sealing. A Rovo agent answers the same questions in plain language.

No process change: no new workflow, no new fields. Everything runs on Atlassian.

| | |
|---|---|
| ![Work item verdict with the next step](docs/images/work-item.png) | ![Gaps to close, each with its next step](docs/images/gaps.png) |
| Every work item shows its verdict, and each failing control says what to do next. | The release page lists the gaps to close before the audit. |
| ![Seal and drift](docs/images/seal-drift.png) | ![Rovo agent answer](docs/images/rovo.png) |
| Seal a release with a SHA-256 fingerprint; later see exactly what changed. | Ask the Rovo agent in plain language; the same evidence answers. |

### How it differs

- **Audit-log apps** (for example Immutable Ledger, a Codegeist 2025 winner) record events from the day they are
  installed. ChangeProof reads the history Jira already has, so it judges changes made before it was installed.
- **Workflow checkers** (for example Compliant Workflows) check how the workflow is configured. ChangeProof checks
  whether each change was actually approved by someone else, before release, tested, risk-assessed and left unchanged.
- The result is a verdict per change and per release, with the evidence, a next step for every gap, a sealed pack for
  the auditor, and the same answers in Rovo and any MCP client.

## Try it in 3 minutes

**Judges: start with the sample release.** It needs no second person and no setup. Verified on 17 Dec 2026 on a
company-managed and a team-managed Scrum project with Jira's default workflow.

1. Install ChangeProof on your site (link in the Devpost submission).
2. Open a project (space) you administer, or create one: **Spaces → Create space → Scrum**, key `TRY`. Go to
   **Space settings → Apps → ChangeProof** and press **Create sample release**. In about half a minute it adds the
   version **Sample 2.4** and 12 payments work items, and gives them real Jira history through the Jira REST API:
   assignments, moves through the workflow, approval comments and an edit after approval. In the sample, the
   ChangeProof app account plays the engineer and you play the approver; in the self-approval cases you also do the
   engineer's part. It also enables ChangeProof for the project. Nothing in the engine knows these work items: they
   are judged like any others.
3. Open the space tab **Release evidence** and pick **Sample 2.4**. A space made with the **Create space** wizard does
   not show app tabs until they are added once: click **+** at the right end of the space's tab row, open **Apps**, pick
   **Release evidence** and click **Add to navigation** (the tab may then sit under "N more tabs"). Until then the
   page's address redirects to a "not found" board page. Sample 2.4 shows 3 of 12 audit-ready (25 %), 2 segregation-of-duties
   violations (you approved work you were assigned or started), 1 approver who was an earlier assignee (C2 warns), 1
   edit after approval, 1 change without test evidence, 2 changes without an approval, 5 changes without a risk
   assessment (only standard changes are exempt, and the sample creates no Confluence pages), and two emergency
   changes: one approved after the fix (C7 passes), one still waiting for its follow-up approval (C7 warns).
4. Open a failing work item, for example "Raise velocity-limit alerts for corporate cards": the **Audit evidence**
   panel says **Not audit-ready**, C2 fails, "Self-approval: <you> approved ... while being the assignee", with the
   next step.
5. Back on **Release evidence**, press **Seal evidence pack**. Change the summary of "Rotate HSM key for SEPA Instant
   signing" and press **Check drift**: C4 No change after approval goes from Pass to Fail against the seal.
6. In Rovo chat, pick the agent **ChangeProof Auditor** and ask "Which changes in TRY Sample 2.4 were approved by their
   own author?" (use your project key).

### Or by hand, with your own work items

Verified on 28 Nov 2026 on a Rovo demo site with a new project and Jira's default workflow (To Do, In Progress,
Done), approving by comment. You need one other person on the site to assign work to; demo sites have several.

1. Install ChangeProof on your site (link in the Devpost submission).
2. Create a space (project): **Spaces → Create space → Scrum**, company-managed, name "Try ChangeProof", key `TRY`.
3. Enable ChangeProof for the project (it is off by default): open any work item of `TRY` and press **Enable ChangeProof
   for this project** in the **Audit evidence** section, or switch it on in **Space settings → Apps → ChangeProof**.
4. **Space settings → Versions** (or Releases): create version `1.0` with a release date in the future.
5. Create work item **TRY-1**: assign it to **another person**, Fix versions `1.0`, label `tested`, and put a link to
   any Confluence page of your site in the description (the risk assessment). Do not move it to In Progress yourself.
6. Create work item **TRY-2** the same way, but assign it to **yourself**.
7. On both, add the comment `Approved`.
8. Open TRY-1: the **Audit evidence** panel in the right column says **Audit-ready, 6 of 6 applicable controls pass**.
   TRY-2 says **Not audit-ready**: C2 fails, "Self-approval: <you> approved ... while being the assignee".
9. Open the space tab **Release evidence** (add it as in step 3 if it is missing), pick `1.0`: 50 % audit-ready, 1 segregation-of-duties violation.
   Press **Seal evidence pack**.
10. Change the summary of TRY-1, go back to **Release evidence** and press **Check drift**: "TRY-1 C4 No change after
    approval: Pass → Fail" against the named baseline seal.
11. In Rovo chat, pick the agent **ChangeProof Auditor** and ask "Which changes in TRY 1.0 were approved by their own
    author?".

## Who it is for

- **IT auditors and compliance officers** who need per-change evidence for ICT change management.
- **Engineering managers and release managers** who want to know before a release ships whether it will pass an audit.

## The seven controls, plus the supplementary C8

Each control returns **Pass**, **Fail**, **Warn** (a person should look) or **N/A** with an evidence sentence. A change
is audit-ready only when every applicable control of C1 to C7 passes. C8 is **supplementary (not in the audit-ready
verdict)**: it is shown in the work item views and on the release page, but it never changes the verdict and is not
part of the sealed pack, its fingerprint, drift or the export. All names, statuses, labels and limits are configurable
per project.

| Id | Control | Default rule |
|---|---|---|
| C1 | Approval recorded | A person moved the item into an approval status (Approved, Ready for release, Ready to deploy) or wrote a comment whose first line starts with "Approved" or "LGTM" as a statement (not a question, not quoted text, not "not approved"), or that has the command "/approve" alone on a line. Approvals by apps are ignored; a comment edited by someone other than its author does not count and gives a warning; moving the item back to In Progress revokes an earlier approval. |
| C2 | Independent approver (segregation of duties) | The approver was neither the assignee at approval time nor the person who moved the item to In Progress. The assignee is rebuilt from the history, so a later reassignment cannot hide a self-approval. An approver who was an earlier assignee gives a warning. A move to In Progress made by an app (for example Automation for Jira) is no evidence of who implemented the change; with no assignee it gives a warning. |

**Approval of record.** C2, C3, C4 and C7 all judge one approval: the earliest valid approval whose approver is
independent, or, when no approval is independent, the earliest valid one (C2 then fails). Later extra approvals never
change the verdict.

**Labels.** ChangeProof reads from the history when a label was added. `standard-change` and `tested` count only when
set at creation or added no later than the approval of record; a later one never makes a control pass, and the control
warns with "label added after approval on <date> by <person>". `emergency-change` counts only when it was on the work
item before its first move to Done; added later, C3 judges the change normally and C7 warns "label added after Done".
| C3 | Approved before release | The approval is no later than the end of the earliest fix version's release date (policy time zone, default UTC), or no later than the first move to Done when no release date is set. An approval before the release date but after the first move to Done gives a warning. |
| C4 | No change after approval | No edit to summary, description or fix version after the approval; each later edit is listed with field, person and time. |
| C5 | Risk assessment linked | A web link or description link to a Confluence page of the same site (`https://<your-site>.atlassian.net/wiki/...`, optionally only in one risk space), or a linked work item of type Risk. Links to any other host, and Confluence pages that only mention the work item, do not count. Items labelled `standard-change` are pre-assessed (N/A). |
| C6 | Test evidence | A Done linked work item whose link type, relation or type starts with "test", the label `tested`, or an attachment named like a test report. |
| C7 | Emergency change follow-up | Items labelled `emergency-change` may ship first, but a person must approve them within 3 days after the first move to Done. |
| C8 | Code reviewed by someone else (supplementary, not in the audit-ready verdict) | Read from Atlassian Teamwork Graph (Preview API), as the viewing user. Pass: every pull request linked to the work item (for example through GitHub for Atlassian) that is not declined has a reviewer with approval status APPROVED whose identity differs from the pull request author's. Fail: any such pull request lacks that approval, or its author is unknown. N/A: no linked pull request that is not declined, or no graph data (an API error, or an empty answer, which is also what a scope that is not granted gives), or an incomplete pull request list (an error on a pull request, or more than 25 linked), with the reason. The Rovo and MCP tools receive C8 as counts and fixed sentences only, never names, pull request ids or titles typed on the code host. |

### Which requirements these controls support

ChangeProof collects evidence; it does not certify compliance. The auditor decides whether a gap is acceptable.

| Requirement | What it asks for | Controls that produce evidence |
|---|---|---|
| **DORA**, Regulation (EU) 2022/2554, Article 9(4)(e) | "documented policies, procedures and controls for ICT change management ... to ensure that all changes to ICT systems are recorded, tested, assessed, approved, implemented and verified in a controlled manner" | C1 approved, C5 assessed, C6 tested, C4 and C3 controlled implementation, C7 emergency changes |
| **ISO/IEC 27001:2022**, Annex A control 8.32 "Change management" | Changes to information processing facilities and information systems follow change management procedures | C1 to C7 as the per-change record of that procedure; the supplementary C8 adds the code review |
| **PCI DSS v4.0.1**, requirement 6.5.1 (unchanged from v4.0) | Changes to system components in production follow procedures that include the reason and description, documentation of security impact, documented change approval by authorized parties, and testing | C1 and C2 approval by an authorized, independent party; C5 security and risk impact; C6 testing |
| **SOX** Section 404 (15 U.S.C. 7262), internal control over financial reporting | IT general controls over program changes, as referenced in PCAOB AS 2201 (paragraphs .47 and .B29) | C1, C2 and C6 for program changes to in-scope systems; sealed packs as retained evidence |

Sources checked on 28 Nov 2026: EUR-Lex text of Regulation (EU) 2022/2554 (Article 9(4)(e) quoted verbatim above); the
PCI DSS v4.0.1 standard published by the PCI Security Standards Council (requirement 6.5.1, page 155) and its summary
of changes from v4.0; 15 U.S.C. 7262 (govinfo.gov) and PCAOB AS 2201. For ISO/IEC 27001:2022 the control number 8.32 is
confirmed by NIST's official SP 800-53 to ISO/IEC 27001:2022 crosswalk; the ISO text itself is not public, so it is
paraphrased above, not quoted.

## What you see in Jira

| Where | What |
|---|---|
| **Work item, right column: "Audit evidence"** (`jira:issueContext`) | Shown on every work item of a project where ChangeProof is enabled. A compact verdict, e.g. "Not audit-ready · 1 control fails · Fail C2 Independent approver", with a **next step** under each failing control (built from the project's own status names and approval phrases), that expands to all seven controls and a **Code and deployments (Teamwork Graph)** section: the supplementary C8 row, labelled "Supplementary (not in the audit-ready verdict)", then the linked pull requests (number, title, status, author, reviewers with approval status) and deployments. In a project where it is not enabled, nothing is evaluated: project administrators get an **Enable ChangeProof for this project** button, everyone else a note on who can enable it. |
| **Work item panel "ChangeProof"** (`jira:issuePanel`) | The full control list with evidence, findings and links, and the same Code and deployments section. Add it to a work item from the app actions button under the work item title. |
| **Project tab "Release evidence"** (`jira:projectPage`) | Pick a version (released and unreleased). Tiles: audit-ready %, segregation-of-duties violations, edits after approval, missing tests or risk, and code not reviewed by someone else (C8, labelled supplementary). A table with one lozenge per control, a filter by failing control, and the list of gaps to close, each with its next step. **Seal evidence pack** (project and Jira administrators only), **Check drift**, **Export** (Markdown, CSV, JSON as copyable text) and the history of seals; everyone who can browse the project can view, check drift and export. |
| **Space settings (project settings) → Apps → ChangeProof** (`jira:projectSettingsPage`) | The switch **Enable ChangeProof for this project** (off by default), the button **Create sample release** (see Try it), and every policy rule with help text and validation. Project administrators and Jira administrators can change them and create the sample; everyone else sees the rules read-only. The release page shows a banner with an **Enable ChangeProof** button for administrators while the switch is off. |
| **Rovo chat → agent "ChangeProof Auditor"** (`rovo:agent`) | Questions in plain language, answered from the same evidence. |

### Sealed evidence packs

Sealing stores a canonical JSON document of the release evaluation (verdicts, evidence sentences, approvers, the policy
used) together with who sealed it (account id and name) and when, and the SHA-256 of that whole document, so a later
change to the evidence, the policy, the sealer or the time is detected. The pack is stored in Forge storage, split
into parts below the 240 KiB value limit; reading a seal recomputes the SHA-256 and reports any mismatch. **Check drift**
rebuilds the evidence now and lists work items added or removed since sealing, changed verdicts and changed control
statuses; a change whose only difference is that the emergency follow-up window (C7) closed after sealing is labelled
**time-based**, because nobody changed the work item. **Export** shows the pack as Markdown (a report for working papers), CSV (one row per work item) and JSON,
each in a read-only text box to copy. The JSON is byte-for-byte the fingerprinted text: saved as a file without a
trailing newline, `sha256sum <file>.json` prints the seal's SHA-256.

## Rovo agent "ChangeProof Auditor"

Open Rovo chat on a site where the app is installed, choose **Agents → ChangeProof Auditor**, and try a starter, or
ask with your own project key and version:

- "Is my next release audit-ready? Summarize the gaps by control." (the agent asks for the project and version)
- "Which changes in TRY 1.0 were approved by their own author?"
- "Show the audit evidence for the work item I am viewing."
- "Seal the evidence pack for TRY 1.0." (project and Jira administrators only)

Actions: `get-change-evidence` (one work item), `get-release-evidence` (one version), `list-control-gaps` (one version,
optionally one control) and `seal-evidence-pack` (a CREATE action, so Rovo asks the user to confirm before sealing).
The actions read Jira as the person chatting and return compact JSON with verdicts, evidence sentences, links and a next step for each gap,
which the agent quotes. The seal is recorded under the account from the Forge context, never from chat input, and only a project administrator
or Jira administrator (checked with Jira as that user) can seal.

## Atlassian MCP server: ChangeProof tools for any AI agent

ChangeProof declares a `rovo:mcp` module, so the Atlassian MCP server serves its read-only tools at

```
https://mcp.atlassian.com/forge/0129547d-7acb-4db5-8631-c1e5bd5b794d
```

Custom agents in Rovo Studio and third-party MCP clients (Claude Code, VS Code, Cursor and others) can call them.

| Tool | Inputs | What it answers |
|---|---|---|
| `get-change-evidence` | `issueKey` | Is this work item audit-ready? Who approved it, when, and which controls fail or warn. |
| `explain-control` | `issueKey`, `control` | One control (C1 to C7, the supplementary C8, or a name such as "segregation of duties") of one work item, passing or not, with its evidence. |
| `get-release-evidence` | `projectKey`, `version` | Audit-ready count and %, segregation-of-duties violations, edits after approval, every work item with its gaps. |
| `list-control-gaps` | `projectKey`, `version`, `control`? | Every failing or warning control in a release, or only those of one control. |
| `get-sealed-pack` | `projectKey`, `version`, `sealId`? | The latest (or a named) sealed pack: who sealed it and when, its SHA-256, whether the stored pack still matches it, and the drift since sealing. |

The tools are the same Forge `action` modules and the same engine as the Jira pages and the Rovo agent, so every
client gets the same verdicts. Each call reads Jira as the signed-in user (`asUser`), so an agent sees exactly the
work items that person can open. Text typed by Jira users comes back only in fields named `untrustedText`. Sealing is
not offered as an MCP tool: it freezes audit evidence, so it stays in Jira (Release evidence page, or the Rovo agent,
which asks for confirmation), for project and Jira administrators only.

### Connect a third-party agent and add the skill

1. A site or organization admin turns the tools on, because external MCP access is off by default:
   **admin.atlassian.com → Apps → Sites → your site → Connected apps → ChangeProof → View app details → Tools →
   Enable tools**.
2. Open ChangeProof once in Jira (for example the **Audit evidence** panel of any work item) and allow access if Jira
   asks: tools that read Jira as you need that consent.
3. Add the server to your client. Claude Code:
   `claude mcp add --transport http changeproof https://mcp.atlassian.com/forge/0129547d-7acb-4db5-8631-c1e5bd5b794d`,
   then `/mcp` and sign in; pick your site on the Atlassian consent screen (OAuth 2.1).
4. Add the open-source skill [`skills/changeproof/SKILL.md`](skills/changeproof/SKILL.md). It teaches the agent the seven
   controls and the supplementary C8, which tool answers which question, how to treat `untrustedText`, and how to word an answer for an auditor.
   Claude Code: copy the folder `skills/changeproof` to `~/.claude/skills/` (or to `.claude/skills/` of a project).
   Any agent that reads Agent Skills ([agentskills.io](https://agentskills.io/specification)) loads the same folder.
5. Ask, for example: "Is PAY 2.4 audit-ready?", "Why does PAY-7 fail segregation of duties?", "Has anything changed
   since we sealed 2.3?".

In Rovo: **Create agent → skip to manual step → Tools → Add tools → Connected apps → ChangeProof**, pick the tools and
publish the agent.

## Install

- **Judges:** use the installation link from the Devpost submission and pick a Jira site. The agent needs Rovo on the site.
- **Developers:** `npm install --ignore-scripts`, `npm test`, then with the Atlassian Forge CLI: `forge deploy -e development`
  and `forge install --site <your-site>.atlassian.net --product jira`.

### Demo data

`node scripts/seed-demo.mjs [--site <site>] [--reset]` creates the company-managed project **PAY "Payments Core"** with a
workflow that has an **Approved** status, versions 2.2.1, 2.3 (released) and 2.4 (due 10 Dec 2026), 17 payments changes
plus linked test and risk work items, and Confluence risk pages in the space "PAY Risk". Every step is a real REST call,
so the history is genuine: self-approvals, an approval revoked by rework, edits after approval, a missing risk
assessment, an approval after release, and an emergency change without follow-up. It reads the email and API token from
`ATLASSIAN_EMAIL` / `ATLASSIAN_API_TOKEN` or `~/.config/codegeist-2026/atlassian-api-token.json` and never prints them.

### What the fingerprint proves, and what it does not

- It proves that the stored pack, who sealed it, when, and the policy used have not changed since sealing: reading a
  seal recomputes the SHA-256, and the JSON export reproduces it with `sha256sum`.
- It does not prove that the evidence was evaluated by an honest app. Someone who can deploy a modified version of
  the app to the site, or who controls the app's storage, could write a new, self-consistent pack with its own
  fingerprint. To keep a seal tamper-evident outside the app, save the JSON export or its SHA-256 in your own records
  (working papers, ticket, e-mail) when you seal.
- The evidence itself comes from Jira's history, which Jira stamps with server time; ChangeProof does not add a
  trusted timestamp of its own.

## Limits

- One release evaluation reads up to **100 work items**; a larger version gets a clear message instead of a timeout.
  Measured on a Jira Cloud demo site: 18 work items with full history in 2.1 to 3.0 s, 12 in 1.0 to 2.8 s.
- Jira records history with the real server time, so evidence cannot be backdated, and neither can ChangeProof's.
- File download from UI Kit (the Preview `FileCard` component) did not start a browser download in our tests, so the
  export is offered as text to copy.

## Privacy and security

- **Runs on Atlassian.** Forge functions and Forge key-value storage only. No external servers, no `permissions.external`
  entries, so no data leaves the Atlassian platform.
- **No LLM calls by the app.** No Forge LLM module and no `@forge/llm`. The Rovo agent runs on the site's own Rovo.
- **Respects Jira permissions.** Every Jira read runs as the person viewing the page or chatting (`asUser`), so nobody
  sees evidence for work items they cannot open. A sealed pack may hold work items a later viewer cannot open: drift
  and export then search the version in Jira as that viewer, show only the sealed work items that search returns, and
  say "N sealed work items are hidden from you or no longer in this version" (such an export is no longer the exact
  sealed text, and says so). A deleted work item therefore never breaks drift or export. The release page
  also says "N work items in this version are hidden from you": the app counts the version's work items as itself
  (an id-only search, so only the number is used) and compares the count with what the viewer's own search returned.
- **Writes to Jira only when an administrator asks.** The one place ChangeProof writes to Jira is **Create sample
  release** on the project settings page, which only project and Jira administrators can run. It creates one version
  and 12 work items in that project, then comments on, moves, assigns and edits only those work items, as the
  administrator or as the ChangeProof app account (which also reads its own account id and its available transitions
  there). The work item panels, the release page, the Rovo actions and the MCP tools only read Jira; sealing writes
  only to the app's own Forge storage.
- **Scopes and why:**
  - `read:jira-work`: work items, changelogs, comments, links, versions, statuses, and the permission check for the
    settings page.
  - `read:jira-user`: `GET /rest/api/3/myself`, to record the name of the person who sealed a pack or saved a policy.
  - `storage:app`: the per-project policy and the sealed evidence packs.
  - `write:jira-work`: only for **Create sample release**: create the sample work items, then comment on, move, assign
    and edit them.
  - `manage:jira-project`: only for **Create sample release**: create the sample version.
  - `read:graph:issue:jira`, `read:graph:pull-request:external`, `read:graph:deployment:external`: Teamwork Graph
    queries `jiraWorkItemLinkedExternalPullRequests` and `jiraWorkItemLinkedExternalDeployments` for C8, called with
    `asUser().requestTeamworkGraph`, so the graph returns only what the viewer may see. Installing an app with Teamwork
    Graph scopes needs an organization administrator, who can also switch each graph scope off later in Atlassian
    Administration; C8 is then N/A.
- **What is stored:** the project policy, and for each seal the evaluated evidence of that release (work item keys and
  summaries, names and account ids of assignees and approvers, evidence sentences). The app offers no way to edit or
  delete a seal.

## Architecture

```mermaid
flowchart LR
  subgraph Jira["Jira Cloud (your site)"]
    H[(Work item history:<br/>status changes, comments,<br/>links, attachments, versions)]
  end
  subgraph Forge["ChangeProof on Forge (Runs on Atlassian)"]
    A[Jira adapter<br/>src/jira] --> E[Pure engine<br/>src/core: 7 controls + supplementary C8,<br/>next steps, packs, drift]
    E --> S[(Forge storage:<br/>policies, sealed packs)]
  end
  H -- "read as the user" --> A
  E --> UI[UI Kit: work item,<br/>release page, settings]
  E --> R[Rovo agent actions]
  E --> M[Atlassian MCP server tools]
```

- `src/core`: the pure engine (types, one module per control, `evaluateChange`, `evaluateRelease`, canonical JSON,
  SHA-256, pack diff, exports, policy validation). No Forge imports.
- `src/jira`: the Jira REST adapter (paged changelog and comments, JQL search by fix version with bounded concurrency).
- `src/storage`, `src/service`, `src/resolvers`, `src/actions`: Forge storage, release use cases, UI resolvers, Rovo actions.
- `src/frontend`: UI Kit pages.
- Tests: `npx vitest run` (440 tests, run on every push by GitHub Actions); `src/core` and `src/jira` are covered to
  100 % of lines.

## License

MIT, see [LICENSE](LICENSE).
