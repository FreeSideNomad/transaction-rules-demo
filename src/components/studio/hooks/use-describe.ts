import { useEffect, useRef, useState } from 'react';
import { AccountHttpError, type AccountApi, type AccountTypeDisplay, type Diagnostic } from '../../../account-api';
import { draftNames, engineNamesOf, prune, same, type EngineNames, type Presentation } from '../../../lib/presentation-doc';
import { splitDiagnostics } from '../../../lib/presentation-diagnostics';
import { describePublishFailure } from '../../../lib/publish-failure';

interface State {
  display?: AccountTypeDisplay; names?: EngineNames; diagnostics: Diagnostic[]; pending: boolean; failure?: string; current: boolean;
}

/** Describes the presentation against the configuration shortly after either changes. */
export function useDescribe(
  api: AccountApi, configuration: Record<string, unknown> | undefined, presentation: Presentation | undefined, delay = 400,
): State {
  const [state, setState] = useState<State>({ diagnostics: [], pending: false, current: true });
  const [stable, setStable] = useState({ configuration, presentation });
  const request = useRef(0);
  // Inputs are rebuilt on every render, so only a real change starts a new request.
  useEffect(() => {
    setStable(previous => same(previous.configuration, configuration) && same(previous.presentation, presentation)
      ? previous : { configuration, presentation });
  }, [configuration, presentation]);

  useEffect(() => {
    const { configuration: config, presentation: doc } = stable;
    const id = ++request.current;
    if (!config) { setState(previous => ({ ...previous, pending: false, current: false })); return; }
    const live = () => id === request.current;
    setState(previous => ({ ...previous, pending: true }));
    const timer = setTimeout(() => {
      const sent = doc && prune(doc);
      api.describeType(config, sent).then(({ descriptor, display }) => {
        if (live()) setState({ display, names: engineNamesOf(descriptor, display), diagnostics: [], pending: false, current: true });
      }, async failure => {
        if (!live()) return;
        const failed = describePublishFailure(failure);
        const diagnostics = splitDiagnostics(failure instanceof AccountHttpError ? failure.code : undefined, failed.diagnostics).presentation;
        setState(previous => ({
          ...previous, diagnostics, pending: false, current: false, names: draftNames(config),
          failure: diagnostics.length ? undefined
            : failed.message || 'The configuration has problems; validate it to see them.',
        }));
        if (!sent) return;
        try {
          const bare = await api.describeType(config);
          if (live()) setState(previous => ({ ...previous, names: engineNamesOf(bare.descriptor, bare.display) }));
        } catch { /* the draft's own names stay */ }
      });
    }, delay);
    return () => clearTimeout(timer);
  }, [api, stable, delay]);

  return state;
}
