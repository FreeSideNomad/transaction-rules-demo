import type { TourSummary } from '../account-api';
import { readProgress } from './tour';

export const INTRO_SEEN_KEY = 'intro-seen';
/** Set only by the intro's own end-to-end tests, to let it play under automation. */
export const INTRO_AUTOPLAY_KEY = 'intro-autoplay';

export type ConceptId = 'backdating' | 'forecasting' | 'rules' | 'products';
export type SceneId = 'hook' | ConceptId | 'finale';

/** The six scenes in order. `seconds` is how long a scene plays before it advances; the finale waits. */
export const SCENES: readonly { id: SceneId; seconds: number | null }[] = [
  { id: 'hook', seconds: 7 },
  { id: 'backdating', seconds: 9 },
  { id: 'forecasting', seconds: 9 },
  { id: 'rules', seconds: 9 },
  { id: 'products', seconds: 9 },
  { id: 'finale', seconds: null },
];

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

/** The account tours each concept page links to. Studio tours are found by `kind` instead. */
export const TOUR_CONCEPTS: Record<string, ConceptId> = {
  'tiered-savings-backdate': 'backdating',
  'calendar-mortgage-future': 'forecasting',
  'credit-card-waiver': 'rules',
};

/** A tour summary. `kind` arrives with the Studio walkthroughs; until then it is absent, meaning an account tour. */
export type IntroTour = TourSummary & { kind?: string };

const isStudio = (tour: IntroTour) => tour.kind === 'studio';
const byOrder = (a: IntroTour, b: IntroTour) => a.order - b.order;

export function conceptTours(tours: IntroTour[], concept: ConceptId): IntroTour[] {
  const matching = concept === 'products'
    ? tours.filter(isStudio)
    : tours.filter(tour => !isStudio(tour) && TOUR_CONCEPTS[tour.id] === concept);
  return [...matching].sort(byOrder);
}

export type FinaleCard =
  | { kind: 'tour'; concept?: ConceptId; tour: IntroTour }
  | { kind: 'studio'; tours: IntroTour[] };

/** Account tours in `order`, each tagged with its concept, then one card holding every Studio tour. */
export function finaleCards(tours: IntroTour[]): FinaleCard[] {
  const sorted = [...tours].sort(byOrder);
  const cards: FinaleCard[] = sorted.filter(tour => !isStudio(tour))
    .map(tour => ({ kind: 'tour', concept: TOUR_CONCEPTS[tour.id], tour }));
  const studio = sorted.filter(isStudio);
  if (studio.length) cards.push({ kind: 'studio', tours: studio });
  return cards;
}
