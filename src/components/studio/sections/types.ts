import type { AccountApi, CalendarRevision } from '../../../account-api';
import type { Configuration } from '../../../lib/configuration-doc';
import type { EngineNames, Presentation } from '../../../lib/presentation-doc';
import type { Draft } from '../../../lib/studio-drafts';

/** What the workspace hands every section. A section reads these and changes them only through `edit`. */
export interface SectionProps {
  configuration: Configuration; presentation: Presentation | undefined; names: EngineNames | undefined;
  readOnly: boolean; api: AccountApi;
  /** `presentation` left out of the result keeps the current one. */
  edit(change: (c: Configuration, p: Presentation | undefined) => { configuration: Configuration; presentation?: Presentation }): void;
  draft?: Draft; updateDraft?: (change: (d: Draft) => Draft) => void; calendars: Record<string, CalendarRevision>;
}
