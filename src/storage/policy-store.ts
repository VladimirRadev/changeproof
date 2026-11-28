/**
 * The single place where a project's policy is read and written. Each project stores
 * one record in Forge KVS; a project without a record uses the default policy. The
 * stored policy is validated on every read and merged with the defaults, so a field
 * added in a later app version gets its default value.
 */
import { resolvePolicy, type Policy } from '../core/policy';
import { validatePolicyInput, type PolicyValidation } from '../core/policy-input';
import type { PolicySource } from '../shared/panel-contract';
import { checkProjectKey, type KeyValueStore } from './kv';

export const POLICY_SCHEMA = 'changeproof.policy/1' as const;

export interface PolicyAuthor {
  accountId: string;
  displayName: string;
}

export interface StoredPolicy {
  policy: Policy;
  source: PolicySource;
  updatedAt?: string;
  updatedBy?: PolicyAuthor;
  /** Set when a stored record exists but could not be used. */
  problem?: string;
}

interface PolicyRecord {
  schema: typeof POLICY_SCHEMA;
  policy: Policy;
  updatedAt: string;
  updatedBy: PolicyAuthor;
}

export type PolicyReader = (projectKey: string) => Promise<StoredPolicy>;

export interface PolicyStore {
  getPolicy: PolicyReader;
  savePolicy(projectKey: string, input: unknown, meta: { by: PolicyAuthor; at: string }): Promise<PolicyValidation>;
  resetPolicy(projectKey: string): Promise<void>;
}

export const policyKey = (projectKey: string): string => `policy:${checkProjectKey(projectKey)}`;

export function createPolicyStore(kv: KeyValueStore): PolicyStore {
  return {
    async getPolicy(projectKey) {
      const record = await kv.get<PolicyRecord>(policyKey(projectKey));
      if (record === undefined) return { policy: resolvePolicy(), source: 'default' };
      const validation = record.schema === POLICY_SCHEMA ? validatePolicyInput(record.policy) : null;
      if (!validation?.ok) return { policy: resolvePolicy(), source: 'default', problem: 'stored policy is invalid' };
      return { policy: validation.policy, source: 'project', updatedAt: record.updatedAt, updatedBy: record.updatedBy };
    },

    async savePolicy(projectKey, input, { by, at }) {
      const key = policyKey(projectKey);
      const validation = validatePolicyInput(input);
      if (!validation.ok) return validation;
      const record: PolicyRecord = { schema: POLICY_SCHEMA, policy: validation.policy, updatedAt: at, updatedBy: by };
      await kv.set(key, record);
      return validation;
    },

    async resetPolicy(projectKey) {
      await kv.delete(policyKey(projectKey));
    }
  };
}
