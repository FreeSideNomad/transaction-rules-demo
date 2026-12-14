export function latestOf<T extends { number: number }>(list: T[]): T {
  return list.reduce((best, item) => item.number > best.number ? item : best);
}

export function latestByLineage<T extends { lineage: string; number: number }>(list: T[]): T[] {
  const lineages = new Map<string, T[]>();
  for (const item of list) lineages.set(item.lineage, [...lineages.get(item.lineage) ?? [], item]);
  return [...lineages.values()].map(latestOf);
}
