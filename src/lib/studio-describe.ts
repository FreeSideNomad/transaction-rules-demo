import { AccountHttpError, type AccountApi, type AccountTypeDisplay, type Diagnostic } from '../account-api';
import type { Configuration } from './configuration-doc';
import { draftNames, engineNamesOf, prune, type EngineNames, type Presentation } from './presentation-doc';

export type DescribeFailure = { state: 'unreachable' } | { state: 'invalid'; diagnostics: Diagnostic[]; code: string | undefined };

export interface DraftValidation {
  state: 'idle' | 'running' | 'valid' | 'invalid' | 'unreachable';
  diagnostics: Diagnostic[];
  /** The error code of the describe response. `presentation_invalid` means the pointers are relative to the presentation document. */
  code?: string;
  display?: AccountTypeDisplay;
  names?: EngineNames;
  /** The inputs this result was produced for. */
  input?: { configuration: Configuration; presentation: Presentation | undefined };
}

/** Whether a failed describe says the draft is wrong (`invalid`) or that the engine could not be asked (`unreachable`). */
export function describeFailure(failure: unknown): DescribeFailure {
  // The worker shim answers 500 internal_error or 503 workspace_unavailable when the engine is down.
  if (!(failure instanceof AccountHttpError) || failure.status >= 500
    || failure.code === 'internal_error' || failure.code === 'workspace_unavailable') return { state: 'unreachable' };
  if (failure.diagnostics.length) return { state: 'invalid', diagnostics: failure.diagnostics, code: failure.code };
  // No pointer to route by: the document root, and no presentation code that would read it as a presentation pointer.
  return { state: 'invalid', diagnostics: [{ path: '', code: failure.code, message: failure.message }], code: undefined };
}

/** Asks the engine to describe a draft; when it refuses, the sections still get the names the draft has. */
export async function describeDraft(api: Pick<AccountApi, 'describeType'>, configuration: Configuration,
  presentation: Presentation | undefined): Promise<DraftValidation> {
  const sent = presentation && prune(presentation);
  try {
    const { descriptor, display } = await api.describeType(configuration, sent);
    return { state: 'valid', diagnostics: [], display, names: engineNamesOf(descriptor, display) };
  } catch (failure) {
    const outcome = describeFailure(failure);
    if (outcome.state === 'unreachable') return { state: 'unreachable', diagnostics: [] };
    const invalid: DraftValidation = { ...outcome, names: draftNames(configuration) };
    if (!sent) return invalid;
    try {
      // The configuration alone still tells the sections which names exist.
      const bare = await api.describeType(configuration);
      return { ...invalid, display: bare.display, names: engineNamesOf(bare.descriptor, bare.display) };
    } catch { return invalid; }
  }
}
