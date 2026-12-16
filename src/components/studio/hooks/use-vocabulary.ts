import { useEffect, useRef, useState } from 'react';
import type { AccountApi, ExpressionVocabulary } from '../../../account-api';
import type { Configuration } from '../../../lib/configuration-doc';
import { requestFailure } from '../../../lib/request-failure';

export interface VocabularyFailure { message: string; retry: () => void }

/** The expression palette, refetched only when the names it is built from change. */
export function useVocabulary(
  api: AccountApi, configuration: Configuration | undefined, delay = 400,
): { vocabulary?: ExpressionVocabulary; failure?: VocabularyFailure } {
  const [state, setState] = useState<{ vocabulary?: ExpressionVocabulary; failure?: string }>({});
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(configuration);
  latest.current = configuration;
  const key = configuration
    ? JSON.stringify([configuration.positions, configuration.properties, configuration.dates, (configuration.rates ?? []).map(rate => rate.name)])
    : '';
  const request = useRef(0);
  useEffect(() => {
    const id = ++request.current;
    const current = latest.current;
    if (!key || !current) { setState({}); return; }
    const timer = setTimeout(() => {
      api.expressionVocabulary(current).then(
        vocabulary => { if (id === request.current) setState({ vocabulary }); },
        failure => { if (id === request.current) setState({ failure: requestFailure(failure) }); },
      );
    }, delay);
    return () => clearTimeout(timer);
  }, [api, key, delay, attempt]);
  // The failure goes at once, so that the same failure coming back is seen to be a new one.
  const retry = () => {
    setState(({ vocabulary }) => ({ vocabulary }));
    setAttempt(n => n + 1);
  };
  return {
    vocabulary: state.vocabulary,
    failure: state.failure === undefined ? undefined : { message: state.failure, retry },
  };
}
