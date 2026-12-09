/**
 * What a person can do about a failing or warning control: one plain sentence that uses the
 * project's own status, type and keyword names. Sealed packs never contain it (pack.ts copies
 * id, status, evidence and findings only), so rewording a step never changes a fingerprint.
 */
import type { Policy } from './policy';
import type { ControlResult } from './types';

const first = (names: readonly string[]): string => names.map((n) => n.trim()).find((n) => n !== '') ?? '';

function approveHow(policy: Policy): string {
  const status = first(policy.approvalStatuses);
  const phrase = first(policy.approvalCommentPrefixes) || first(policy.approvalCommentKeywords);
  if (status && phrase) return `move it to "${status}" or comment "${phrase}"`;
  if (status) return `move it to "${status}"`;
  return phrase ? `comment "${phrase}"` : 'record an approval';
}

function riskHow(policy: Policy): string {
  const page = `add a web link to its Confluence page${policy.riskSpaceKey ? ` in space ${policy.riskSpaceKey}` : ''}`;
  const type = first(policy.riskIssueTypes);
  return type ? `${page}, or link a "${type}" work item` : page;
}

/** The next step for a FAIL or WARN control, or null when there is nothing to do. */
export function nextStep(control: ControlResult, policy: Policy): string | null {
  const { id, status } = control;
  if (status === 'FAIL') {
    switch (id) {
      case 'C1':
        return `Ask someone who did not implement the change to approve it: ${approveHow(policy)}.`;
      case 'C2':
        return `Ask an independent person (not the assignee or whoever started the work) to approve it: ${approveHow(policy)}. The earlier approval stays in the history.`;
      case 'C3':
        return 'The approval came after the change shipped and history cannot be rewritten: document the exception for the auditor, and approve before release next time.';
      case 'C4':
        return policy.reworkRevokesApproval
          ? `Move it back to "${first(policy.implementationStatuses) || 'In Progress'}" and have it approved again, so the approval covers the edited version.`
          : 'Document for the auditor why it was edited after sign-off.';
      case 'C5':
        return `Link the risk assessment: ${riskHow(policy)}.`;
      case 'C6':
        return `Link a test work item and complete it, or attach the test report (a file name containing "${policy.testKeyword}").`;
      case 'C7':
        return 'Get an independent review now, and document for the auditor why the emergency follow-up came late.';
    }
  }
  if (status === 'WARN') {
    switch (id) {
      case 'C1':
        return 'Confirm the approval with the approver, or ask them to approve again.';
      case 'C2':
        return `Confirm that the approver did not work on the change, or ask someone else to approve it: ${approveHow(policy)}.`;
      case 'C3':
        return 'Check that the change went live after the approval, and set a release date on the fix version.';
      case 'C5':
        return 'Complete the linked risk assessment, or link one that is complete.';
      case 'C6':
        return 'Complete the linked test, or attach the test report.';
      case 'C7':
        return `Ask an independent person to approve it within ${policy.emergencyFollowUpDays} ${policy.emergencyFollowUpDays === 1 ? 'day' : 'days'} after Done.`;
      default:
        return null;
    }
  }
  return null;
}

/** The control with its `nextStep`, when it has one. */
export function withNextStep(control: ControlResult, policy: Policy): ControlResult {
  const step = nextStep(control, policy);
  return step ? { ...control, nextStep: step } : control;
}
