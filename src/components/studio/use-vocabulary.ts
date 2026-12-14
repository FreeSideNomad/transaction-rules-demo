import { useEffect, useRef, useState } from 'react';
import type { AccountApi, ExpressionVocabulary } from '../../account-api';
import type { Configuration } from '../../lib/configuration-doc';

/** The expression palette, refetched only when the names it is built from change. */
export function useVocabulary(
  api: AccountApi, configuration: Configuration | undefined, delay = 400,
): { vocabulary?: ExpressionVocabulary; failure?: string } {
  const [state, setState] = useState<{ vocabulary?: ExpressionVocabulary; failure?: string }>({});
  const latest = useRef(configuration);
  latest.current = configuration;
  const key = configuration
    ? JSON.stringify([configuration.positions, configuration.properties, configuration.dates, (configuration.rates ?? []).map(rate => rate.name)])
    : '';
  const request = useRef(0);
  useEffect(() => {
    const id = ++request.current;
    const current = latest.current;
    if (!key || !current) return;
    const timer = setTimeout(() => {
      api.expressionVocabulary(current).then(
        vocabulary => { if (id === request.current) setState({ vocabulary }); },
        () => { if (id === request.current) setState(previous => ({ ...previous, failure: 'The expression palette is unavailable.' })); },
      );
    }, delay);
    return () => clearTimeout(timer);
  }, [api, key, delay]);
  return state;
}
