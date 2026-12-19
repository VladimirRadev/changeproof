/**
 * ChangeProof project settings page (UI Kit): edit every rule of the project policy.
 * Lists are typed as comma-separated names. Only project administrators can save, and
 * only they see "Create sample release".
 */
import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ErrorMessage,
  Heading,
  HelperMessage,
  Inline,
  Label,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  Textfield,
  Toggle,
  useProductContext,
  xcss
} from '@forge/react';
import { makeInvoke } from '@forge/bridge';
import type { Policy } from '../core/policy';
import type { PolicyErrors } from '../core/policy-input';
import { mapLimit } from '../jira/fetch';
import type { PolicyForm, SettingsDefs, SettingsView } from '../shared/settings-contract';
import { formatLocal } from './components/controls';

const invoke = makeInvoke<SettingsDefs>();

/** Sample work items created at the same time; each is one resolver call of a few seconds. */
const SAMPLE_PARALLEL = 4;
const SAMPLE_ROLES =
  "In the sample, the ChangeProof app account plays the engineer (it is assigned the work and moves it through the workflow) and you play the approver (your account writes the approval comments), except in the self-approval cases, where you also do the engineer's part.";

type Notice = { kind: 'information' | 'success' | 'warning' | 'error'; text: string; running?: boolean };

type TextField = Exclude<keyof Policy, 'reworkRevokesApproval'>;
type FormState = Record<TextField, string> & { reworkRevokesApproval: boolean };

interface FieldSpec {
  field: TextField;
  label: string;
  help: string;
}

const SECTIONS: { title: string; fields: FieldSpec[] }[] = [
  {
    title: 'C1 Approval recorded',
    fields: [
      { field: 'approvalStatuses', label: 'Approval statuses', help: 'Moving a work item into one of these statuses records an approval.' },
      { field: 'approvalCommentPrefixes', label: 'Approval comment prefixes', help: 'A comment whose first line (outside quoted text) starts with one of these as a statement, not a question, records an approval.' },
      { field: 'approvalCommentKeywords', label: 'Approval comment keywords', help: 'A comment with one of these commands alone on a line (outside quoted text) records an approval.' }
    ]
  },
  {
    title: 'C2 Independent approver',
    fields: [
      {
        field: 'implementationStatuses',
        label: 'Implementation statuses',
        help: 'Whoever moves a work item into one of these statuses implemented it and cannot approve it.'
      }
    ]
  },
  {
    title: 'C3 Approved before release',
    fields: [
      {
        field: 'releaseTimeZone',
        label: 'Release time zone',
        help: 'IANA time zone in which a release date ends, e.g. UTC or Europe/Berlin. An approval counts until the end of that day.'
      }
    ]
  },
  {
    title: 'C4 No change after approval',
    fields: [
      { field: 'frozenFields', label: 'Frozen fields', help: 'Edits to these fields after the approval fail the control (field names as Jira shows them in History).' }
    ]
  },
  {
    title: 'C5 Risk assessment linked',
    fields: [
      {
        field: 'riskSpaceKey',
        label: 'Risk space key',
        help: 'A web link or description link to a Confluence page of this site counts. Enter a space key (e.g. PAYRISK) to count only pages of that space; empty means any space.'
      },
      { field: 'riskIssueTypes', label: 'Risk issue types', help: 'A linked work item of one of these types counts as the risk assessment.' },
      { field: 'standardChangeLabel', label: 'Standard change label', help: 'Pre-approved standard changes carry this label and need no risk assessment. Empty turns this off.' }
    ]
  },
  {
    title: 'C6 Test evidence',
    fields: [
      { field: 'testKeyword', label: 'Test keyword', help: 'One word. Link types, linked work item types and attachment names with a word starting with it count as tests.' },
      { field: 'testedLabel', label: 'Tested label', help: 'This label on the work item counts as test evidence. Empty turns this off.' }
    ]
  },
  {
    title: 'C7 Emergency change follow-up',
    fields: [
      { field: 'emergencyLabel', label: 'Emergency change label', help: 'Emergency changes may ship first and be approved afterwards. Empty turns this off.' },
      { field: 'emergencyFollowUpDays', label: 'Follow-up days', help: 'The approval must come at most this many days after the first move to Done (0 to 90).' }
    ]
  },
  {
    title: 'Fallback',
    fields: [{ field: 'doneStatuses', label: 'Done statuses', help: 'Used only when Jira gives no status category for a status.' }]
  }
];

function toForm(policy: Policy): FormState {
  const entries = Object.entries(policy).map(([key, value]) => [
    key,
    Array.isArray(value) ? value.join(', ') : typeof value === 'boolean' ? value : String(value)
  ]);
  return Object.fromEntries(entries) as FormState;
}

const sectionStyle = xcss({ maxWidth: '720px' });

const App = () => {
  const context = useProductContext();
  const timeZone = context?.timezone as string | undefined;
  const [view, setView] = useState<SettingsView | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [errors, setErrors] = useState<PolicyErrors>({});
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [sample, setSample] = useState<Notice | null>(null);

  const apply = useCallback((next: SettingsView) => {
    setView(next);
    setForm(toForm(next.policy));
    setErrors({});
  }, []);

  useEffect(() => {
    if (!context) return;
    invoke('getSettings')
      .then((response) => (response.ok ? apply(response.view) : setMessage({ kind: 'error', text: response.error })))
      .catch(() => setMessage({ kind: 'error', text: 'ChangeProof could not reach its backend. Reload the page.' }));
  }, [context, apply]);

  const save = () => {
    if (!form) return;
    setSaving(true);
    setMessage(null);
    invoke('saveSettings', { policy: form as PolicyForm })
      .then((response) => {
        if (response.ok) {
          apply(response.view);
          setMessage({ kind: 'success', text: 'Policy saved. The issue panel and the release page use it from now on.' });
        } else {
          setErrors('errors' in response ? response.errors : {});
          setMessage({ kind: 'error', text: response.error });
        }
      })
      .catch(() => setMessage({ kind: 'error', text: 'Saving failed. Try again.' }))
      .finally(() => setSaving(false));
  };

  const toggleEnabled = () => {
    if (!view) return;
    setSaving(true);
    setMessage(null);
    invoke('setEnabled', { enabled: !view.enabled })
      .then((response) => {
        if (!response.ok) return setMessage({ kind: 'error', text: response.error });
        setView(response.view);
        setMessage({
          kind: 'success',
          text: response.view.enabled
            ? 'ChangeProof is enabled: every work item of this project shows its audit verdict.'
            : 'ChangeProof is disabled: work items show a short note instead of a verdict.'
        });
      })
      .catch(() => setMessage({ kind: 'error', text: 'Changing the switch failed. Try again.' }))
      .finally(() => setSaving(false));
  };

  const createSample = async () => {
    setSample({ kind: 'information', text: 'Creating the sample version…', running: true });
    try {
      const prepared = await invoke('prepareSampleRelease');
      if (!prepared.ok) return setSample({ kind: 'error', text: prepared.error });
      const { versionId, versionName, issueTypeId, total } = prepared;
      const keys: string[] = [];
      const failures: string[] = [];
      await mapLimit([...Array(total).keys()], SAMPLE_PARALLEL, async (index) => {
        const result = await invoke('createSampleItem', { versionId, issueTypeId, index }).catch(() => ({
          ok: false as const,
          error: `Sample work item ${index + 1} got no answer from ChangeProof.`
        }));
        if (result.ok) keys.push(result.key);
        else failures.push(result.error);
        setSample({ kind: 'information', text: `Creating ${versionName}: ${keys.length + failures.length} of ${total} work items done…`, running: true });
      });
      keys.sort((a, b) => Number(a.split('-')[1]) - Number(b.split('-')[1]));
      const list = keys.length > 0 ? ` (${keys.join(', ')})` : '';
      setSample(
        failures.length === 0
          ? {
              kind: 'success',
              text: `${versionName} is ready: ${total} work items${list}. Open the space tab Release evidence and pick ${versionName}. If the space has no Release evidence tab yet, use + at the end of the tab row → Apps → Release evidence → Add to navigation (it may sit under "N more tabs"); each work item also shows its verdict in its Audit evidence panel.`
            }
          : {
              kind: 'warning',
              text: `${versionName}: ${keys.length} of ${total} work items were created completely${list}. ${failures.join(' ')} Press the button again for a new, complete sample; this one stays as it is.`
            }
      );
      const refreshed = await invoke('getSettings');
      if (refreshed.ok) setView(refreshed.view);
    } catch {
      setSample({ kind: 'error', text: 'ChangeProof could not reach its backend. Reload the page and check the version list before trying again.' });
    }
  };

  const reset = () => {
    setSaving(true);
    setMessage(null);
    invoke('resetSettings')
      .then((response) => {
        if (!response.ok) return setMessage({ kind: 'error', text: response.error });
        apply(response.view);
        setMessage({ kind: 'success', text: 'The project uses the default policy again.' });
      })
      .catch(() => setMessage({ kind: 'error', text: 'Reset failed. Try again.' }))
      .finally(() => setSaving(false));
  };

  if (!view || !form) {
    return message ? (
      <SectionMessage appearance="error" title="ChangeProof settings are not available">
        <Text>{message.text}</Text>
      </SectionMessage>
    ) : (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" label="Loading" />
        <Text>Loading the ChangeProof policy…</Text>
      </Inline>
    );
  }

  const readOnly = !view.canEdit;
  const update = (field: TextField, value: string) => setForm({ ...form, [field]: value });

  return (
    <Box xcss={sectionStyle}>
      <Stack space="space.300">
        <Stack space="space.100">
          <Text>
            These rules decide how ChangeProof reads approvals, tests, risk assessments and emergency changes from the Jira history
            of this project. Separate several names with commas.
          </Text>
          <Text size="small" color="color.text.subtle">
            {view.source === 'project' && view.updatedAt
              ? `Project policy, last saved ${formatLocal(view.updatedAt, timeZone)} by ${view.updatedBy?.displayName ?? 'unknown'}.`
              : 'This project uses the default policy.'}
          </Text>
        </Stack>
        <Stack space="space.050">
          <Inline space="space.100" alignBlock="center">
            <Toggle id="enabled" isChecked={view.enabled} isDisabled={readOnly || saving} onChange={toggleEnabled} />
            <Label labelFor="enabled">Enable ChangeProof for this project</Label>
          </Inline>
          <Text size="small" color="color.text.subtle">
            {view.enabled
              ? 'On: every work item shows its audit verdict in the "Audit evidence" panel.'
              : 'Off (the default): work items show a short note and nothing is evaluated. The release page works either way.'}
            {view.enabledChange
              ? ` Last switched ${formatLocal(view.enabledChange.at, timeZone)} by ${view.enabledChange.by.displayName}.`
              : ''}
          </Text>
        </Stack>
        {!readOnly && (
          <Stack space="space.100">
            <Heading size="small">Sample release</Heading>
            <Text>
              Create sample release adds a version "Sample 2.4" and 12 payments work items to this project and gives them real Jira
              history through the Jira REST API: assignments, moves through the workflow, approval comments and one edit after
              approval. ChangeProof then judges them like any other work items. It also enables ChangeProof for this project.
            </Text>
            <Text>{SAMPLE_ROLES}</Text>
            <Inline>
              <Button onClick={createSample} isDisabled={saving || sample?.running === true}>
                {sample?.running ? 'Creating sample release…' : 'Create sample release'}
              </Button>
            </Inline>
            {sample && (
              <SectionMessage appearance={sample.kind}>
                <Text>{sample.text}</Text>
              </SectionMessage>
            )}
          </Stack>
        )}
        {readOnly && (
          <SectionMessage appearance="information" title="Read only">
            <Text>Only project administrators can change the ChangeProof policy.</Text>
          </SectionMessage>
        )}
        {message && (
          <SectionMessage appearance={message.kind === 'success' ? 'success' : 'error'}>
            <Text>{message.text}</Text>
          </SectionMessage>
        )}
        {SECTIONS.map((section) => (
          <Stack key={section.title} space="space.150">
            <Heading size="small">{section.title}</Heading>
            {section.fields.map(({ field, label, help }) => (
              <Stack key={field} space="space.050">
                <Label labelFor={field}>{label}</Label>
                <Textfield
                  id={field}
                  name={field}
                  value={form[field]}
                  isDisabled={readOnly || saving}
                  isInvalid={Boolean(errors[field])}
                  onChange={(event) => update(field, String(event.target.value ?? ''))}
                />
                {errors[field] ? <ErrorMessage>{errors[field]}</ErrorMessage> : <HelperMessage>{help}</HelperMessage>}
              </Stack>
            ))}
            {section.title.startsWith('C2') && (
              <Stack space="space.050">
                <Inline space="space.100" alignBlock="center">
                  <Toggle
                    id="reworkRevokesApproval"
                    isChecked={form.reworkRevokesApproval}
                    isDisabled={readOnly || saving}
                    onChange={() => setForm({ ...form, reworkRevokesApproval: !form.reworkRevokesApproval })}
                  />
                  <Label labelFor="reworkRevokesApproval">Moving back into an implementation status revokes the approval</Label>
                </Inline>
                {errors.reworkRevokesApproval && <ErrorMessage>{errors.reworkRevokesApproval}</ErrorMessage>}
              </Stack>
            )}
          </Stack>
        ))}
        {errors.form && <ErrorMessage>{errors.form}</ErrorMessage>}
        <Inline space="space.100">
          <Button appearance="primary" onClick={save} isDisabled={readOnly || saving}>
            {saving ? 'Saving…' : 'Save policy'}
          </Button>
          <Button onClick={reset} isDisabled={readOnly || saving || view.source === 'default'}>
            Reset to defaults
          </Button>
        </Inline>
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
