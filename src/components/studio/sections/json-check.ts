import { configurationProblem } from '../../../lib/configuration-doc';
import { same } from '../../../lib/presentation-doc';
import { presentationShapeProblem } from '../../../lib/presentation-shape';
import { unfinishedTableProblem } from '../../../lib/rate-tables';
import { duplicateNameProblem, namesInUse, type Draft, type JsonPending } from '../../../lib/studio-drafts';

export const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export type Parsed = { value: Record<string, unknown> } | { problem: string };
export type Check = (value: Record<string, unknown>) => string | undefined;

/** Why this text cannot be applied, or the parsed object. */
export function parseJson(text: string, check: Check): Parsed {
  let value: unknown;
  try { value = JSON.parse(text); }
  catch (error) { return { problem: 'Not valid JSON: ' + (error instanceof Error ? error.message : String(error)) }; }
  if (!isObject(value)) return { problem: 'The JSON must be an object.' };
  const problem = check(value);
  return problem ? { problem } : { value };
}

export const CHANGED = 'The draft changed since you started editing. Revert and edit again.';

/** Text started from another version of the document than the one shown now cannot be applied over it. */
export const isStale = (pending: JsonPending | undefined, shown: string) => pending !== undefined && pending.base !== shown;

/** What applying the pending text would give, or why it cannot be applied; nothing when no text is pending. */
export function pendingOutcome(pending: JsonPending | undefined, shown: string, check: Check): Parsed | undefined {
  if (pending === undefined) return undefined;
  const stale = isStale(pending, shown);
  return parseJson(pending.text, value => stale ? CHANGED : check(value));
}

export interface ConfigurationCheck {
  draft?: Pick<Draft, 'id' | 'origin' | 'configuration' | 'typed_rates'>;
  /** The published lineages, once listed (only asked for a draft that names a new lineage). */
  lineages?: string[];
  lineagesFailed: boolean;
  /** The other drafts in this browser, read only when the name changes. */
  drafts: () => Draft[];
  /** The calendars the draft has chosen, as the assembled configuration carries them. */
  calendars: unknown;
}

/** Why a configuration typed into the JSON cannot replace the draft's. */
export function configurationJsonProblem(value: Record<string, unknown>, { draft, lineages, lineagesFailed, drafts, calendars }: ConfigurationCheck): string | undefined {
  const shape = configurationProblem(value);
  if (shape) return shape;
  if (draft && typeof value.name !== 'string') return 'The configuration needs its name.';
  if (draft && value.name !== draft.configuration.name) {
    if (draft.origin === 'edit') return 'The name is the lineage and cannot change on an edit draft.';
    if (lineagesFailed) return "The names that exist couldn't be loaded, so the new name can't be checked. Reload and try again.";
    if (!lineages) return 'Checking the names that exist…';
    const taken = duplicateNameProblem(value.name as string, namesInUse(lineages, drafts(), draft.id));
    if (taken) return taken;
  }
  const unfinished = unfinishedTableProblem(draft?.typed_rates, draft?.configuration.rates, value.rates);
  if (unfinished) return unfinished;
  if ('calendars' in value && !same(value.calendars, calendars)) return 'The calendars differ from the ones chosen. Choose calendars in Schedules, not here.';
  return undefined;
}

/** Why a presentation typed into the JSON cannot replace the draft's: one the sections could not show is refused. */
export const presentationJsonProblem = (value: Record<string, unknown>): string | undefined =>
  'presentation_version' in value && typeof value.presentation_version !== 'number' ? 'presentation_version must be a number.' : presentationShapeProblem(value);
