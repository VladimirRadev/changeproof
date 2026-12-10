/**
 * C7 Emergency change follow-up: a change labelled as an emergency may ship first, but
 * a person independent of the change (C2) must approve it no later than N days
 * (default 3) after its first move to done. Only the approval of record counts, and only
 * when it is independent. While the window is still open the control warns. An
 * emergency label added after the first move to Done does not count (see labels.ts): the
 * change is then checked as a normal change by C3, and C7 warns.
 */
import type { ControlCheck } from '../context';
import { approvalLinks, controlResult, personName } from '../evidence';
import { firstDoneTransition } from '../history';
import { emergencyLabelStatus, lateLabelSentence } from '../labels';
import { DAY_MS, formatDuration, formatUtc, pluralDays } from '../time';

export const checkEmergencyFollowUp: ControlCheck = (context) => {
  const { record, policy, approvals, asOfMs } = context;
  const emergency = emergencyLabelStatus(context);
  if (emergency === 'absent') {
    return controlResult('C7', 'NA', `Not an emergency change (no label "${policy.emergencyLabel}").`);
  }
  if (emergency !== 'counts') {
    // Without the late label it is not an emergency, so C7 has nothing left to fix.
    return { ...controlResult('C7', 'WARN', lateLabelSentence(emergency, 'this change is checked as a normal change (C3)', 'Done')), withoutLabel: 'NA' };
  }
  const limit = pluralDays(policy.emergencyFollowUpDays);
  const approval = approvals.effective;
  const independent = approval !== null && approvals.independence?.status === 'PASS' ? approval : null;
  const notIndependent =
    approval && !independent ? ` The approval by ${personName(approval.by)} on ${formatUtc(approval.atMs)} is not independent (see C2).` : '';
  const done = firstDoneTransition(record, policy);

  if (!done) {
    if (independent) {
      return controlResult(
        'C7',
        'PASS',
        `Emergency change approved by ${personName(independent.by)} on ${formatUtc(independent.atMs)}, before Done.`,
        [],
        approvalLinks(record, independent)
      );
    }
    return controlResult(
      'C7',
      'WARN',
      `Emergency change is not Done yet; an independent approval is due within ${limit} after Done.${notIndependent}`
    );
  }

  const doneWhen = formatUtc(done.atMs);
  const windowEnd = done.atMs + policy.emergencyFollowUpDays * DAY_MS;
  if (independent) {
    const who = `${personName(independent.by)} on ${formatUtc(independent.atMs)}`;
    const links = approvalLinks(record, independent);
    if (independent.atMs <= done.atMs) {
      return controlResult('C7', 'PASS', `Emergency change approved by ${who}, before Done.`, [], links);
    }
    const after = formatDuration(independent.atMs - done.atMs);
    if (independent.atMs <= windowEnd) {
      return controlResult('C7', 'PASS', `Emergency change approved by ${who}, ${after} after Done (limit ${limit}).`, [], links);
    }
    return controlResult(
      'C7',
      'FAIL',
      `Emergency change approved too late: ${who}, ${after} after Done on ${doneWhen} (limit ${limit}).`,
      [],
      links
    );
  }

  if (asOfMs <= windowEnd) {
    return controlResult(
      'C7',
      'WARN',
      `Follow-up approval due by ${formatUtc(windowEnd)} (${limit} after Done on ${doneWhen}).${notIndependent}`
    );
  }
  return controlResult(
    'C7',
    'FAIL',
    `No independent follow-up approval within ${limit} after Done on ${doneWhen} (window closed ${formatUtc(windowEnd)}).${notIndependent}`
  );
};
