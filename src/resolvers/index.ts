/** Forge resolver of the issue panel: wires the Forge Jira client and the policy store. */
import { makeResolver } from '@forge/resolver';
import { createForgeJiraApi } from '../jira/forge-client';
import type { PanelDefs } from '../shared/panel-contract';
import { createForgeKvs } from '../storage/forge-kvs';
import { createPolicyStore } from '../storage/policy-store';
import { loadChangeEvidence, safeSiteUrl } from './issue-panel';

const policies = createPolicyStore(createForgeKvs());

export const issuePanelHandler = makeResolver<PanelDefs>({
  async getChangeEvidence({ payload, context }) {
    const extension = (context.extension ?? {}) as { issue?: { key?: string }; project?: { key?: string } };
    return loadChangeEvidence(
      {
        jira: createForgeJiraApi(),
        getPolicy: policies.getPolicy,
        now: () => new Date().toISOString(),
        log: (message, detail) => console.error(message, detail)
      },
      {
        issueKey: extension.issue?.key,
        projectKey: extension.project?.key,
        siteUrl: safeSiteUrl(payload?.siteUrl)
      }
    );
  }
});
