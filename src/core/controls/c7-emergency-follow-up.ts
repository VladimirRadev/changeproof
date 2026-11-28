/**
 * C7 Emergency change follow-up: a change labelled as an emergency may ship first, but
 * a person must approve it no later than N days (default 3) after its first move to
 * done. While the window is still open the control warns instead of failing.
 */
import type { ControlCheck } from '../context';
import { approvalLinks, controlResult, personName } from '../evidence';
import { firstDoneTransition } from '../history';
import { hasLabel } from '../text';
import { DAY_MS, formatDuration, formatUtc, pluralDays } from '../time';

export const checkEmergencyFollowUp: ControlCheck = ({ record, policy, approvals, asOfMs }) => {
  if (!hasLabel(record.labels, policy.emergencyLabel)) {
    return controlResult('C7', 'NA', `Not an emergency change (no label "${policy.emergencyLabel}").`);
  }
  const limit = pluralDays(policy.emergencyFollowUpDays);
  const valid = approvals.valid;
  const done = firstDoneTransition(record, policy);

  if (!done) {
    const early = valid[0];
    if (early) {
      return controlResult(
        'C7',
        'PASS',
        `Emergency change approved by ${personName(early.by)} on ${formatUtc(early.atMs)}, before Done.`,
        [],
        approvalLinks(record, early)
      );
    }
    return controlResult('C7', 'WARN', `Emergency change is not Done yet; an approval is due within ${limit} after Done.`);
  }

  const doneWhen = formatUtc(done.atMs);
  const windowEnd = done.atMs + policy.emergencyFollowUpDays * DAY_MS;
  const inWindow = valid.find((a) => a.atMs <= windowEnd);
  if (inWindow) {
    const who = `${personName(inWindow.by)} on ${formatUtc(inWindow.atMs)}`;
    const evidence =
      inWindow.atMs <= done.atMs
        ? `Emergency change approved by ${who}, before Done.`
        : `Emergency change approved by ${who}, ${formatDuration(inWindow.atMs - done.atMs)} after Done (limit ${limit}).`;
    return controlResult('C7', 'PASS', evidence, [], approvalLinks(record, inWindow));
  }

  const late = valid[0];
  if (late) {
    return controlResult(
      'C7',
      'FAIL',
      `Emergency change approved too late: ${personName(late.by)} on ${formatUtc(late.atMs)}, ` +
        `${formatDuration(late.atMs - done.atMs)} after Done on ${doneWhen} (limit ${limit}).`,
      [],
      approvalLinks(record, late)
    );
  }

  if (asOfMs <= windowEnd) {
    return controlResult('C7', 'WARN', `Follow-up approval due by ${formatUtc(windowEnd)} (${limit} after Done on ${doneWhen}).`);
  }
  return controlResult(
    'C7',
    'FAIL',
    `No follow-up approval within ${limit} after Done on ${doneWhen} (window closed ${formatUtc(windowEnd)}).`
  );
};
