import { useEffect, useState } from 'react';
import type { AccountApi } from '../../account-api';
import { introShouldPlay, markSeen } from '../../lib/intro-autoplay';
import { Notice } from '../page-chrome';
import { leaveGuard } from '../use-unsaved-guard';
import { useTour } from '../tour/tour-provider';
import type { IntroExit, IntroOverlay as Overlay } from './intro-overlay';

const REPLAY = 'intro-replay';

/** Opens the intro again, from the top bar. */
export const replayIntro = () => dispatchEvent(new Event(REPLAY));

const message = (failure: unknown) => failure instanceof Error ? failure.message : String(failure);

/** Always loaded and small: decides whether the intro opens, loads its chunk, and hands off when it closes. */
async function leaveAccepted(): Promise<boolean> {
  for (let waited = 0; waited < 3000; waited += 50) {
    await new Promise(resolve => setTimeout(resolve, 50));
    if (location.hash !== '#/accounts') return false;
    if (!leaveGuard.dirty()) return true;
  }
  return false;
}

export function IntroHost({ api }: { api: AccountApi }) {
  const { start } = useTour();
  const [open, setOpen] = useState(() => introShouldPlay(localStorage, navigator.webdriver));
  const [Component, setComponent] = useState<typeof Overlay>();
  const [failure, setFailure] = useState('');

  useEffect(() => {
    const replay = () => setOpen(true);
    addEventListener(REPLAY, replay);
    return () => removeEventListener(REPLAY, replay);
  }, []);

  useEffect(() => {
    if (!open || Component) return;
    let live = true;
    // The intro is its own chunk. If it cannot load (offline), the intro simply stays closed.
    import('./intro-overlay')
      .then(module => { if (live) setComponent(() => module.IntroOverlay); })
      .catch(() => { if (live) setOpen(false); });
    return () => { live = false; };
  }, [open, Component]);

  const close = (exit?: IntroExit) => {
    markSeen(localStorage);
    setOpen(false);
    if (exit?.hash) location.hash = exit.hash;
    if (exit?.tour) void startTour(exit.tour);
  };

  const startTour = async (tour: string) => {
    setFailure('');
    const guarded = leaveGuard.dirty();
    location.hash = '#/accounts';
    // Leaving unsaved work asks first. Accepted, the editor closes and lets go of its hold;
    // declined, the address goes back to the editor and no tour starts.
    if (guarded && !await leaveAccepted()) return;
    try {
      await start(tour);
    } catch (cause) {
      setFailure('The tour could not start: ' + message(cause));
    }
  };

  return <>
    {open && Component && <Component api={api} onClose={close} />}
    {failure && <div className="intro-failure">
      <Notice text={failure} error />
      <button type="button" className="source-link" onClick={() => setFailure('')}>Dismiss</button>
    </div>}
  </>;
}
