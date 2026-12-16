import type { Holiday } from '../../lib/calendar-days';
import { isoDay } from '../../lib/calendar-days';

const HEADS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** One month of a calendar: weekdays are buttons that toggle a holiday, weekend days are muted text. `month` is YYYY-MM. */
export function MonthGrid({ month, holidays, weekends, onToggle, readOnly, tourPrefix }:
  { month: string; holidays: Holiday[]; weekends: number[]; onToggle: (iso: string) => void; readOnly?: boolean; tourPrefix: string }) {
  const [year, number] = month.split('-').map(Number);
  const length = new Date(year, number, 0).getDate();
  const offset = (new Date(year, number - 1, 1).getDay() + 6) % 7; // Monday first
  const names = new Map(holidays.map(holiday => [holiday.value, holiday.description]));
  const cells = [];
  for (let blank = 0; blank < offset; blank++) cells.push(<span key={'blank' + blank} aria-hidden="true" />);
  for (let day = 1; day <= length; day++) {
    const date = new Date(year, number - 1, day);
    const iso = isoDay(date);
    if (weekends.includes(date.getDay())) { cells.push(<span key={iso} className="weekend">{day}</span>); continue; }
    const holiday = names.has(iso);
    cells.push(<button key={iso} type="button" aria-pressed={holiday} aria-label={iso} disabled={readOnly}
      title={holiday ? names.get(iso) || 'Holiday' : undefined} data-tour={tourPrefix + ':day:' + iso} onClick={() => onToggle(iso)}>{day}</button>);
  }
  return <div className="studio-month-grid" role="group" aria-label={'Days of ' + month}>
    {HEADS.map(head => <span key={head} className="head" aria-hidden="true">{head}</span>)}{cells}
  </div>;
}
