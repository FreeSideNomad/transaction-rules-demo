import { useState } from 'react';
import type { AccountOverride, AccountTerms, ScheduleDefinition } from '../account-api';
import { frequencyFields, type FrequencyChoice } from '../lib/configuration-doc';
import { displayModelName } from '../lib/model-name';
import { Button } from './ui/button';

type Kind = 'scheduled_transaction' | 'trigger' | 'schedule' | 'rate';
type Timing = 'StartOfDay' | 'EndOfDay';
// Empty, so it cannot collide with a schedule name.
const newSchedule = '';
const adjustments: NonNullable<ScheduleDefinition['business_day_adjustment']>[] = [
  'AnyDay', 'NextBusinessDay', 'PreviousBusinessDay', 'ClosestBusinessDayOrNext', 'NextBusinessDayThisMonthOrPrevious',
];

function scheduleLabel(name: string) {
  return name.startsWith('account:') ? displayModelName(name.slice('account:'.length)) + ' (account)' : displayModelName(name);
}

export function readAddRule(fields: FormData): AccountOverride {
  const value = (name: string) => String(fields.get(name) ?? '').trim();
  const all = (name: string) => fields.getAll(name).map(entry => String(entry).trim());
  const name = value('rule-name');
  const definition = (scheduleName: string): ScheduleDefinition => ({
    name: scheduleName,
    ...frequencyFields(value('frequency') as FrequencyChoice),
    end_type: 'NoEnd',
    // Offered only when the Account Type registers calendars.
    business_day_adjustment: (value('adjustment') || 'AnyDay') as ScheduleDefinition['business_day_adjustment'],
    ...(all('calendar').length > 0 && { calendar_names: all('calendar') }),
    interval_expression: value('every'),
    start_date_expression: value('starts-on'),
    end_date_expression: null,
    number_of_repeats_expression: null,
  });
  switch (value('rule-kind') as Kind) {
    case 'scheduled_transaction': {
      const schedule = value('schedule');
      return {
        type: 'add_scheduled_transaction', name,
        ...(schedule === newSchedule ? { new_schedule: definition(value('schedule-name')) } : { schedule }),
        timing: value('timing') as Timing,
        transaction_type: value('transaction-type'),
        amount_expression: value('amount'),
      };
    }
    case 'trigger':
      return { type: 'add_trigger', name, trigger: value('trigger'), generated: value('generated'), amount_expression: value('amount') };
    case 'schedule':
      return { type: 'add_schedule', definition: definition(name) };
    case 'rate': {
      const to = all('tier-to');
      const rate = all('tier-rate');
      return { type: 'add_rate', name, tiers: all('tier-from').map((from, index) => ({ from, to: to[index], rate: rate[index] })) };
    }
  }
}

export function AccountAddRuleFields({ options, busy, onEdit }: {
  options: AccountTerms['overrideOptions'];
  busy: boolean;
  onEdit: () => void;
}) {
  const [kind, setKind] = useState<Kind>('scheduled_transaction');
  const [schedule, setSchedule] = useState(options.schedules[0] ?? newSchedule);
  const [tiers, setTiers] = useState([0]);
  const posting = kind === 'scheduled_transaction';
  const definesSchedule = kind === 'schedule' || (posting && schedule === newSchedule);
  const transactionTypes = options.transactionTypes.map(name => <option key={name} value={name}>{displayModelName(name)}</option>);

  return <>
    <div className="field-grid">
      <label>Rule kind<select name="rule-kind" disabled={busy} value={kind} onChange={event => setKind(event.target.value as Kind)}>
        <option value="scheduled_transaction">Scheduled posting</option>
        <option value="trigger">Trigger</option>
        <option value="schedule">Schedule</option>
        <option value="rate">Rate table</option>
      </select></label>
      <label>Rule name<input name="rule-name" required disabled={busy} /></label>
      {posting && <>
        <label>Schedule<select name="schedule" disabled={busy} value={schedule} onChange={event => setSchedule(event.target.value)}>
          {options.schedules.map(name => <option key={name} value={name}>{scheduleLabel(name)}</option>)}
          <option value={newSchedule}>New schedule…</option>
        </select></label>
        <label>Posting time<select name="timing" disabled={busy} defaultValue="EndOfDay">
          <option value="StartOfDay">Start of day</option>
          <option value="EndOfDay">End of day</option>
        </select></label>
        <label>Transaction type<select name="transaction-type" required disabled={busy}>{transactionTypes}</select></label>
      </>}
      {kind === 'trigger' && <>
        <label>Triggered by<select name="trigger" required disabled={busy}>{transactionTypes}</select></label>
        <label>Generates<select name="generated" required disabled={busy}>{transactionTypes}</select></label>
      </>}
      {(posting || kind === 'trigger') && <label>Amount formula<input name="amount" required disabled={busy} /></label>}
      {definesSchedule && <>
        {posting && <label>Schedule name<input name="schedule-name" required disabled={busy} /></label>}
        <label>Frequency<select name="frequency" disabled={busy} defaultValue="Daily">
          <option value="Daily">Daily</option>
          <option value="Monthly">Monthly</option>
          <option value="MonthEnd">Month end</option>
        </select></label>
        <label>Every<input name="every" type="number" min="1" step="1" defaultValue="1" required disabled={busy} /></label>
        <label>Starts on<input name="starts-on" defaultValue="account.start_date" required disabled={busy} /></label>
        {options.calendars.length > 0 && <label>Business-day adjustment<select name="adjustment" disabled={busy} defaultValue="AnyDay">
          {adjustments.map(name => <option key={name} value={name}>{name === 'AnyDay' ? 'None' : displayModelName(name)}</option>)}
        </select></label>}
      </>}
    </div>
    {definesSchedule && options.calendars.length > 0 && <fieldset className="actions" disabled={busy}>
      <legend>Schedule calendars (optional)</legend>
      {options.calendars.map(name => <label key={name} className="inline-checkbox">
        <input type="checkbox" name="calendar" value={name} /> {displayModelName(name)}
      </label>)}
    </fieldset>}
    {kind === 'rate' && <>
      <div className="table-scroll"><table>
        <thead><tr><th>Tier from</th><th>Tier to</th><th>Rate (decimal)</th><th></th></tr></thead>
        <tbody>{tiers.map((id, index) => <tr key={id}>
          <td><input name="tier-from" className="numeric-input" aria-label={'Start of tier ' + (index + 1)} defaultValue={id === 0 ? '0' : ''} inputMode="decimal" required disabled={busy} /></td>
          <td><input name="tier-to" className="numeric-input" aria-label={'End of tier ' + (index + 1)} defaultValue={id === 0 ? '1000000000000' : ''} inputMode="decimal" required disabled={busy} /></td>
          <td><input name="tier-rate" aria-label={'Rate for tier ' + (index + 1)} inputMode="decimal" required disabled={busy} /></td>
          <td><Button type="button" variant="outline" size="sm" disabled={busy || tiers.length === 1}
            onClick={() => { setTiers(tiers.filter(item => item !== id)); onEdit(); }}>Remove tier</Button></td>
        </tr>)}</tbody>
      </table></div>
      <div className="actions"><Button type="button" variant="outline" size="sm" disabled={busy}
        onClick={() => { setTiers([...tiers, Math.max(...tiers) + 1]); onEdit(); }}>Add tier</Button></div>
    </>}
  </>;
}
