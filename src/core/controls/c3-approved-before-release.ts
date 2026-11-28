/**
 * C3 Approved before release: the approval of record is no later than the end of the
 * earliest fixVersion release day (in the policy time zone), or, when no release date
 * is set, no later than the first move to a done status. An approval before the
 * release date but after the first move to done warns: the work was finished, and
 * possibly deployed, before anyone approved it. Emergency changes are approved after
 * the fact by design and are checked by C7 instead, when their label counts (see labels.ts).
 */
import type { ControlCheck } from '../context';
import { controlResult, versionUrl } from '../evidence';
import { firstDoneTransition } from '../history';
import { labelStatus, withoutLateLabel } from '../labels';
import { endOfDayMs, formatUtc, isCalendarDate } from '../time';
import type { ControlResult } from '../types';

export const checkApprovedBeforeRelease: ControlCheck = (context) => {
  const emergency = labelStatus(context, context.policy.emergencyLabel);
  if (emergency === 'counts') {
    return controlResult('C3', 'NA', 'Emergency change: approval after release is allowed and checked by C7.');
  }
  const result = releaseTiming(context);
  return emergency === 'absent' ? result : withoutLateLabel('C3', emergency, 'it does not exempt this change', result);
};

function releaseTiming({ record, policy, approvals }: Parameters<ControlCheck>[0]): ControlResult {
  const approval = approvals.effective;
  if (!approval) {
    return controlResult('C3', 'NA', 'No valid approval to check (see C1).');
  }
  const when = formatUtc(approval.atMs);

  const releases = record.fixVersions
    .filter((v) => v.releaseDate !== null && isCalendarDate(v.releaseDate))
    .map((v) => ({ version: v, endMs: endOfDayMs(v.releaseDate as string, policy.releaseTimeZone) }))
    .sort((a, b) => a.endMs - b.endMs);
  const first = releases[0];
  const done = firstDoneTransition(record, policy);
  if (first) {
    const { version, endMs } = first;
    const where = `release ${version.name} (${version.releaseDate}, end of day ${policy.releaseTimeZone})`;
    const links = [{ label: `Release ${version.name}`, url: versionUrl(record, version.id) }];
    if (approval.atMs > endMs) return controlResult('C3', 'FAIL', `Approved on ${when}, after ${where}.`, [], links);
    if (done && approval.atMs > done.atMs) {
      return controlResult(
        'C3',
        'WARN',
        `Approved on ${when}, before ${where}, but after it was first moved to "${done.to}" on ${formatUtc(done.atMs)}; ` +
          'confirm it was not deployed before the approval.',
        [],
        links
      );
    }
    return controlResult('C3', 'PASS', `Approved on ${when}, before ${where}.`, [], links);
  }

  if (done) {
    const where = `it was first moved to "${done.to}" on ${formatUtc(done.atMs)}`;
    return approval.atMs <= done.atMs
      ? controlResult('C3', 'PASS', `Approved on ${when}, before ${where}.`)
      : controlResult('C3', 'FAIL', `Approved on ${when}, after ${where}.`);
  }

  return controlResult(
    'C3',
    'WARN',
    `Approved on ${when}, but there is no release date and the change is not Done yet, so release timing cannot be checked.`
  );
}
