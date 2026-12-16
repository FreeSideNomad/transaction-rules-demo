import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { TOUR_CONCEPTS } from '../../lib/intro';
import { concepts, hook, finale, MUSIC_CREDIT, sceneHeadlines } from './intro-content';

const tourFile = (id: string) => readFileSync(new URL(`../../../engine/fixtures/tours/${id}.tour.json`, import.meta.url), 'utf8');
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayMonth = (iso: string) => `${Number(iso.slice(8, 10))} ${months[Number(iso.slice(5, 7)) - 1]}`;

describe('intro copy', () => {
  test('four concepts in scene order', () => {
    expect(concepts.map(concept => concept.id)).toEqual(['backdating', 'forecasting', 'rules', 'products']);
    expect(concepts.map(concept => concept.number)).toEqual(['01', '02', '03', '04']);
  });

  test('every dated row repeats a date from its tour document', () => {
    const tourOf = Object.fromEntries(Object.entries(TOUR_CONCEPTS).map(([tour, concept]) => [concept, tour]));
    for (const concept of concepts) {
      if (!concept.sources.length) continue;
      const source = tourFile(tourOf[concept.id]);
      const notes = concept.rows.map(row => row.note).join(' | ');
      for (const iso of concept.sources) {
        expect(source).toContain(iso);
        expect(notes).toContain(dayMonth(iso));
      }
    }
  });

  test('the dates the spec names are all checked', () => {
    expect(concepts.flatMap(concept => concept.sources)).toEqual([
      '2026-12-18', '2027-03-15', '2027-06-15', '2027-05-17', '2026-12-31', '2027-02-01',
    ]);
  });

  test('no performance figures', () => {
    const copy = JSON.stringify({ concepts, hook, finale });
    expect(copy).not.toMatch(/\b\d+\s?(ms|milliseconds|seconds|x faster)\b/i);
  });

  test('headlines and credit', () => {
    expect(sceneHeadlines).toHaveLength(6);
    expect(sceneHeadlines[0]).toBe('Post yesterday. Forecast tomorrow. Launch products without code.');
    expect(sceneHeadlines[5]).toBe('Don’t take our word for it.');
    expect(MUSIC_CREDIT).toBe('Music: “Easy Lemon” Kevin MacLeod (incompetech.com), CC BY 4.0, shortened');
  });
});
