import type { AccountTypeDisplay } from '../../account-api';
import type { EngineNames, Presentation } from '../../lib/presentation-doc';

export function RecipeEditor(_props: {
  document: Presentation; names: EngineNames | undefined; display: AccountTypeDisplay | undefined;
  onChange: (next: Presentation) => void; disabled: boolean;
}) {
  return <p className="hint">Opening editor</p>;
}
