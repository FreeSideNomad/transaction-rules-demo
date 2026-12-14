import { describe, expect, test } from 'bun:test';
import { latestByLineage, latestOf } from './revisions';

describe('revisions', () => {
  test('latestOf picks the highest number regardless of order', () => {
    expect(latestOf([{ number: 2, id: 'b' }, { number: 3, id: 'c' }, { number: 1, id: 'a' }]).id).toBe('c');
  });

  test('latestOf of one item is that item', () => {
    expect(latestOf([{ number: 1 }])).toEqual({ number: 1 });
  });

  test('latestByLineage keeps the highest number per lineage', () => {
    const latest = latestByLineage([
      { lineage: 'a', number: 1 }, { lineage: 'b', number: 4 }, { lineage: 'a', number: 2 },
    ]);
    expect(latest).toEqual([{ lineage: 'a', number: 2 }, { lineage: 'b', number: 4 }]);
  });

  test('latestByLineage of nothing is empty', () => {
    expect(latestByLineage([])).toEqual([]);
  });
});
