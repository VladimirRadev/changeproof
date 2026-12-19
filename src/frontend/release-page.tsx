/**
 * "Release evidence" project page (UI Kit): pick a version, see the audit verdict of
 * every work item in it, seal the evidence into a fingerprinted pack, check drift
 * against a seal, and export the pack for the auditor.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  Code,
  DynamicTable,
  Heading,
  Inline,
  Link,
  List,
  ListItem,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  TextArea,
  useProductContext,
  xcss
} from '@forge/react';
import { makeInvoke } from '@forge/bridge';
import { CONTROL_IDS, type ChangeEvaluation, type ControlId, type ControlStatus, SUPPLEMENTARY_NOTE } from '../core/types';
import type { ProjectVersion } from '../jira/project';
import { createLatestGuard } from '../shared/latest';
import { emptyReleaseHint, NO_VERSIONS_HINT } from '../shared/onboarding';
import type { DriftView, ExportView, ReleaseDefs, ReleaseView } from '../shared/release-contract';
import type { SealMeta } from '../storage/seal-store';
import { ENABLE_HOW, formatLocal, NextStep, StatusLozenge, STATUS_STYLE, VerdictLozenge } from './components/controls';

const invoke = makeInvoke<ReleaseDefs>();

const CONTROL_NAMES: Record<ControlId, string> = {
  C1: 'Approval recorded',
  C2: 'Independent approver',
  C3: 'Approved before release',
  C4: 'No change after approval',
  C5: 'Risk assessment linked',
  C6: 'Test evidence',
  C7: 'Emergency change follow-up'
};

type Filter = 'all' | 'not-ready' | ControlId;

const tileStyle = xcss({
  backgroundColor: 'color.background.neutral',
  padding: 'space.200',
  borderRadius: 'radius.medium',
  minWidth: '180px'
});

const shortHash = (sha: string): string => `${sha.slice(0, 12)}…`;
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;
const truncate = (text: string, max = 70): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

function versionLabel(v: ProjectVersion): string {
  const state = v.archived ? 'archived' : v.released ? 'released' : 'unreleased';
  return `${v.name} · ${state}${v.releaseDate ? ` · ${v.releaseDate}` : ''}`;
}

const Tile = ({ label, value, detail }: { label: string; value: string; detail: string }) => (
  <Box xcss={tileStyle}>
    <Stack space="space.050">
      <Text size="small" color="color.text.subtle">
        {label}
      </Text>
      <Heading size="large">{value}</Heading>
      <Text size="small" color="color.text.subtlest">
        {detail}
      </Text>
    </Stack>
  </Box>
);

function failingIds(change: ChangeEvaluation): ControlId[] {
  return change.controls.filter((c) => c.status === 'FAIL' || c.status === 'WARN').map((c) => c.id);
}

function countFailing(changes: readonly ChangeEvaluation[], ids: readonly ControlId[]): number {
  return changes.filter((c) => c.controls.some((x) => ids.includes(x.id) && x.status === 'FAIL')).length;
}

const Summary = ({ view }: { view: ReleaseView }) => {
  const { release } = view;
  const tests = countFailing(release.changes, ['C6']);
  const risk = countFailing(release.changes, ['C5']);
  return (
    <Inline space="space.200" shouldWrap>
      <Tile
        label="Audit-ready"
        value={release.auditReadyPercent === null ? '–' : `${release.auditReadyPercent} %`}
        detail={`${release.auditReady} of ${release.total} changes`}
      />
      <Tile label="Segregation-of-duties violations" value={String(release.sodViolations)} detail="C2: approved by the implementer" />
      <Tile label="Edited after approval" value={String(release.editsAfterApproval)} detail="C4: summary, description or fix version" />
      <Tile label="Missing tests or risk" value={String(countFailing(release.changes, ['C5', 'C6']))} detail={`tests ${tests} · risk ${risk}`} />
      <Tile
        label="Code not reviewed by someone else"
        value={String(release.changes.filter((c) => c.codeReview?.status === 'FAIL').length)}
        detail={`C8, Teamwork Graph · ${SUPPLEMENTARY_NOTE}`}
      />
    </Inline>
  );
};

const ChangesTable = ({ changes }: { changes: readonly ChangeEvaluation[] }) => {
  const head = {
    cells: [
      { key: 'issue', content: 'Work item', isSortable: true },
      { key: 'assignee', content: 'Assignee', isSortable: true },
      { key: 'approver', content: 'Approver', isSortable: true },
      ...CONTROL_IDS.map((id) => ({ key: id, content: id })),
      { key: 'verdict', content: 'Verdict', isSortable: true }
    ]
  };
  const rows = changes.map((change) => ({
    key: change.issueKey,
    cells: [
      {
        key: change.issueKey,
        content: (
          <Stack space="space.0">
            <Link href={change.url} openNewTab>
              {change.issueKey}
            </Link>
            <Text size="small">{truncate(change.summary)}</Text>
          </Stack>
        )
      },
      { key: change.assignee?.displayName ?? '', content: change.assignee?.displayName ?? 'Unassigned' },
      { key: change.approval?.by?.displayName ?? '', content: change.approval?.by?.displayName ?? '—' },
      ...change.controls.map((control) => ({
        key: `${control.id}-${control.status}`,
        content: <StatusLozenge status={control.status} />
      })),
      { key: change.verdict, content: <VerdictLozenge ready={change.verdict === 'AUDIT_READY'} /> }
    ]
  }));
  return (
    <DynamicTable
      head={head}
      rows={rows}
      rowsPerPage={25}
      emptyView={<Text>No work items match this filter.</Text>}
    />
  );
};

const Gaps = ({ changes }: { changes: readonly ChangeEvaluation[] }) => {
  const withGaps = changes.filter((c) => failingIds(c).length > 0);
  if (withGaps.length === 0) return null;
  return (
    <Stack space="space.200">
      <Heading size="small">Gaps to close before the audit</Heading>
      {withGaps.map((change) => (
        <Stack key={change.issueKey} space="space.050">
          <Inline space="space.100" alignBlock="center">
            <Link href={change.url} openNewTab>
              {change.issueKey}
            </Link>
            <Text weight="bold">{truncate(change.summary, 90)}</Text>
          </Inline>
          <List type="unordered">
            {change.controls
              .filter((c) => c.status === 'FAIL' || c.status === 'WARN')
              .map((control) => (
                <ListItem key={control.id}>
                  <Stack space="space.050">
                    {/* The lozenge sits on the short title line so long evidence text can never squeeze it. */}
                    <Inline space="space.100" alignBlock="center">
                      <StatusLozenge status={control.status} />
                      <Text size="small" weight="medium">
                        {control.id} {control.title}
                      </Text>
                    </Inline>
                    <Text size="small">{control.evidence}</Text>
                    {control.findings.map((finding) => (
                      <Text key={finding} size="small" color="color.text.subtle">
                        {finding}
                      </Text>
                    ))}
                    {control.nextStep && <NextStep text={control.nextStep} />}
                  </Stack>
                </ListItem>
              ))}
          </List>
        </Stack>
      ))}
    </Stack>
  );
};

const statusName = (status: ControlStatus): string => STATUS_STYLE[status].label;
const verdictName = (v: string): string => (v === 'AUDIT_READY' ? 'Audit-ready' : 'Not audit-ready');

const hiddenLine = (count: number | undefined): string | null =>
  count
    ? `${count === 1 ? '1 sealed work item is' : `${count} sealed work items are`} hidden from you or no longer in this version; ` +
      'they are left out of this comparison.'
    : null;

const DriftResult = ({ report, timeZone }: { report: DriftView; timeZone?: string }) => {
  const sealed = `${formatLocal(report.seal.sealedAt, timeZone)} by ${report.seal.sealedBy.displayName}`;
  const baseline = `Baseline: the seal of ${sealed} (seal ${report.seal.sealId}).`;
  const hidden = hiddenLine(report.hiddenCount);
  if (!report.verified || !report.drift) {
    return (
      <SectionMessage appearance="error" title="The sealed pack failed its integrity check">
        <Text>
          {report.problem} Seal of {sealed}, fingerprint {shortHash(report.seal.sha256)}.
        </Text>
      </SectionMessage>
    );
  }
  const { drift } = report;
  const legacy = report.legacy
    ? ' This is a seal of the first app version: its fingerprint covers the evidence but not who sealed it and when.'
    : '';
  if (drift.identical) {
    return (
      <SectionMessage appearance="success" title="No drift since the seal">
        <Stack space="space.050">
          <Text>
            The current evidence is identical to the evidence sealed {sealed}. Evidence fingerprint{' '}
            <Code>{shortHash(report.currentSha256)}</Code>; seal fingerprint <Code>{shortHash(report.seal.sha256)}</Code>.{legacy}
          </Text>
          <Text size="small">{baseline}</Text>
          {hidden && <Text size="small">{hidden}</Text>}
        </Stack>
      </SectionMessage>
    );
  }
  const items: string[] = [];
  if (drift.added.length > 0) items.push(`Added to the version since the seal: ${drift.added.join(', ')}.`);
  if (drift.removed.length > 0) items.push(`Removed from the version since the seal: ${drift.removed.join(', ')}.`);
  for (const v of drift.verdictChanges) items.push(`${v.key}: ${verdictName(v.before)} → ${verdictName(v.after)}.`);
  for (const c of drift.controlChanges) {
    const why = c.timeBased ? ' Time-based: the follow-up window closed after sealing; the work item itself did not change.' : '';
    items.push(`${c.key} ${c.control} ${CONTROL_NAMES[c.control]}: ${statusName(c.before)} → ${statusName(c.after)}.${why}`);
  }
  if (drift.evidenceChanges.length > 0) items.push(`Evidence text changed, same verdicts: ${drift.evidenceChanges.join(', ')}.`);
  if (drift.policyChanged) items.push('The project policy changed since the seal.');
  for (const v of drift.versionChanges) items.push(`Version ${v.path} changed from ${String(v.before)} to ${String(v.after)}.`);
  return (
    <SectionMessage appearance="warning" title={`Drift since the seal of ${sealed}`}>
      <Stack space="space.100">
        <Text size="small">{baseline}</Text>
        {hidden && <Text size="small">{hidden}</Text>}
        <List type="unordered">
          {items.map((item) => (
            <ListItem key={item}>
              <Text>{item}</Text>
            </ListItem>
          ))}
        </List>
        <Text size="small">
          Evidence fingerprint at sealing <Code>{shortHash(report.sealedEvidenceSha256 ?? report.seal.sha256)}</Code>, now{' '}
          <Code>{shortHash(report.currentSha256)}</Code>. Seal again to record the new state; the old seal stays unchanged.{legacy}
        </Text>
      </Stack>
    </SectionMessage>
  );
};

const SealsTable = ({
  seals,
  timeZone,
  busy,
  onDrift,
  onExport
}: {
  seals: readonly SealMeta[];
  timeZone?: string;
  busy: boolean;
  onDrift: (sealId: string) => void;
  onExport: (sealId: string) => void;
}) => (
  <DynamicTable
    head={{
      cells: [
        { key: 'at', content: 'Sealed' },
        { key: 'by', content: 'Sealed by' },
        { key: 'sha', content: 'SHA-256' },
        { key: 'ready', content: 'Audit-ready' },
        { key: 'policy', content: 'Policy' },
        { key: 'actions', content: '' }
      ]
    }}
    rows={seals.map((seal) => ({
      key: seal.sealId,
      cells: [
        { key: 'at', content: formatLocal(seal.sealedAt, timeZone) },
        { key: 'by', content: seal.sealedBy.displayName },
        { key: 'sha', content: <Code>{shortHash(seal.sha256)}</Code> },
        { key: 'ready', content: `${seal.summary.auditReady} of ${seal.summary.total}` },
        { key: 'policy', content: seal.policySource === 'project' ? 'Project' : 'Default' },
        {
          key: 'actions',
          content: (
            <ButtonGroup>
              <Button spacing="compact" isDisabled={busy} onClick={() => onDrift(seal.sealId)}>
                Check drift
              </Button>
              <Button spacing="compact" isDisabled={busy} onClick={() => onExport(seal.sealId)}>
                Export
              </Button>
            </ButtonGroup>
          )
        }
      ]
    }))}
    emptyView={<Text>No seals yet. Seal the evidence pack to freeze what an auditor will see.</Text>}
  />
);

/**
 * The export as copyable text. UI Kit cannot write to the clipboard, and the Preview
 * FileCard download did not start a browser download on Jira Cloud in our tests
 * (28 Nov 2026), so each format sits in a read-only text area: click, Ctrl+A, Ctrl+C.
 */
const ExportText = ({ id, text }: { id: string; text: string }) => (
  <TextArea id={id} value={text} isReadOnly isMonospaced minimumRows={16} maxHeight="420px" resize="vertical" spellCheck={false} />
);

const ExportModal = ({ files, onClose }: { files: ExportView; onClose: () => void }) => {
  const title = files.source === 'sealed' ? 'Export sealed evidence pack' : 'Export current evidence (not sealed)';
  const hidden = files.hiddenCount;
  return (
    <Modal onClose={onClose} width="x-large">
      <ModalHeader>
        <ModalTitle>{title}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <Stack space="space.200">
          {hidden > 0 && (
            <SectionMessage
              appearance="warning"
              title={`${hidden === 1 ? '1 sealed work item is' : `${hidden} sealed work items are`} hidden from you or no longer in this version`}
            >
              <Text>
                Your own Jira search of this version does not return them, so this export leaves them out. Its SHA-256 is therefore not the seal fingerprint; ask
                someone who can see every work item of the release for the complete sealed pack.
              </Text>
            </SectionMessage>
          )}
          <Text>
            Copy a format into your working papers: click in the box, press Ctrl+A (Cmd+A), then Ctrl+C (Cmd+C). Save the JSON
            as <Code>{files.baseName}.json</Code>; running <Code>sha256sum</Code> on it prints <Code>{files.sha256}</Code>, the
            fingerprint of this pack.
          </Text>
          <Tabs id="export-format">
            <TabList>
              <Tab>Markdown report</Tab>
              <Tab>CSV table</Tab>
              <Tab>JSON (fingerprinted)</Tab>
            </TabList>
            <TabPanel>
              <ExportText id="export-markdown" text={files.markdown} />
            </TabPanel>
            <TabPanel>
              <ExportText id="export-csv" text={files.csv} />
            </TabPanel>
            <TabPanel>
              <ExportText id="export-json" text={files.json} />
            </TabPanel>
          </Tabs>
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="primary" onClick={onClose}>
          Close
        </Button>
      </ModalFooter>
    </Modal>
  );
};

const App = () => {
  const context = useProductContext();
  const timeZone = context?.timezone as string | undefined;
  const [versions, setVersions] = useState<ProjectVersion[] | null>(null);
  const [versionId, setVersionId] = useState<string | null>(null);
  const [view, setView] = useState<ReleaseView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<'seal' | 'drift' | 'export' | 'enable' | null>(null);
  const [drift, setDrift] = useState<DriftView | null>(null);
  const [files, setFiles] = useState<ExportView | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [notice, setNotice] = useState<string | null>(null);
  const [baselineId, setBaselineId] = useState<string | null>(null);
  // Every answer belongs to one request; only the newest one may change the page (finding 17).
  const guard = useRef(createLatestGuard()).current;

  // The baseline is the seal drift and export compare with: the newest one unless the person picks another.
  useEffect(() => {
    const seals = view?.seals ?? [];
    if (!seals.some((s) => s.sealId === baselineId)) setBaselineId(seals[0]?.sealId ?? null);
  }, [view, baselineId]);

  useEffect(() => {
    if (!context) return;
    invoke('listVersions')
      .then((response) => {
        if (!response.ok) return setError(response.error);
        setVersions(response.versions);
        const first = response.versions.find((v) => !v.archived) ?? response.versions[0];
        if (first) setVersionId(first.id);
      })
      .catch(() => setError('ChangeProof could not reach its backend. Reload the page.'));
  }, [context]);

  const load = useCallback(() => {
    if (!versionId) return;
    const isCurrent = guard.begin();
    setLoading(true);
    // An action still running for the previous view is dropped by the guard, so it is no longer busy.
    setBusy(null);
    setError(null);
    setDrift(null);
    setFiles(null);
    setNotice(null);
    setView((current) => (current?.version.id === versionId ? current : null));
    invoke('getRelease', { versionId })
      .then((response) => {
        if (!isCurrent()) return;
        if (response.ok) setView(response.view);
        else setError(response.error);
      })
      .catch(() => isCurrent() && setError('ChangeProof could not reach its backend. Try Refresh.'))
      .finally(() => isCurrent() && setLoading(false));
  }, [versionId, guard]);

  useEffect(() => {
    load();
  }, [load]);

  const seal = () => {
    if (!versionId) return;
    setBusy('seal');
    setDrift(null);
    guarded(invoke('sealRelease', { versionId }))
      .then((response) => {
        if (!response.ok) return setError(response.error);
        setView(response.view);
        // Drift and export now compare with the seal just made.
        setBaselineId(response.seal.sealId);
        setNotice(
          `Sealed by ${response.seal.sealedBy.displayName} at ${formatLocal(response.seal.sealedAt, timeZone)}. ` +
            `SHA-256 ${response.seal.sha256}.`
        );
      })
      .catch(() => setError('Sealing failed. Try again.'))
      .finally(() => setBusy(null));
  };

  /**
   * An action answer counts only while the page still shows the version it was asked for and
   * no newer release read started; otherwise it is dropped (a never-settling promise).
   */
  const guarded = <T,>(request: Promise<T>): Promise<T> => {
    const isCurrent = guard.begin();
    return request.then((value) => (isCurrent() ? value : new Promise<T>(() => undefined)));
  };

  const enable = () => {
    if (!versionId) return;
    setBusy('enable');
    guarded(invoke('enableProject', { versionId }))
      .then((response) => (response.ok ? setView(response.view) : setError(response.error)))
      .catch(() => setError('Enabling failed. Try again.'))
      .finally(() => setBusy(null));
  };

  const checkDrift = (sealId?: string) => {
    if (!versionId) return;
    setBusy('drift');
    setNotice(null);
    guarded(invoke('checkDrift', { versionId, ...(sealId ? { sealId } : {}) }))
      .then((response) => (response.ok ? setDrift(response.report) : setError(response.error)))
      .catch(() => setError('The drift check failed. Try again.'))
      .finally(() => setBusy(null));
  };

  const exportPack = (sealId?: string) => {
    if (!versionId) return;
    setBusy('export');
    guarded(invoke('exportPack', { versionId, ...(sealId ? { sealId } : {}) }))
      .then((response) => (response.ok ? setFiles(response.files) : setError(response.error)))
      .catch(() => setError('The export failed. Try again.'))
      .finally(() => setBusy(null));
  };

  const filtered = useMemo(() => {
    const changes = view?.release.changes ?? [];
    if (filter === 'all') return changes;
    if (filter === 'not-ready') return changes.filter((c) => c.verdict !== 'AUDIT_READY');
    return changes.filter((c) => failingIds(c).includes(filter));
  }, [view, filter]);

  const versionOptions = (versions ?? []).map((v) => ({ label: versionLabel(v), value: v.id }));
  const filterOptions = [
    { label: 'All work items', value: 'all' },
    { label: 'Not audit-ready', value: 'not-ready' },
    ...CONTROL_IDS.map((id) => ({ label: `Failing or warning: ${id} ${CONTROL_NAMES[id]}`, value: id }))
  ];
  const baseline = view?.seals.find((s) => s.sealId === baselineId) ?? view?.seals[0];
  const sealOptions = (view?.seals ?? []).map((s) => ({
    label: `${formatLocal(s.sealedAt, timeZone)} · ${s.sealedBy.displayName} · ${shortHash(s.sha256)}`,
    value: s.sealId
  }));
  const pickAndRun = (run: (sealId: string) => void) => (sealId: string) => {
    setBaselineId(sealId);
    run(sealId);
  };

  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Text color="color.text.subtle">
          Audit evidence for every work item of a version, rebuilt from its Jira history: who approved, when, whether it was tested,
          risk-assessed and left unchanged after sign-off.
        </Text>
        <Inline space="space.150" alignBlock="center" shouldWrap>
          <Box xcss={xcss({ width: '320px' })}>
            <Select
              inputId="version"
              placeholder={versions ? 'Choose a version' : 'Loading versions…'}
              isLoading={!versions}
              options={versionOptions}
              value={versionOptions.find((o) => o.value === versionId) ?? null}
              onChange={(option: { value: string } | null) => {
                if (option) {
                  setVersionId(option.value);
                  setFilter('all');
                }
              }}
            />
          </Box>
          <Button onClick={load} isDisabled={!versionId || loading}>
            Refresh
          </Button>
          {loading && <Spinner size="small" label="Evaluating" />}
        </Inline>
      </Stack>

      {versions && versions.length === 0 && (
        <SectionMessage appearance="information" title="This project has no versions yet">
          <Text>{NO_VERSIONS_HINT}</Text>
        </SectionMessage>
      )}
      {error && (
        <SectionMessage appearance="error" title="ChangeProof could not complete this">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {notice && (
        <SectionMessage appearance="success" title="Evidence pack sealed">
          <Text>{notice}</Text>
        </SectionMessage>
      )}

      {view && (
        <Stack space="space.300">
          {!view.enabled && (
            <SectionMessage appearance="information" title="ChangeProof is not enabled for this project">
              <Stack space="space.100">
                <Text>
                  Work items of this project do not show their audit verdict yet. This page still evaluates releases on request.
                </Text>
                {view.canSeal ? (
                  <Inline>
                    <Button appearance="primary" onClick={enable} isDisabled={busy !== null || loading}>
                      {busy === 'enable' ? 'Enabling…' : 'Enable ChangeProof'}
                    </Button>
                  </Inline>
                ) : (
                  <Text size="small">{ENABLE_HOW}</Text>
                )}
              </Stack>
            </SectionMessage>
          )}
          {view.hiddenCount !== null && view.hiddenCount > 0 && (
            <SectionMessage appearance="information">
              <Text>
                {view.hiddenCount === 1 ? '1 work item in this version is' : `${view.hiddenCount} work items in this version are`} hidden
                from you: Jira does not let you see them, so ChangeProof does not evaluate them here. The numbers below cover only
                the work items you can see.
              </Text>
            </SectionMessage>
          )}
          {(() => {
            const hint = emptyReleaseHint(view.version.name, view.release.total, view.hiddenCount ?? 0);
            return hint ? (
              <SectionMessage appearance="information" title={hint.title}>
                <List type="ordered">
                  {hint.steps.map((step) => (
                    <ListItem key={step}>
                      <Text>{step}</Text>
                    </ListItem>
                  ))}
                </List>
              </SectionMessage>
            ) : null;
          })()}
          <Summary view={view} />
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Button appearance="primary" onClick={seal} isDisabled={!view.canSeal || busy !== null || loading}>
              {busy === 'seal' ? 'Sealing…' : 'Seal evidence pack'}
            </Button>
            <Button onClick={() => exportPack()} isDisabled={busy !== null || loading}>
              {busy === 'export' ? 'Preparing…' : 'Export current evidence'}
            </Button>
          </Inline>
          {baseline && (
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Text size="small" weight="medium">
                Baseline seal
              </Text>
              <Box xcss={xcss({ width: '380px' })}>
                <Select
                  inputId="baseline"
                  options={sealOptions}
                  value={sealOptions.find((o) => o.value === baseline.sealId) ?? null}
                  onChange={(option: { value: string } | null) => option && setBaselineId(option.value)}
                />
              </Box>
              <Button onClick={() => checkDrift(baseline.sealId)} isDisabled={busy !== null || loading}>
                {busy === 'drift' ? 'Checking…' : 'Check drift'}
              </Button>
              <Button onClick={() => exportPack(baseline.sealId)} isDisabled={busy !== null || loading}>
                Export this seal
              </Button>
              <Text size="small" color="color.text.subtle">
                Sealed {formatLocal(baseline.sealedAt, timeZone)} by {baseline.sealedBy.displayName}
              </Text>
            </Inline>
          )}
          {!view.canSeal && (
            <Text size="small" color="color.text.subtle">
              Only project administrators and Jira administrators can seal. You can view, check drift and export.
            </Text>
          )}
          {drift && <DriftResult report={drift} timeZone={timeZone} />}

          <Stack space="space.150">
            <Inline spread="space-between" alignBlock="center" shouldWrap>
              <Heading size="small">
                Work items in {view.version.name} ({filtered.length} of {view.release.total})
              </Heading>
              <Box xcss={xcss({ width: '360px' })}>
                <Select
                  inputId="filter"
                  options={filterOptions}
                  value={filterOptions.find((o) => o.value === filter)}
                  onChange={(option: { value: Filter } | null) => setFilter(option?.value ?? 'all')}
                />
              </Box>
            </Inline>
            <ChangesTable changes={filtered} />
          </Stack>

          <Gaps changes={filtered} />

          <Stack space="space.150">
            <Heading size="small">Sealed evidence packs</Heading>
            <SealsTable
              seals={view.seals}
              timeZone={timeZone}
              busy={busy !== null}
              onDrift={pickAndRun(checkDrift)}
              onExport={pickAndRun(exportPack)}
            />
          </Stack>

          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Lozenge>{view.policySource === 'project' ? 'Project policy' : 'Default policy'}</Lozenge>
            <Text size="small" color="color.text.subtlest">
              Evaluated {view.release.total} work items in {seconds(view.elapsedMs)} at {formatLocal(view.evaluatedAt, timeZone)}.
              Fingerprint of the current evidence <Code>{shortHash(view.sha256)}</Code>. Times in the evidence are UTC; a release
              date ends at midnight {view.releaseTimeZone} (policy time zone, change it in Space settings → Apps → ChangeProof).
            </Text>
          </Inline>
        </Stack>
      )}

      <ModalTransition>{files && <ExportModal files={files} onClose={() => setFiles(null)} />}</ModalTransition>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
