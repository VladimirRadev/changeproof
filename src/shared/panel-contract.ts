/**
 * Types shared by the issue panel frontend and its resolver. Types only: importing
 * this file must never pull backend or frontend modules into the other side.
 */
import type { ChangeEvaluation } from '../core/types';

export type PolicySource = 'default' | 'project';

export type PanelResponse =
  | { ok: true; evaluation: ChangeEvaluation; policySource: PolicySource }
  | { ok: false; error: string };

export type PanelDefs = {
  getChangeEvidence: (args: { siteUrl?: string }) => PanelResponse;
};
