import { useEffect, useRef, useState } from 'react';
import type { AccountApi, AccountTypeDisplay, Diagnostic } from '../../account-api';
import { engineNamesOf, prune, same, type EngineNames, type Presentation } from '../../lib/presentation-doc';
import { presentationDiagnostics } from '../../lib/presentation-diagnostics';
import { describePublishFailure } from './publish-failure';

interface State {
  display?: AccountTypeDisplay; names?: EngineNames; diagnostics: Diagnostic[]; pending: boolean; failure?: string; current: boolean;
}

/** Describes the presentation against the configuration shortly after either changes. */
export function useDescribe(
  api: AccountApi, configuration: Record<string, unknown> | undefined, presentation: Presentation | undefined, delay = 400,
): State {
  const [state, setState] = useState<State>({ diagnostics: [], pending: false, current: true });
  const inputs = useRef<{ configuration?: Record<string, unknown>; presentation?: Presentation }>({});
  const request = useRef(0);
  if (!same(inputs.current.configuration, configuration) || !same(inputs.current.presentation, presentation)) {
    inputs.current = { configuration, presentation };
  }
  const stable = inputs.current;

  useEffect(() => {
    const { configuration: config, presentation: doc } = stable;
    if (!config) return;
    const id = ++request.current;
    const live = () => id === request.current;
    setState(previous => ({ ...previous, pending: true }));
    const timer = setTimeout(() => {
      const sent = doc && prune(doc);
      api.describeType(config, sent).then(({ descriptor, display }) => {
        if (live()) setState({ display, names: engineNamesOf(descriptor, display), diagnostics: [], pending: false, current: true });
      }, async failure => {
        if (!live()) return;
        const failed = describePublishFailure(failure);
        const diagnostics = presentationDiagnostics(failed.diagnostics);
        setState(previous => ({
          ...previous, diagnostics, pending: false, current: false,
          failure: failed.diagnostics.length ? undefined : failed.message,
        }));
        if (!sent) return;
        try {
          const bare = await api.describeType(config);
          if (live()) setState(previous => ({ ...previous, names: engineNamesOf(bare.descriptor, bare.display) }));
        } catch { /* the names stay as they were */ }
      });
    }, delay);
    return () => clearTimeout(timer);
  }, [api, stable, delay]);

  return state;
}
