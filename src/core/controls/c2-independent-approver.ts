/**
 * C2 Independent approver (segregation of duties): reports the independence of the
 * approval of record (see `assessIndependence`). The approval of record is the earliest
 * independent approval when there is one, so a later self-approval cannot hide it and
 * an earlier self-approval does not outweigh a proper independent one.
 */
import type { ControlCheck } from '../context';
import { controlResult } from '../evidence';

export const checkIndependentApprover: ControlCheck = ({ approvals }) => {
  const { effective, independence } = approvals;
  if (!effective || !independence) {
    return controlResult('C2', 'NA', 'No valid approval to check (see C1).');
  }
  return controlResult('C2', independence.status, independence.evidence);
};
