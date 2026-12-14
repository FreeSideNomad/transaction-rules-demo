import { useEffect, useState } from 'react';
import { engine, savedSavingsPayload, type SavingsSnapshot, type SavingsTerms as Terms } from '../engine-api';
import { Button } from './ui/button';

const ruleLabels = {
  rate: 'Rate table',
  schedule: 'Schedule',
  scheduled_transaction: 'Scheduled transaction',
  trigger: 'Trigger',
};

const sourceLabels: Record<string, string> = {
  product: 'Account type',
  account: 'Account rule',
  replacement: 'Account replacement',
  unknown: 'Unknown source',
};

export function SavingsTerms({ snapshot, onChangeMargin, onInspect }: {
  snapshot: SavingsSnapshot;
  onChangeMargin: (trigger: HTMLButtonElement, date: string, value: string) => void;
  onInspect: (sequence: string, trigger: HTMLButtonElement) => void;
}) {
  const [selectedDate, setSelectedDate] = useState('');
  const [result, setResult] = useState<{ snapshot: SavingsSnapshot; date: string; terms: Terms }>();
  const [error, setError] = useState('');
  const date = selectedDate || snapshot.openDate;
  const terms = result?.snapshot === snapshot && result.date === date ? result.terms : undefined;

  useEffect(() => {
    let active = true;
    void engine.call('inspect_savings_terms', { ...savedSavingsPayload(snapshot), date })
      .then(data => { if (active) { setResult({ snapshot, date, terms: data }); setError(''); } })
      .catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [snapshot, date]);

  const margin = terms?.properties.find(property => property.name === 'margin');
  const effectiveMargin = margin?.active;
  const marginChanges = snapshot.operations.filter(operation => operation.kind === 'margin');
  const postings = new Map(snapshot.ledger.map(row => [row.sequence, row]));

  return <>
    <section className="panel" aria-labelledby="savings-properties-heading">
      <div className="panel-head">
        <div><h2 id="savings-properties-heading">Account properties</h2><p>View the values in effect on a selected date.</p></div>
        <label>As-of date<input type="date" value={date} min={terms?.openedOn} required
          onChange={event => { setError(''); setSelectedDate(event.target.value); }} /></label>
      </div>
      {error ? <p className="empty" role="alert">{error}</p> : !terms ? <p className="empty" role="status">Loading effective terms…</p> : <>
        {effectiveMargin && <div className="panel-body terms-summary">
          <div><h3>Interest margin</h3><p>
            <strong>{effectiveMargin.value}</strong> annual (decimal), effective {effectiveMargin.effectiveFrom}
          </p></div>
          <Button variant="outline" onClick={event => onChangeMargin(event.currentTarget, date, effectiveMargin.value)}>
            Set dated value
          </Button>
        </div>}
        {margin && <div className="table-scroll"><table>
          <caption className="sr-only">Interest margin value history</caption>
          <thead><tr><th>Effective from</th><th>Status as of {date}</th><th className="numeric">Annual margin (decimal)</th></tr></thead>
          <tbody>{margin.timeline.map(row => <tr key={row.effectiveFrom}>
            <td className="date-text">{row.effectiveFrom}</td>
            <td>{row.effectiveFrom === margin.active?.effectiveFrom ? 'In effect' :
              row.effectiveFrom > date ? 'Future' : 'Superseded'}</td>
            <td className="numeric">{row.value}</td>
          </tr>)}</tbody>
        </table></div>}
      </>}
    </section>
    {marginChanges.length > 0 && <section className="panel" aria-labelledby="savings-property-changes-heading">
      <div className="panel-head"><h2 id="savings-property-changes-heading">Interest margin changes</h2></div>
      <div className="table-scroll"><table>
        <thead><tr><th>Effective from</th><th>Action date</th><th className="numeric">New margin</th><th>Replay</th></tr></thead>
        <tbody>{marginChanges.map((operation, index) => {
          const adjustments = operation.postings.filter(sequence => postings.get(sequence)?.adjustment);
          return <tr key={index}>
            <td className="date-text">{operation.valueDate}</td><td className="date-text">{operation.actionDate}</td>
            <td className="numeric">{operation.input}</td>
            <td>{adjustments.length > 0 ?
              <button type="button" className="posting-link" onClick={event => onInspect(adjustments[0], event.currentTarget)}>
                View {adjustments.length} {adjustments.length === 1 ? 'adjustment' : 'adjustments'}
              </button> : operation.valueDate < operation.actionDate ? 'No adjustments' : 'Prospective'}</td>
          </tr>;
        })}</tbody>
      </table></div>
    </section>}
    {terms && <section className="panel" aria-labelledby="savings-rules-heading">
      <div className="panel-head"><h2 id="savings-rules-heading">Resolved rules</h2><span className="date-text">{date}</span></div>
      <div className="table-scroll"><table>
        <thead><tr><th>Rule</th><th>Type</th><th>Source</th></tr></thead>
        <tbody>{terms.rules.map(rule => <tr key={rule.kind + ':' + rule.name}>
          <td>{rule.name}</td><td>{ruleLabels[rule.kind]}</td>
          <td>{sourceLabels[rule.source] ?? rule.source}{rule.ruleId && ' · ' + rule.ruleId}</td>
        </tr>)}</tbody>
      </table></div>
    </section>}
  </>;
}
