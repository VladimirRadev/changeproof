/**
 * The single place where a project's policy is read. For now every project uses the
 * default policy; the project settings page will store overrides in Forge KVS and this
 * function will merge them with `resolvePolicy`.
 */
import { resolvePolicy, type Policy } from '../core/policy';
import type { PolicySource } from '../shared/panel-contract';

export interface StoredPolicy {
  policy: Policy;
  source: PolicySource;
}

export type PolicyReader = (projectKey: string) => Promise<StoredPolicy>;

export const getPolicy: PolicyReader = async () => ({ policy: resolvePolicy(), source: 'default' });
