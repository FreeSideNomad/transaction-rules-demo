import type { Diagnostic } from '../account-api';
import { splitDiagnostics } from './presentation-diagnostics';

/**
 * Routes engine diagnostics to Studio workspace sections.
 *
 * Contract: pointers under `/configuration` and `/presentation` are routed by their prefix.
 * The engine's presentation validator reports `presentation_invalid` diagnostics with bare,
 * document-relative pointers (`/opening/fields/0`); pass `'presentation'` as `sectionOf`'s
 * source for those. `countBySection` takes the response `code` and uses `splitDiagnostics`
 * to pick the source, so callers never need to know that rule.
 */
export const SECTIONS = [
  { id: 'overview', label: 'Overview' }, { id: 'rates', label: 'Rates' }, { id: 'schedules', label: 'Schedules & calendars' },
  { id: 'rules', label: 'Transactions & rules' }, { id: 'instalment', label: 'Instalment & constraints' },
  { id: 'opening', label: 'Opening form' }, { id: 'screen', label: 'Account screen' }, { id: 'json', label: 'JSON' },
] as const;
export type SectionId = (typeof SECTIONS)[number]['id'];

const CONFIGURATION = '/configuration';
const PRESENTATION = '/presentation';
const CALENDARS = '/calendars';

const configuration: [RegExp, SectionId][] = [
  [/^\/(name|positions|properties|dates|version|compatible_versions|max_back_value_days|replay_minimums)\b/, 'overview'],
  [/^\/rates\b/, 'rates'], [/^\/(schedule_types|calendars)\b/, 'schedules'],
  [/^\/(transaction_types|scheduled_transactions|triggered_transactions)\b/, 'rules'], [/^\/(instalment|constraints)\b/, 'instalment'],
];
const presentation: [RegExp, SectionId][] = [
  [/^\/(account_type|positions|properties|dates)\b/, 'overview'], [/^\/transaction_types\b/, 'rules'],
  [/^\/opening\b/, 'opening'], [/^\/(overview|actions|ledger|schedule)\b/, 'screen'],
];

/** True when `pointer` is `prefix` or lies under it (`/calendarsx` is not under `/calendars`). */
const under = (pointer: string, prefix: string) => pointer === prefix || pointer.startsWith(prefix + '/');

export function sectionOf(pointer: string, source?: 'presentation'): SectionId {
  const inPresentation = source === 'presentation' || under(pointer, PRESENTATION);
  if (inPresentation) {
    const rest = under(pointer, PRESENTATION) ? pointer.slice(PRESENTATION.length) : pointer;
    return presentation.find(([pattern]) => pattern.test(rest))?.[1] ?? 'json';
  }
  if (under(pointer, CALENDARS)) return 'schedules';
  const rest = under(pointer, CONFIGURATION) ? pointer.slice(CONFIGURATION.length) : pointer;
  return configuration.find(([pattern]) => pattern.test(rest))?.[1] ?? 'json';
}

/** Counts diagnostics per section. Pass the response `code` so presentation pointers are read correctly. */
export function countBySection(diagnostics: Diagnostic[], code?: string): Partial<Record<SectionId, number>> {
  const { presentation: presentationDiagnostics, configuration: configurationDiagnostics, other } = splitDiagnostics(code, diagnostics);
  const counts: Partial<Record<SectionId, number>> = {};
  const tally = (s: SectionId) => { counts[s] = (counts[s] ?? 0) + 1; };
  for (const d of presentationDiagnostics) tally(sectionOf(d.path, 'presentation'));
  for (const d of [...configurationDiagnostics, ...other]) tally(sectionOf(d.path));
  return counts;
}
