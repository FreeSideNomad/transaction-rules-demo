import type { ReactNode } from 'react';
import type { PublishedAccountType } from '../../account-api';
import { asConfiguration } from '../../lib/configuration-doc';
import {
  describeInstalment, describeRules, describeSchedule, describeSettings, type NameLabel,
} from '../../lib/configuration-summary';
import { toRateTables } from '../../lib/rate-tables';

/** Renders text between backticks as <code>. */
function Coded({ text }: { text: string }) {
  return <>{text.split('`').map((part, index) => index % 2 === 1 ? <code key={index}>{part}</code> : part)}</>;
}

const code = (expression: string | null | undefined) => <code>{expression ?? ''}</code>;

function Table({ caption, head, rows }: { caption: string; head: string[]; rows: ReactNode[][] }) {
  return <div className="table-scroll"><table>
    <caption>{caption}</caption>
    <thead><tr>{head.map(name => <th key={name}>{name}</th>)}</tr></thead>
    <tbody>{rows.map((cells, index) => <tr key={index}>{cells.map((cell, at) => <td key={at}>{cell}</td>)}</tr>)}</tbody>
  </table></div>;
}

export function ConfigurationSummary({ revision }: { revision: PublishedAccountType }) {
  const { display } = revision;
  const configuration = asConfiguration(revision.configuration);
  const lists = {
    position: display.positions, property: display.properties,
    date: display.dates, transaction: display.transaction_types,
  };
  const label: NameLabel = (kind, name) => {
    const found = lists[kind].find(item => item.name === name)?.label;
    return found && found !== name ? `${found} (${name})` : name;
  };
  const list = (title: string, items: { name: string; label: string }[]) => <div>
    <h3>{title}</h3>
    <ul className="summary-list">{items.map(item => <li key={item.name}>{item.label} ({item.name})</li>)}</ul>
  </div>;
  const rateTables = toRateTables(revision.configuration.rates);
  const instalment = configuration.instalment;
  const constraints = configuration.constraints ?? [];
  const settings = describeSettings(configuration);
  return <section className="panel">
    <div className="panel-head"><h2>Engine configuration</h2></div>
    <div className="panel-body">
      {list('Positions', display.positions)}
      {list('Properties', display.properties)}
      {list('Dates', display.dates)}
      {list('Transaction types', display.transaction_types)}
      {rateTables.length > 0 && <div>
        <h3>Rates</h3>
        <ul className="summary-list">{rateTables.map(table => <li key={table.name}>{table.name}</li>)}</ul>
      </div>}
      {configuration.schedule_types.length > 0 && <>
        <h3>Schedules</h3>
        <ul className="summary-list">{configuration.schedule_types.map(schedule =>
          <li key={schedule.name}><Coded text={describeSchedule(schedule)} /></li>)}</ul>
      </>}
      <Table caption="Transaction type rules" head={['Name', 'Rules', 'Precision', 'Kind', 'Validations']}
        rows={configuration.transaction_types.map(type => [
          <>{display.transaction_types.find(item => item.name === type.name)?.label ?? type.name} <code>{type.name}</code></>,
          describeRules(type.rules, label),
          type.maximum_precision ? 'Full' : 'Rounded to cents',
          type.frozen ? 'Frozen' : type.internal ? 'Internal' : '—',
          (type.validations ?? []).length === 0 ? '—' : <ul className="summary-list">{(type.validations ?? []).map(rule =>
            <li key={rule.name}>{rule.name}: {code(rule.expression)} — {rule.reason}</li>)}</ul>,
        ])} />
      {configuration.scheduled_transactions.length > 0 && <Table caption="Scheduled transactions" head={['Name', 'Schedule', 'Timing', 'Transaction type', 'Amount']}
        rows={configuration.scheduled_transactions.map(item => [
          item.name, item.schedule, item.timing === 'StartOfDay' ? 'Start of day' : 'End of day',
          label('transaction', item.transaction_type), code(item.amount_expression),
        ])} />}
      {configuration.triggered_transactions.length > 0 && <Table caption="Triggered transactions" head={['Name', 'When', 'Posts', 'Amount']}
        rows={configuration.triggered_transactions.map(item => [
          item.name, label('transaction', item.trigger), label('transaction', item.generated), code(item.amount_expression),
        ])} />}
      {instalment && <p><Coded text={describeInstalment(instalment, label)} /></p>}
      {constraints.length > 0 && <Table caption="Constraints" head={['Name', 'Expression', 'Reason']}
        rows={constraints.map(rule => [rule.name, code(rule.expression), rule.reason])} />}
      {settings.length > 0 && <ul className="summary-list">{settings.map(line => <li key={line}>{line}</li>)}</ul>}
    </div>
  </section>;
}
