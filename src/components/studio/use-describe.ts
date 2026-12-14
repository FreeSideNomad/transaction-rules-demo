import { useEffect, useRef, useState } from 'react';
import { AccountHttpError, type AccountApi, type AccountTypeDisplay, type Diagnostic } from '../../account-api';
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
        // Describing validates the document itself, so its paths have no /presentation prefix.
        const diagnostics = failure instanceof AccountHttpError && failure.code === 'presentation_invalid'
          ? failed.diagnostics.map(d => d.path.startsWith('/presentation/') ? { ...d, path: d.path.slice('/presentation'.length) } : d)
          : presentationDiagnostics(failed.diagnostics);
        setState(previous => ({
          ...previous, diagnostics, pending: false, current: false,
          failure: diagnostics.length ? undefined
            : failed.message || 'The configuration has problems; validate it to see them.',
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
