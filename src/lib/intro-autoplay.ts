import { readProgress } from './tour';

export const INTRO_SEEN_KEY = 'intro-seen';
/** Set only by the intro's own end-to-end tests, to let it play under automation. */
export const INTRO_AUTOPLAY_KEY = 'intro-autoplay';
export function shouldAutoplay(input: { seen: boolean; tourInProgress: boolean; automated: boolean; forced: boolean }): boolean {
  return !input.seen && !input.tourInProgress && (!input.automated || input.forced);
}

/** Whether the intro opens on this page load. Storage that cannot be read counts as seen. */
export function introShouldPlay(storage: Storage, automated: boolean): boolean {
  try {
    return shouldAutoplay({
      seen: storage.getItem(INTRO_SEEN_KEY) === '1',
      tourInProgress: readProgress(storage) !== undefined,
      automated,
      forced: storage.getItem(INTRO_AUTOPLAY_KEY) === '1',
    });
  } catch {
    return false;
  }
}

export function markSeen(storage: Storage): void {
  try {
    storage.setItem(INTRO_SEEN_KEY, '1');
  } catch {
    // Storage refused (private mode, quota): the intro may play again next time, which is harmless.
  }
}
