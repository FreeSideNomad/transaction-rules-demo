import type { PublishedAccountType } from '../../account-api';
import type { DraftState } from './hooks/use-draft';

/**
 * Why a draft cannot be published right now, or undefined when it can. The bar's Publish…, the dialog's Publish and Retry
 * and the tour's publish driver all ask this one question, so none of them can go ahead where another would wait.
 * Validation counts only when it is for the draft as it is now (the draft hook reports a result for older inputs as running).
 */
export function publishBlocked(state: Pick<DraftState, 'baseMissing' | 'validation' | 'draft'> & { baseFailed?: boolean }, base: PublishedAccountType | undefined, hasClientProblems: boolean): string | undefined {
  const { validation, draft } = state;
  return state.baseMissing ? 'The revision this draft started from no longer exists. Keep it as a new Account Type first.'
    : hasClientProblems ? 'Finish the entries marked as problems before publishing.'
    : validation.state === 'invalid' ? 'Fix the problems before publishing.'
    : validation.state === 'unreachable' ? "The draft couldn't be validated. Retry the validation before publishing."
    : validation.state === 'running' || validation.state === 'idle' ? 'Checking the draft…'
    : draft?.origin === 'edit' && draft.base_revision && !base
      ? state.baseFailed ? "The revision this draft started from couldn't be loaded. Retry it before publishing." : 'Loading the revision this draft started from…'
      : undefined;
}

export type NameCheck = 'checking' | 'ok' | 'failed';

/** Why the dialog's Publish waits: what the bar waits for, and for a new Account Type the name check, which must have succeeded. */
export function confirmWaiting(blocked: string | undefined, name: NameCheck): string | undefined {
  return blocked ?? (name === 'checking' ? 'Checking the name…' : name === 'failed' ? "The name couldn't be checked." : undefined);
}
