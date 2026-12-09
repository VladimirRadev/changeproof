/**
 * Types shared by the issue panel frontend and its resolver. Types only: importing
 * this file must never pull backend or frontend modules into the other side.
 */
import type { ChangeEvaluation } from '../core/types';

export type PolicySource = 'default' | 'project';

export type PanelResponse =
  | { ok: true; enabled: true; evaluation: ChangeEvaluation; policySource: PolicySource }
  /** ChangeProof is switched off for this project: nothing was evaluated. canEnable: the viewer may switch it on. */
  | { ok: true; enabled: false; canEnable: boolean }
  | { ok: false; error: string };

export type PanelDefs = {
  getChangeEvidence: () => PanelResponse;
  /** Switches ChangeProof on for the work item's project (project or Jira administrators), then evaluates it. */
  enableProject: () => PanelResponse;
};
