import type { PublishedAccountType } from '../../account-api';
import { displayModelName } from '../../lib/model-name';
import { studioCalendarPath } from './studio-paths';

export function CalendarBindingLinks({ bindings }: { bindings: NonNullable<PublishedAccountType['calendars']> }) {
  return <>{bindings.map((binding, index) => <span key={binding.revision}>{index > 0 && ', '}
    <a href={studioCalendarPath(binding.revision)}>{displayModelName(binding.name) + ' · revision ' + binding.number}</a></span>)}</>;
}
