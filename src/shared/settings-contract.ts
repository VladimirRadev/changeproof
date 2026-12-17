/** Types shared by the project settings page and its resolver. Types only. */
import type { Policy } from '../core/policy';
import type { PolicyErrors } from '../core/policy-input';
import type { PolicySource } from './panel-contract';

export interface SettingsView {
  projectKey: string;
  policy: Policy;
  defaults: Policy;
  source: PolicySource;
  updatedAt?: string;
  updatedBy?: { accountId: string; displayName: string };
  /** True when the viewer may change the policy (ADMINISTER_PROJECTS). */
  canEdit: boolean;
  /** Whether ChangeProof is enabled for the project (off until an administrator enables it). */
  enabled: boolean;
  /** Who last switched it on or off, and when. */
  enabledChange?: { at: string; by: { accountId: string; displayName: string } };
}

export type SettingsResponse = { ok: true; view: SettingsView } | { ok: false; error: string };
export type SaveSettingsResponse = SettingsResponse | { ok: false; error: string; errors: PolicyErrors };

/** What the form sends: every field as typed (lists as comma-separated text). */
export type PolicyForm = Partial<Record<keyof Policy, string | boolean | number | string[]>>;

/** Step 1 of "Create sample release": the new version and what each work item call needs. */
export type SamplePrepareResponse =
  | { ok: true; versionId: string; versionName: string; issueTypeId: string; total: number }
  | { ok: false; error: string };

/** Step 2, once per sample work item: its key, or why it failed (with the key when it was created). */
export type SampleItemResponse = { ok: true; key: string } | { ok: false; error: string; key?: string };

export interface SampleItemRequest {
  versionId: string;
  issueTypeId: string;
  index: number;
}

export type SettingsDefs = {
  getSettings: () => SettingsResponse;
  saveSettings: (args: { policy: PolicyForm }) => SaveSettingsResponse;
  resetSettings: () => SettingsResponse;
  setEnabled: (args: { enabled: boolean }) => SettingsResponse;
  prepareSampleRelease: () => SamplePrepareResponse;
  createSampleItem: (args: SampleItemRequest) => SampleItemResponse;
};
