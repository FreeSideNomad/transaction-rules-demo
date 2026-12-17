import { describe, expect, test } from 'bun:test';
import {
  INTRO_AUTOPLAY_KEY, INTRO_SEEN_KEY, SCENES, TOUR_CONCEPTS, conceptTours, finaleCards, introShouldPlay, markSeen, shouldAutoplay,
  type IntroTour,
} from './intro';
import { TOUR_KEY } from './tour';

class MemoryStorage implements Storage {
  private items = new Map<string, string>();
  get length() { return this.items.size; }
  clear() { this.items.clear(); }
  getItem(key: string) { return this.items.get(key) ?? null; }
  key(index: number) { return [...this.items.keys()][index] ?? null; }
  removeItem(key: string) { this.items.delete(key); }
  setItem(key: string, value: string) { this.items.set(key, value); }
}

// A tour summary as the API sends it; some tests leave `kind` out, as summaries from older seeds did.
const tour = (id: string, order: number, kind?: string): IntroTour =>
  ({ id, title: id, summary: id + ' summary', order, steps: 5, ...(kind ? { kind } : {}) }) as IntroTour;

describe('shouldAutoplay', () => {
  const base = { seen: false, tourInProgress: false, automated: false, forced: false };
  test('plays for a first-time visitor', () => expect(shouldAutoplay(base)).toBe(true));
  test('stays closed once seen', () => expect(shouldAutoplay({ ...base, seen: true })).toBe(false));
  test('stays closed while a tour is in progress', () => expect(shouldAutoplay({ ...base, tourInProgress: true })).toBe(false));
  test('stays closed under automation', () => expect(shouldAutoplay({ ...base, automated: true })).toBe(false));
  test('plays under automation when forced', () => expect(shouldAutoplay({ ...base, automated: true, forced: true })).toBe(true));
  test('forcing never overrides seen', () => expect(shouldAutoplay({ ...base, automated: true, forced: true, seen: true })).toBe(false));
});

describe('introShouldPlay and markSeen', () => {
  test('reads the keys from storage', () => {
    const storage = new MemoryStorage();
    expect(introShouldPlay(storage, false)).toBe(true);
    expect(introShouldPlay(storage, true)).toBe(false);
    storage.setItem(INTRO_AUTOPLAY_KEY, '1');
    expect(introShouldPlay(storage, true)).toBe(true);
    storage.setItem(TOUR_KEY, JSON.stringify({ tourId: 't', accountId: 'a', step: 0 }));
    expect(introShouldPlay(storage, false)).toBe(false);
  });
  test('markSeen stops autoplay', () => {
    const storage = new MemoryStorage();
    markSeen(storage);
    expect(storage.getItem(INTRO_SEEN_KEY)).toBe('1');
    expect(introShouldPlay(storage, false)).toBe(false);
  });
  test('a storage that throws counts as seen and is never fatal', () => {
    const broken = new MemoryStorage();
    broken.getItem = () => { throw new Error('denied'); };
    broken.setItem = () => { throw new Error('denied'); };
    expect(introShouldPlay(broken, false)).toBe(false);
    expect(() => markSeen(broken)).not.toThrow();
  });
});

describe('scenes', () => {
  test('six scenes with the spec durations', () => {
    expect(SCENES.map(scene => scene.id)).toEqual(['hook', 'backdating', 'forecasting', 'rules', 'products', 'finale']);
    expect(SCENES.map(scene => scene.seconds)).toEqual([21, 27, 27, 27, 27, null]);
  });
});

describe('tours', () => {
  const tours = [
    tour('credit-card-waiver', 3), tour('build-term-loan', 5, 'studio'), tour('tiered-savings-backdate', 1),
    tour('mystery', 9), tour('calendar-mortgage-future', 2), tour('build-simple-savings', 4, 'studio'),
  ];
  test('the shipped account tours map to their concepts', () => {
    expect(TOUR_CONCEPTS).toEqual({
      'tiered-savings-backdate': 'backdating', 'calendar-mortgage-future': 'forecasting', 'credit-card-waiver': 'rules',
    });
  });
  test('conceptTours finds a concept\'s tours, Studio tours for products', () => {
    expect(conceptTours(tours, 'forecasting').map(item => item.id)).toEqual(['calendar-mortgage-future']);
    expect(conceptTours(tours, 'products').map(item => item.id)).toEqual(['build-simple-savings', 'build-term-loan']);
    expect(conceptTours([], 'products')).toEqual([]);
  });
  test('finaleCards keeps order, tags concepts and groups Studio tours last', () => {
    const cards = finaleCards(tours);
    expect(cards.map(card => card.kind === 'tour' ? [card.tour.id, card.concept ?? null] : ['studio', card.tours.map(item => item.id)]))
      .toEqual([
        ['tiered-savings-backdate', 'backdating'], ['calendar-mortgage-future', 'forecasting'], ['credit-card-waiver', 'rules'],
        ['mystery', null], ['studio', ['build-simple-savings', 'build-term-loan']],
      ]);
  });
  test('no Studio card without Studio tours', () => {
    expect(finaleCards([tour('tiered-savings-backdate', 1)]).some(card => card.kind === 'studio')).toBe(false);
  });
});
