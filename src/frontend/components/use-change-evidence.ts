/** Loads the evaluation of the work item in view through the issue resolver. */
import { useCallback, useEffect, useState } from 'react';
import { useProductContext } from '@forge/react';
import { makeInvoke } from '@forge/bridge';
import type { PanelDefs, PanelResponse } from '../../shared/panel-contract';

const invoke = makeInvoke<PanelDefs>();

export function useChangeEvidence() {
  const context = useProductContext();
  const [response, setResponse] = useState<PanelResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    if (!context) return;
    setLoading(true);
    invoke('getChangeEvidence', { siteUrl: context.siteUrl })
      .then(setResponse)
      .catch(() => setResponse({ ok: false, error: 'ChangeProof could not reach its backend. Try Refresh.' }))
      .finally(() => setLoading(false));
  }, [context]);

  useEffect(() => {
    load();
  }, [load]);

  return { response, loading, load, timeZone: context?.timezone as string | undefined };
}
