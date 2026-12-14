import type { AccountTerms } from '../account-api';
import { displayModelName } from '../lib/model-name';

const calendarList = (names: string[]) => names.length ? names.map(displayModelName).join(', ') : '—';

export function EffectiveTerms({ terms }: { terms: AccountTerms }) {
  const { effectiveRates, calendars } = terms;
  const adjusted = calendars.registered.length > 0 || calendars.schedules.some(row => row.adjustment !== 'NoAdjustment');
  return <>
    {effectiveRates.length > 0 && <>
      <h3>Effective rates</h3>
      {effectiveRates.map(rate => <div key={rate.name}>
        <h4>{displayModelName(rate.name)} · {displayModelName(rate.source)}</h4>
        {rate.tiers.length === 0 ? <p>No tiers apply on this date.</p> : <div className="table-scroll"><table>
          <thead><tr><th className="numeric">From</th><th className="numeric">To</th><th className="numeric">Rate</th></tr></thead>
          <tbody>{rate.tiers.map(tier => <tr key={tier.from}>
            <td className="numeric">{tier.from}</td><td className="numeric">{tier.to}</td><td className="numeric">{tier.rate}</td>
          </tr>)}</tbody>
        </table></div>}
      </div>)}
    </>}
    {adjusted && <>
      <h3>Calendar bindings</h3>
      <p>The engine selects a schedule's own calendars first, then the account's, then the runtime default.</p>
      <div className="table-scroll"><table>
        <thead><tr><th>Schedule</th><th>Source</th><th>Adjustment</th><th>Schedule calendars</th><th>Account calendars</th><th>Runtime default</th><th>Used</th></tr></thead>
        <tbody>{calendars.schedules.map(row => <tr key={row.name}>
          <td>{displayModelName(row.name.replace(/^account:/, ''))}</td>
          <td>{displayModelName(row.source)}</td>
          <td>{row.adjustment === 'NoAdjustment' ? 'None' : displayModelName(row.adjustment)}</td>
          <td>{calendarList(row.scheduleSelection)}</td>
          <td>{calendarList(calendars.accountSelection)}</td>
          <td>{calendarList(calendars.runtimeDefault)}</td>
          <td>{row.effective ? calendarList(row.effective) : 'Not adjusted'}</td>
        </tr>)}</tbody>
      </table></div>
      <ul>{calendars.registered.map(calendar => <li key={calendar.name}>
        {displayModelName(calendar.name)} · {calendar.holidays} {calendar.holidays === 1 ? 'holiday' : 'holidays'}
        {calendar.from && ' · ' + calendar.from + ' to ' + calendar.to}
        {calendar.name.endsWith('_fixture') && ' · Fixture data'}
      </li>)}</ul>
    </>}
  </>;
}
