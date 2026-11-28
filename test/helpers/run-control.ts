import { createContext, type ControlCheck } from '../../src/core/context';
import { DEFAULT_POLICY, type Policy } from '../../src/core/policy';
import type { ChangeRecord, ControlResult } from '../../src/core/types';
import { AS_OF } from './records';

export function run(check: ControlCheck, record: ChangeRecord, policy: Policy = DEFAULT_POLICY, asOf = AS_OF): ControlResult {
  return check(createContext(record, policy, asOf));
}
