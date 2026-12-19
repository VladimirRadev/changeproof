import { describe, expect, it } from 'vitest';
import { approvalLine } from '../../src/core/approvals';
import { evaluateChange } from '../../src/core/evaluate';
import { DEFAULT_POLICY, resolvePolicy, type Policy } from '../../src/core/policy';
import type { ChangeEvaluation, ChangeRecord, HistoryEvent, IssueComment, Person } from '../../src/core/types';
import {
  approvalComment,
  chooseIssueType,
  isSampleVersionName,
  nextSampleVersionName,
  pickTransition,
  SAMPLE_ITEMS,
  sampleLabels,
  type Actor,
  type SampleItem
} from '../../src/sample/plan';
import { assign, comment, edit, record, transition, version } from '../helpers/records';

const you: Person = { accountId: 'acc-you', displayName: 'Judge Admin', accountType: 'atlassian' };
const app: Person = { accountId: 'acc-app', displayName: 'changeproof', accountType: 'app' };
const who = (actor: Actor): Person => (actor === 'app' ? app : you);

const START = Date.parse('2026-12-17T10:00:00.000Z');
const at = (step: number): string => new Date(START + step * 60_000).toISOString();

/** The ChangeRecord Jira would hold after the sample runs one item: the same steps, one minute apart. */
function recorded(item: SampleItem, policy: Policy): ChangeRecord {
  let status = 'To Do';
  let assignee = who(item.assignee);
  let summary = item.summary;
  const history: HistoryEvent[] = [];
  const comments: IssueComment[] = [];
  item.steps.forEach((step, i) => {
    const when = at(i + 1);
    if (step.kind === 'start' || step.kind === 'finish') {
      const to = step.kind === 'start' ? 'In Progress' : 'Done';
      history.push(transition(when, who(step.by), status, to));
      status = to;
    } else if (step.kind === 'approve') {
      comments.push(comment(when, you, approvalComment(policy, step.text) ?? ''));
    } else if (step.kind === 'comment') {
      comments.push(comment(when, you, step.text));
    } else if (step.kind === 'assign') {
      history.push(assign(when, you, assignee, who(step.to)));
      assignee = who(step.to);
    } else {
      history.push(edit(when, who(step.by), 'summary', summary, step.summary));
      history.push(edit(when, who(step.by), 'description', null, step.description));
      summary = step.summary;
    }
  });
  return record({
    summary,
    status,
    statusCategory: status === 'Done' ? 'done' : status === 'To Do' ? 'new' : 'indeterminate',
    created: at(0),
    reporter: you,
    assignee,
    labels: sampleLabels(item, policy),
    fixVersions: [version('Sample 2.4', '2026-12-31')],
    history,
    comments
  });
}

const gaps = (evaluation: ChangeEvaluation): string =>
  evaluation.controls
    .filter((c) => c.status === 'FAIL' || c.status === 'WARN')
    .map((c) => `${c.id} ${c.status}`)
    .join(', ');

function judge(policy: Policy = DEFAULT_POLICY): { summary: string; verdict: string; gaps: string; evaluation: ChangeEvaluation }[] {
  return SAMPLE_ITEMS.map((item) => {
    const evaluation = evaluateChange(recorded(item, policy), policy, { asOf: at(20) });
    return { summary: item.summary, verdict: evaluation.verdict, gaps: gaps(evaluation), evaluation };
  });
}

describe('sample release plan, judged by the real engine', () => {
  it('gives 3 of 12 audit-ready and one clear case per control', () => {
    expect(judge().map(({ verdict, gaps }) => [verdict, gaps])).toEqual([
      ['AUDIT_READY', ''],
      ['AUDIT_READY', ''],
      ['AUDIT_READY', ''],
      ['NOT_READY', 'C2 FAIL'],
      ['NOT_READY', 'C2 FAIL, C5 FAIL'],
      ['NOT_READY', 'C2 WARN'],
      ['NOT_READY', 'C4 FAIL'],
      ['NOT_READY', 'C5 FAIL'],
      ['NOT_READY', 'C6 FAIL'],
      ['NOT_READY', 'C1 FAIL, C5 FAIL'],
      ['NOT_READY', 'C5 FAIL'],
      ['NOT_READY', 'C1 FAIL, C5 FAIL, C7 WARN']
    ]);
  });

  it('shows independence only through the app account as assignee, and self-approval in both forms', () => {
    const results = judge();
    const c2 = (i: number) => results[i]!.evaluation.controls.find((c) => c.id === 'C2')!.evidence;
    expect(c2(0)).toBe(
      'Judge Admin approved; the assignee at approval time was changeproof and the implementation was moved to "In Progress" by an app (changeproof, not counted as implementer).'
    );
    expect(c2(3)).toMatch(/^Self-approval: Judge Admin approved on .* while being the assignee\.$/);
    expect(c2(4)).toMatch(/^Self-approval: Judge Admin approved on .* after moving the item to "In Progress"/);
    expect(c2(5)).toBe('Judge Admin approved but was an earlier assignee of this change; confirm they did not implement it.');
    const c7 = results[10]!.evaluation.controls.find((c) => c.id === 'C7')!;
    expect(c7.status).toBe('PASS');
    expect(results[10]!.evaluation.controls.find((c) => c.id === 'C3')!.status).toBe('NA');
  });

  it('follows the project policy: its own labels and approval phrase', () => {
    const policy = resolvePolicy({ testedLabel: 'qa-passed', standardChangeLabel: '', approvalCommentPrefixes: ['LGTM'] });
    expect(sampleLabels(SAMPLE_ITEMS[0]!, policy)).toEqual(['qa-passed']);
    const results = judge(policy);
    // Without a standard-change label every change needs a risk assessment, which the sample cannot link.
    expect(results[0]!.gaps).toBe('C5 FAIL');
    expect(results[0]!.evaluation.controls.find((c) => c.id === 'C1')!.status).toBe('PASS');
  });
});

describe('sample helpers', () => {
  it('writes an approval the engine reads: the first prefix as a statement, else the command on its own line', () => {
    const text = approvalComment(DEFAULT_POLICY, 'Reviewed.');
    expect(text).toBe('Approved. Reviewed.');
    expect(approvalLine(text!, DEFAULT_POLICY)).toBe(text);
    const command = resolvePolicy({ approvalCommentPrefixes: [], approvalCommentKeywords: ['/approve'] });
    expect(approvalComment(command, 'Reviewed.')).toBe('Reviewed.\n/approve');
    expect(approvalLine(approvalComment(command, 'Reviewed.')!, command)).toBe('/approve');
    expect(approvalComment(resolvePolicy({ approvalCommentPrefixes: [' '], approvalCommentKeywords: [] }), 'x')).toBeNull();
  });

  it('names the version Sample 2.4, then Sample 2.4 (2), (3), ...', () => {
    expect(nextSampleVersionName([])).toBe('Sample 2.4');
    expect(nextSampleVersionName(['1.0', 'sample 2.4'])).toBe('Sample 2.4 (2)');
    expect(nextSampleVersionName(['Sample 2.4', 'Sample 2.4 (2)'])).toBe('Sample 2.4 (3)');
    expect(isSampleVersionName('Sample 2.4 (3)')).toBe(true);
    expect(isSampleVersionName('Sample 2.4')).toBe(true);
    expect(isSampleVersionName('2.4')).toBe(false);
  });

  it('starts work with a move into an implementation status by name, and finishes with any done status', () => {
    const transitions = [
      { id: '11', name: 'Start', to: { name: 'Doing', statusCategory: { key: 'indeterminate' } } },
      { id: '21', name: 'Begin', to: { name: 'in progress', statusCategory: { key: 'indeterminate' } } },
      { id: '31', name: 'Close', to: { name: 'Closed', statusCategory: { key: 'done' } } }
    ];
    expect(pickTransition(transitions, 'start', DEFAULT_POLICY)).toBe('21');
    expect(pickTransition(transitions, 'finish', DEFAULT_POLICY)).toBe('31');
    expect(pickTransition(transitions.slice(0, 1), 'start', DEFAULT_POLICY)).toBeNull();
  });

  it('picks a work item type whose workflow has an implementation status and a done status, Task first', () => {
    const statuses = (...names: [string, string][]) => names.map(([name, key]) => ({ name, statusCategory: { key } }));
    const flow = statuses(['To Do', 'new'], ['In Progress', 'indeterminate'], ['Done', 'done']);
    expect(
      chooseIssueType(
        [
          { id: '1', name: 'Epic', subtask: false, statuses: flow },
          { id: '2', name: 'Subtask', subtask: true, statuses: flow },
          { id: '3', name: 'Story', subtask: false, statuses: flow },
          { id: '4', name: 'Task', subtask: false, statuses: flow }
        ],
        DEFAULT_POLICY
      )
    ).toEqual({ id: '4', name: 'Task' });
    expect(chooseIssueType([{ id: '5', name: 'Bug', subtask: false, statuses: statuses(['To Do', 'new'], ['Done', 'done']) }], DEFAULT_POLICY)).toBeNull();
  });
});
