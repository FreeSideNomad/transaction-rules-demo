import type { Diagnostic } from '../account-api';
export type SectionId = 'overview' | 'rates' | 'schedules' | 'rules' | 'instalment' | 'opening' | 'screen' | 'json';
export const SECTIONS: { id: SectionId; label: string }[] = [
  { id: 'overview', label: 'Overview' }, { id: 'rates', label: 'Rates' }, { id: 'schedules', label: 'Schedules & calendars' },
  { id: 'rules', label: 'Transactions & rules' }, { id: 'instalment', label: 'Instalment & constraints' },
  { id: 'opening', label: 'Opening form' }, { id: 'screen', label: 'Account screen' }, { id: 'json', label: 'JSON' },
];
const configuration: [RegExp, SectionId][] = [
  [/^\/(name|positions|properties|dates|version|compatible_versions|max_back_value_days|replay_minimums)\b/, 'overview'],
  [/^\/rates\b/, 'rates'], [/^\/(schedule_types|calendars)\b/, 'schedules'],
  [/^\/(transaction_types|scheduled_transactions|triggered_transactions)\b/, 'rules'], [/^\/(instalment|constraints)\b/, 'instalment'],
];
const presentation: [RegExp, SectionId][] = [
  [/^\/(account_type|positions|properties|dates)\b/, 'overview'], [/^\/transaction_types\b/, 'rules'],
  [/^\/opening\b/, 'opening'], [/^\/(overview|actions|ledger|schedule)\b/, 'screen'],
];
export function sectionOf(pointer: string): SectionId {
  if (pointer.startsWith('/calendars')) return 'schedules';
  const [rules, rest] = pointer.startsWith('/presentation') ? [presentation, pointer.slice(13)]
    : [configuration, pointer.startsWith('/configuration') ? pointer.slice(14) : pointer];
  return rules.find(([pattern]) => pattern.test(rest))?.[1] ?? 'json';
}
export function countBySection(diagnostics: Diagnostic[]) {
  const counts: Partial<Record<SectionId, number>> = {};
  for (const d of diagnostics) { const s = sectionOf(d.path); counts[s] = (counts[s] ?? 0) + 1; }
  return counts;
}
