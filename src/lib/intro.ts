import type { TourSummary } from '../account-api';

// The autoplay rule lives apart, so the always-loaded intro host carries only it.
export { INTRO_AUTOPLAY_KEY, INTRO_SEEN_KEY, introShouldPlay, markSeen, shouldAutoplay } from './intro-autoplay';


export type ConceptId = 'backdating' | 'forecasting' | 'rules' | 'products';
export type SceneId = 'hook' | ConceptId | 'finale';

/** The six scenes in order. `seconds` is how long a scene plays before it advances; the finale waits. */
export const SCENES: readonly { id: SceneId; seconds: number | null }[] = [
  { id: 'hook', seconds: 21 },
  { id: 'backdating', seconds: 27 },
  { id: 'forecasting', seconds: 27 },
  { id: 'rules', seconds: 27 },
  { id: 'products', seconds: 27 },
  { id: 'finale', seconds: null },
];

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
