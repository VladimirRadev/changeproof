import { createContext, type ControlContext } from '../../src/core/context';
import { DEFAULT_POLICY, type Policy } from '../../src/core/policy';
import type { ChangeRecord } from '../../src/core/types';
import { AS_OF } from './records';

export function run<R>(check: (context: ControlContext) => R, record: ChangeRecord, policy: Policy = DEFAULT_POLICY, asOf = AS_OF): R {
  return check(createContext(record, policy, asOf));
}
