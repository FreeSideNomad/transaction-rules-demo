import { useState, type ReactNode } from 'react';
import type { AccountOperation, AccountPosting, AccountView } from '../account-api';
import { formatAmount, normalizeDecimal } from '../lib/account-money';
import { formatPositionAmount } from '../lib/position-amount';
import { childrenBySequence, movedPositions, parentOf } from '../lib/posting-tree';
import { originLabels, originOf, positionLabel, transactionLabel, type Display } from '../lib/presentation';
import { Button } from './ui/button';
import type { Instalment } from '../lib/instalments';

/** `featured` keeps the overview to the positions the Account Type features. Previews show them all.
 *  Amounts carry no currency code, since the screen around them names the account's currency once. Give `currency`
 *  only where two accounts sit side by side, and so may differ in currency. */
export function PositionSummary({ positions, currency, display, featured = false, instalment }: {
  positions: AccountView['positions']; currency?: string; display: Display; featured?: boolean;
  /** Leads the overview with the Account Type's summary instalment, as the Accounts list does. */
  instalment?: { label: string; amount: string };
}) {
  const shown = featured
    ? display.overview.featured_positions.flatMap(name => positions.filter(position => position.name === name))
    : positions;
  const money = (position: AccountView['positions'][number]) =>
    formatPositionAmount(display, position.name, position.amount, currency, position.fullPrecision);
  return <div className="metrics" data-tour="positions">{instalment && <section>
    <span>{instalment.label}</span><strong className="money">{formatAmount(instalment.amount)}</strong>
  </section>}{shown.map(position => <section key={position.name} data-tour={'position:' + position.name}>
    <span>{positionLabel(display, position.name)}</span><strong className="money">{money(position)}</strong>
  </section>)}</div>;
}

export function PagedRows<T>({ rows, columns, children, startAt }: {
  rows: T[];
  columns: ReactNode;
  children: (row: T, index: number) => ReactNode;
  /** Opens on the page of the first row this accepts. */
  startAt?: (row: T) => boolean;
}) {
  const perPage = 20;
  const [page, setPage] = useState(() => {
    const index = startAt ? rows.findIndex(startAt) : -1;
    return index < 0 ? 0 : Math.floor(index / perPage);
  });
  const count = Math.ceil(rows.length / perPage);
  const shown = Math.max(0, Math.min(page, count - 1));
  const start = shown * perPage;
  return <>
    <div className="table-scroll"><table>
      <thead>{columns}</thead>
      <tbody>{rows.slice(start, start + perPage).map((row, index) => children(row, start + index))}</tbody>
    </table></div>
    {count > 1 && <div className="panel-footer">
      <span>Page {shown + 1} of {count}</span>
      <div className="actions">
        <Button variant="outline" size="sm" disabled={!shown} onClick={() => setPage(shown - 1)}>Previous</Button>
        <Button variant="outline" size="sm" disabled={shown + 1 >= count} onClick={() => setPage(shown + 1)}>Next</Button>
      </div>
    </div>}
  </>;
}

const columnHeadings: Record<string, string> = {
  value_date: 'Value date', action_date: 'Action date', transaction_type: 'Posting', origin: 'Origin', amount: 'Amount',
};

/** The ledger columns of the Account Type. A running column shows when its position is traced. */
export function PostingTable({ rows, allRows = rows, display, operations = [], traces = [], currency, empty = 'No postings.' }: {
  rows: AccountPosting[]; allRows?: AccountPosting[]; display: Display; operations?: AccountOperation[]; traces?: AccountView['positions'];
  /** Names the currency in the Amount heading, where two accounts sit side by side. The amounts never carry it. */
  currency?: string; empty?: string;
}) {
  if (!rows.length) return <p className="empty">{empty}</p>;
  const adjustments = Object.assign({}, ...operations.map(operation => operation.adjustments)) as AccountOperation['adjustments'];
  const sorted = rows.toSorted((a, b) => (a.actionDate ?? '').localeCompare(b.actionDate ?? '') || a.valueDate.localeCompare(b.valueDate));
  const listed = display.ledger.columns.filter(column => !column.startsWith('running:') ||
    traces.some(position => 'running:' + position.name === column));
  // Positions traced from the menu without a column of their own follow the listed ones.
  const columns = [...listed, ...traces.map(position => 'running:' + position.name).filter(column => !listed.includes(column))];
  const children = childrenBySequence(allRows);
  const running = (column: string) => traces.find(position => 'running:' + position.name === column);

  function heading(column: string) {
    const position = running(column);
    if (position) return 'Running ' + positionLabel(display, position.name);
    return column === 'amount' && currency ? `Amount (${currency})` : columnHeadings[column];
  }

  function cell(column: string, row: AccountPosting) {
    const adjusted = row.adjustment ? adjustments[row.sequence] ?? row.legacyAdjustment : undefined;
    const position = running(column);
    if (position) {
      const amount = row.positions?.[position.name];
      return amount === undefined ? '—' : formatPositionAmount(display, position.name, amount, undefined, position.fullPrecision);
    }
    switch (column) {
      case 'value_date': return row.valueDate;
      case 'action_date': return row.actionDate ?? '—';
      case 'transaction_type': {
        const triggered = children.get(row.sequence) ?? [];
        const parent = parentOf(allRows, row);
        return <>{transactionLabel(display, row.type)}{adjusted && <details>
          <summary>Adjustment details</summary>
          Previously {formatAmount(adjusted.previousAmount, { precision: row.fullPrecision ? 'full' : 'standard' })} · Recalculated {formatAmount(adjusted.recalculatedAmount, { precision: row.fullPrecision ? 'full' : 'standard' })}
        </details>}{triggered.length > 0 && <details>
          <summary>Triggered postings ({triggered.length})</summary>
          <ul>{triggered.map(child => <li key={child.sequence}>
            {[transactionLabel(display, child.type) + ' ' + formatAmount(child.amount, { precision: child.fullPrecision ? 'full' : 'standard' }),
              movedPositions(allRows, child).map(name => positionLabel(display, name)).join(', ')].filter(Boolean).join(' · ')}
          </li>)}</ul>
        </details>}{parent && <span className="posting-parent">Triggered by {transactionLabel(display, parent.type)}</span>}</>;
      }
      case 'origin': return originLabels[originOf(row)];
      default: return formatAmount(row.amount, { precision: row.fullPrecision ? 'full' : 'standard' });
    }
  }

  const cellClass = (column: string) =>
    column === 'value_date' || column === 'action_date' ? 'date-text'
      : column === 'amount' || column.startsWith('running:') ? 'numeric' : undefined;

  return <PagedRows rows={sorted} columns={<tr>{columns.map(column =>
    <th key={column} className={column === 'amount' || column.startsWith('running:') ? 'numeric' : undefined}>{heading(column)}</th>)}</tr>}>
    {row => <tr key={row.sequence}>{columns.map(column =>
      <td key={column} className={cellClass(column)}>{cell(column, row)}</td>)}</tr>}
  </PagedRows>;
}

export type { Instalment };

export function OverrideSchedule({ before, after }: { before: Instalment[]; after: Instalment[] }) {
  const previous = new Map(before.map(row => [row.date, row.amount]));
  const revised = new Map(after.map(row => [row.date, row.amount]));
  const dates = [...new Set([...previous.keys(), ...revised.keys()])].sort()
    .filter(date => {
      const old = previous.get(date);
      const next = revised.get(date);
      return old === undefined || next === undefined || normalizeDecimal(old) !== normalizeDecimal(next);
    });
  return <>
    <div className="panel-body"><h3>Revised instalment schedule</h3>
      <p>{dates.length ? dates.length + ' changed instalments' : 'No instalment amounts changed.'}</p>
    </div>
    {dates.length > 0 && <PagedRows rows={dates}
      columns={<tr><th>Due date</th><th className="numeric">Previous</th><th className="numeric">Revised</th></tr>}>
      {date => <tr key={date}><td className="date-text">{date}</td>
        {[previous.get(date), revised.get(date)].map((amount, index) => <td key={index} className="numeric">
          {amount === undefined ? '—' : formatAmount(amount)}
        </td>)}
      </tr>}
    </PagedRows>}
  </>;
}
