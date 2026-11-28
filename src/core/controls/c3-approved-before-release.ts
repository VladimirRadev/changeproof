/**
 * C3 Approved before release: the approval of record is no later than the end of the
 * earliest fixVersion release day (in the policy time zone), or, when no release date
 * is set, no later than the first move to a done status. Emergency changes are
 * approved after the fact by design and are checked by C7 instead.
 */
import type { ControlCheck } from '../context';
import { controlResult, versionUrl } from '../evidence';
import { firstDoneTransition } from '../history';
import { hasLabel } from '../text';
import { endOfDayMs, formatUtc, isCalendarDate } from '../time';

export const checkApprovedBeforeRelease: ControlCheck = ({ record, policy, approvals }) => {
  if (hasLabel(record.labels, policy.emergencyLabel)) {
    return controlResult('C3', 'NA', 'Emergency change: approval after release is allowed and checked by C7.');
  }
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
  if (first) {
    const { version, endMs } = first;
    const where = `release ${version.name} (${version.releaseDate}, end of day ${policy.releaseTimeZone})`;
    const links = [{ label: `Release ${version.name}`, url: versionUrl(record, version.id) }];
    return approval.atMs <= endMs
      ? controlResult('C3', 'PASS', `Approved on ${when}, before ${where}.`, [], links)
      : controlResult('C3', 'FAIL', `Approved on ${when}, after ${where}.`, [], links);
  }

  const done = firstDoneTransition(record, policy);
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
};
