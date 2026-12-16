import type { PublishedAccountType } from '../../account-api';
import { displayModelName } from '../../lib/model-name';
import { studioPaths } from './studio-routes';

export function CalendarBindingLinks({ bindings }: { bindings: NonNullable<PublishedAccountType['calendars']> }) {
  return <>{bindings.map((binding, index) => <span key={binding.revision}>{index > 0 && ', '}
    <a href={studioPaths.calendar(binding.revision)}>{displayModelName(binding.name) + ' · revision ' + binding.number}</a></span>)}</>;
}
