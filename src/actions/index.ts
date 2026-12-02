/**
 * Forge entry points of the Rovo actions (manifest `action` modules). Rovo calls each
 * with `(payload, context)`; Jira is read as the user Rovo acts for (`asUser()`).
 */
import { createForgeJiraApi } from '../jira/forge-client';
import { createReleaseService } from '../service/release-service';
import { createForgeKvs } from '../storage/forge-kvs';
import { createPolicyStore } from '../storage/policy-store';
import { createSealStore } from '../storage/seal-store';
import {
  explainControl,
  getChangeEvidence,
  getReleaseEvidence,
  getSealedPack,
  listControlGaps,
  sealEvidencePack,
  type ActionContext,
  type ActionDeps,
  type ActionPayload
} from './handlers';

const kvs = createForgeKvs();
const policies = createPolicyStore(kvs);
const seals = createSealStore(kvs);

function deps(): ActionDeps {
  const jira = createForgeJiraApi();
  const now = () => new Date().toISOString();
  return {
    jira,
    policies: policies.getPolicy,
    now,
    log: (message, detail) => console.error(message, detail),
    service: createReleaseService({ jira, policies: policies.getPolicy, seals, now, clock: () => Date.now() })
  };
}

export const getChangeEvidenceAction = (payload: ActionPayload) => getChangeEvidence(deps(), payload ?? {});
export const getReleaseEvidenceAction = (payload: ActionPayload) => getReleaseEvidence(deps(), payload ?? {});
export const listControlGapsAction = (payload: ActionPayload) => listControlGaps(deps(), payload ?? {});
export const explainControlAction = (payload: ActionPayload) => explainControl(deps(), payload ?? {});
export const getSealedPackAction = (payload: ActionPayload) => getSealedPack(deps(), payload ?? {});
/** The second argument of a Forge function: the account sits in `principal`; Rovo docs also name `accountId`. */
interface ForgeFunctionContext {
  accountId?: string;
  actorAccountId?: string;
  principal?: { accountId?: string };
}

export function accountOf(context: ForgeFunctionContext | undefined): ActionContext {
  const accountId = context?.principal?.accountId ?? context?.accountId ?? context?.actorAccountId;
  return accountId ? { accountId } : {};
}

export const sealEvidencePackAction = (payload: ActionPayload, context: ForgeFunctionContext) =>
  sealEvidencePack(deps(), payload ?? {}, accountOf(context));
