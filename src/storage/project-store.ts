/**
 * Per-project switch "Enable ChangeProof" in Forge KVS. A project starts switched off:
 * until a project administrator enables it, the work item badge shows a short note (with an
 * Enable button for administrators) and evaluates nothing. Keys: `project:<PROJECT>`.
 */
import { checkProjectKey, type KeyValueStore } from './kv';

export const PROJECT_SCHEMA = 'changeproof.project/1' as const;

export interface ProjectChangeAuthor {
  accountId: string;
  displayName: string;
}

export interface ProjectSettings {
  enabled: boolean;
  updatedAt?: string;
  updatedBy?: ProjectChangeAuthor;
}

interface ProjectRecord {
  schema: typeof PROJECT_SCHEMA;
  enabled: boolean;
  updatedAt: string;
  updatedBy: ProjectChangeAuthor;
}

export interface ProjectStore {
  get(projectKey: string): Promise<ProjectSettings>;
  isEnabled(projectKey: string): Promise<boolean>;
  setEnabled(projectKey: string, enabled: boolean, meta: { by: ProjectChangeAuthor; at: string }): Promise<void>;
}

export const projectKey = (key: string): string => `project:${checkProjectKey(key)}`;

export function createProjectStore(kv: KeyValueStore): ProjectStore {
  async function get(key: string): Promise<ProjectSettings> {
    const record = await kv.get<ProjectRecord>(projectKey(key));
    if (record?.schema !== PROJECT_SCHEMA || typeof record.enabled !== 'boolean') return { enabled: false };
    return { enabled: record.enabled, updatedAt: record.updatedAt, updatedBy: record.updatedBy };
  }
  return {
    get,
    isEnabled: async (key) => (await get(key)).enabled,
    async setEnabled(key, enabled, { by, at }) {
      const record: ProjectRecord = {
        schema: PROJECT_SCHEMA,
        enabled,
        updatedAt: at,
        updatedBy: { accountId: by.accountId, displayName: by.displayName }
      };
      await kv.set(projectKey(key), record);
    }
  };
}
