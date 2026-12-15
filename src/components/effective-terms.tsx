import type { AccountTerms } from '../account-api';
import { displayModelName } from '../lib/model-name';
import { formatUnitValue, ruleLabel, sourceLabel, type Display } from '../lib/presentation';
import { Money } from './money';
import { Badge, TermList, TermRow, TermSection } from './term-list';

const calendarList = (names: string[]) => names.length ? names.map(displayModelName).join(', ') : '—';

export function EffectiveTerms({ terms, display, currency }: { terms: AccountTerms; display: Display; currency: string }) {
  const { effectiveRates, calendars } = terms;
  const adjusted = calendars.registered.length > 0 || calendars.schedules.some(row => row.adjustment !== 'NoAdjustment');
  return <>
    {effectiveRates.length > 0 && <TermSection title="Effective rates" count={effectiveRates.length}>
      {effectiveRates.map(rate => <div className="term-group" key={rate.name}>
        <h4>{ruleLabel(display, rate.name)} <Badge>{sourceLabel(rate.source)}</Badge></h4>
        {rate.tiers.length === 0 ? <p>No tiers apply on this date.</p> : <div className="table-scroll"><table>
          <thead><tr><th className="numeric">From</th><th className="numeric">To</th><th className="numeric">Rate</th></tr></thead>
          <tbody>{rate.tiers.map(tier => <tr key={tier.from}>
            <td className="numeric"><Money amount={tier.from} currency={currency} /></td>
            <td className="numeric"><Money amount={tier.to} currency={currency} /></td>
            <td className="numeric">{formatUnitValue(tier.rate, 'rate', currency)}</td>
          </tr>)}</tbody>
        </table></div>}
      </div>)}
    </TermSection>}
    {adjusted && <TermSection title="Calendar bindings">
      <p>The engine selects a schedule's own calendars first, then the account's, then the runtime default.</p>
      <div className="table-scroll"><table>
        <thead><tr><th>Schedule</th><th>Source</th><th>Adjustment</th><th>Schedule calendars</th><th>Account calendars</th><th>Runtime default</th><th>Used</th></tr></thead>
        <tbody>{calendars.schedules.map(row => <tr key={row.name}>
          <td>{ruleLabel(display, row.name)}</td>
          <td>{sourceLabel(row.source)}</td>
          <td>{row.adjustment === 'NoAdjustment' ? 'None' : displayModelName(row.adjustment)}</td>
          <td>{calendarList(row.scheduleSelection)}</td>
          <td>{calendarList(calendars.accountSelection)}</td>
          <td>{calendarList(calendars.runtimeDefault)}</td>
          <td>{row.effective ? calendarList(row.effective) : 'Not adjusted'}</td>
        </tr>)}</tbody>
      </table></div>
      <TermList>{calendars.registered.map(calendar => <TermRow key={calendar.name}
        name={displayModelName(calendar.name)}
        badges={calendar.name.endsWith('_fixture') ? <Badge>Fixture data</Badge> : undefined}
        value={<>{calendar.holidays} {calendar.holidays === 1 ? 'holiday' : 'holidays'}
          {calendar.from && <> · <span className="date-text">{calendar.from} to {calendar.to}</span></>}</>} />)}
      </TermList>
    </TermSection>}
  </>;
}
