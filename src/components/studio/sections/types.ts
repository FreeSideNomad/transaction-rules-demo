import type { AccountApi, AccountTypeDisplay, CalendarRevision, Diagnostic } from '../../../account-api';
import type { Configuration } from '../../../lib/configuration-doc';
import type { EngineNames, Presentation } from '../../../lib/presentation-doc';
import type { Draft } from '../../../lib/studio-drafts';

/** What the workspace hands every section. A section reads these and changes them only through `edit`. */
export interface SectionProps {
  configuration: Configuration; presentation: Presentation | undefined; names: EngineNames | undefined;
  readOnly: boolean; api: AccountApi;
  /** `presentation` left out of the result keeps the current one. */
  edit(change: (c: Configuration, p: Presentation | undefined) => { configuration: Configuration; presentation?: Presentation }): void;
  /** Problems a section finds itself, before the engine has seen the draft. The workspace counts them and shows them at their pointers. */
  report?: (source: string, diagnostics: Diagnostic[]) => void;
  /** The form the engine resolves from the configuration and presentation; none while the draft does not describe. */
  display?: AccountTypeDisplay;
  /** Why a draft has no `display`: the draft has problems, is still being checked, or could not be checked. Revisions have none. */
  previewState?: 'invalid' | 'checking' | 'unreachable';
  /** Opens the list of problems; only a draft has one. */
  showProblems?: () => void;
  /** The published revision a read-only view shows; a draft has none. */
  revision?: string;
  /** A revision's configuration with its calendars, for the JSON section; the configuration above has none. */
  fullConfiguration?: Configuration;
  /** The calendars a published revision is bound to; a draft's are in `draft.bindings`. `calendars` holds their bodies. */
  bindings?: Draft['bindings'];
  draft?: Draft; updateDraft?: (change: (d: Draft) => Draft) => void; calendars: Record<string, CalendarRevision>;
}
