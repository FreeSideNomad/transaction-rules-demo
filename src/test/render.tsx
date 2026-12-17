import { useEffect, useState, type ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import type { AccountApi } from '../account-api';
import { StudioPage } from '../components/studio/studio-page';
import { parseStudioRoute } from '../components/studio/studio-routes';

/** Renders what the current hash routes to, again whenever it changes, as the app shell does (src/main.tsx). */
function HashRouted({ children }: { children: (hash: string) => ReactNode }) {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const sync = () => setHash(window.location.hash);
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  return children(hash);
}

/** Opens a Studio route (`#/studio/...`) and follows the Studio's own links and redirects from there. */
export function renderStudio(hash: string, api: AccountApi) {
  window.location.hash = hash;
  return render(<HashRouted>{current => {
    const [path, query] = current.replace(/^#\/?/, '').split('?');
    const route = parseStudioRoute(path.replace(/\/$/, ''), new URLSearchParams(query ?? ''));
    return route ? <StudioPage route={route} api={api} /> : <p>Not a Studio route: {current}</p>;
  }}</HashRouted>);
}

/** The element a tour or e2e test points at (`data-tour`, Testing Library's test id here: see setup.ts), once it is there. */
export const at = (key: string) => screen.findByTestId(key);
