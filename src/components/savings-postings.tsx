import { ArrowUp, Check, ChevronDown, ChevronRight, SlidersHorizontal } from 'lucide-react';
import { DropdownMenu, Popover } from 'radix-ui';
import { useState, type ReactNode } from 'react';
import type { Posting, SavingsOperation, SavingsPosition, SavingsSnapshot } from '../engine-api';
import { Button } from './ui/button';
import {
  availablePositions, noHistoryFilters, positionAmount, positionLabels, postingName, postingOrigin,
  tracedPostingHistory, type HistoryFilters,
} from '../lib/savings-history';

function PositionTraceMenu({ selected, toggle }: { selected: SavingsPosition[]; toggle: (position: SavingsPosition) => void }) {
  return <DropdownMenu.Root>
    <DropdownMenu.Trigger asChild>
      <Button variant="outline" size="sm">Traced positions ({selected.length}) <ChevronDown aria-hidden="true" /></Button>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content className="position-menu" align="end" sideOffset={5}>
        {availablePositions.map(position => <DropdownMenu.CheckboxItem key={position} className="position-menu-item"
          checked={selected.includes(position)} onCheckedChange={() => toggle(position)} onSelect={event => event.preventDefault()}>
          <span className="position-menu-check"><DropdownMenu.ItemIndicator><Check size={13} /></DropdownMenu.ItemIndicator></span>
          {positionLabels[position]}
        </DropdownMenu.CheckboxItem>)}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>;
}

function HistoryFilterMenu({ ledger, filters, onChange }: {
  ledger: Posting[];
  filters: HistoryFilters;
  onChange: (filters: HistoryFilters) => void;
}) {
  const types = [...new Map(ledger.map(row => [row.type, postingName(row)]))];
  const origins = [...new Set(ledger.map(postingOrigin))];
  const count = Object.values(filters).filter(Boolean).length;
  return <Popover.Root>
    <Popover.Trigger asChild>
      <Button variant="outline" size="sm"><SlidersHorizontal aria-hidden="true" />{count ? 'Filters (' + count + ')' : 'Filters'}</Button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content className="history-filter-menu" aria-label="Posting history filters" align="end" sideOffset={5}>
        <div className="field-grid">
          <label>Value date from<input type="date" value={filters.from} max={filters.through || undefined}
            onChange={event => onChange({ ...filters, from: event.target.value })} /></label>
          <label>Value date through<input type="date" value={filters.through} min={filters.from || undefined}
            onChange={event => onChange({ ...filters, through: event.target.value })} /></label>
          <label>Posting type<select value={filters.type} onChange={event => onChange({ ...filters, type: event.target.value })}>
            <option value="">All types</option>{types.map(([type, name]) => <option key={type} value={type}>{name}</option>)}
          </select></label>
          <label>Origin<select value={filters.origin} onChange={event => onChange({ ...filters, origin: event.target.value })}>
            <option value="">All origins</option>{origins.map(origin => <option key={origin}>{origin}</option>)}
          </select></label>
        </div>
        <Button variant="ghost" size="sm" disabled={!count} onClick={() => onChange(noHistoryFilters)}>Clear filters</Button>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}

export function PostingTable({ rows, positions = [], totals, onInspect }: {
  rows: Posting[];
  positions?: SavingsPosition[];
  totals?: SavingsSnapshot;
  onInspect?: (sequence: string, trigger: HTMLButtonElement) => void;
}) {
  return <div className="table-scroll"><table>
    <thead><tr><th>Value date</th><th aria-sort={totals ? 'ascending' : undefined} title={totals ? 'Action date and then value date, oldest first' : undefined}>
      <span className="posting-sort-label">Action date {totals && <ArrowUp size={13} aria-hidden="true" />}</span></th><th>Posting</th><th>Origin</th><th className="numeric">Amount (USD)</th>
      {positions.map(position => <th key={position} className="numeric" title="Running total in posting order">{positionLabels[position]}</th>)}
    </tr></thead>
    <tbody>{rows.length ? rows.map(row => <tr key={row.sequence}>
      <td className="date-text">{row.valueDate}</td>
      <td className="date-text">{row.actionDate ?? <span aria-label="Action date not recorded">—</span>}</td>
      <td>{onInspect
        ? <button type="button" className="posting-link" aria-label={`Inspect ${postingName(row)}, value date ${row.valueDate}, posting ${row.sequence}`}
          onClick={event => onInspect(row.sequence, event.currentTarget)}>{postingName(row)} <ChevronRight size={13} aria-hidden="true" /></button>
        : postingName(row)}</td>
      <td>{row.adjustment ? <span className="badge" data-tone="adjustment">Adjustment</span> : postingOrigin(row)}</td>
      <td className="numeric">{positionAmount(row.amount)}</td>
      {positions.map(position => <td key={position} className="numeric">{positionAmount(row.positions[position])}</td>)}
    </tr>) : <tr><td colSpan={5 + positions.length}>No postings match this view.</td></tr>}</tbody>
    {totals && positions.length > 0 && <tfoot><tr>
      <th scope="row" colSpan={5}>Current position totals (USD)</th>
      {positions.map(position => <td key={position} className="numeric">{positionAmount(totals[position])}</td>)}
    </tr></tfoot>}
  </table></div>;
}

export function SavingsLedger({ snapshot, onlyAdjustments, setOnlyAdjustments, onInspect }: {
  snapshot: SavingsSnapshot | undefined;
  onlyAdjustments: boolean;
  setOnlyAdjustments: (value: boolean) => void;
  onInspect: (sequence: string, trigger: HTMLButtonElement) => void;
}) {
  const [positions, setPositions] = useState<SavingsPosition[]>(['balance']);
  const [filters, setFilters] = useState(noHistoryFilters);
  const ledger = snapshot?.ledger ?? [];
  const rows = tracedPostingHistory(ledger, positions, onlyAdjustments, filters);
  return <section className="panel">
    <div className="panel-head">
      <div><h2>Posting history</h2><p>{rows.length} matching {rows.length === 1 ? 'posting' : 'postings'}</p></div>
      <div className="actions">
        <PositionTraceMenu selected={positions} toggle={position => setPositions(selected => selected.includes(position)
          ? selected.filter(candidate => candidate !== position)
          : availablePositions.filter(candidate => candidate === position || selected.includes(candidate)))} />
        <div className="segments" aria-label="Filter traced postings">
          <button aria-pressed={!onlyAdjustments} onClick={() => setOnlyAdjustments(false)}>All</button>
          <button aria-pressed={onlyAdjustments} onClick={() => setOnlyAdjustments(true)}>Adjustments</button>
        </div>
          <HistoryFilterMenu ledger={ledger} filters={filters} onChange={setFilters} />
      </div>
    </div>
    {snapshot ? <PostingTable rows={rows} positions={positions} totals={snapshot} onInspect={onInspect} />
      : <p className="empty">Loading account history…</p>}
  </section>;
}

function DetailFacts({ entries }: { entries: [string, ReactNode][] }) {
  return <dl className="posting-facts">{entries.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

const operationLabels = { deposit: 'Deposit', withdrawal: 'Withdrawal', margin: 'Interest margin change', day_end: 'Day end' };

export function ReplayDetails({ operation, ledger }: { operation: SavingsOperation; ledger: Posting[] }) {
  if (operation.valueDate >= operation.actionDate) return null;
  const rows = ledger.filter(row => operation.adjustments[row.sequence]);
  return <section className="replay-details">
    <h3>Backdated replay</h3>
    <p>{operationLabels[operation.kind]}{operation.input && (operation.kind === 'margin'
      ? ' to ' + operation.input + ' annual (decimal)'
      : ' of USD ' + positionAmount(operation.input))} effective {operation.valueDate}, applied on {operation.actionDate}.
      The engine replayed the account from the value date through the action date.</p>
    {rows.length ? <div className="table-scroll"><table className="adjustment-breakdown">
      <thead><tr><th>Value date</th><th className="numeric">Previously posted</th><th className="numeric">Recalculated</th><th className="numeric">Adjustment</th></tr></thead>
      <tbody>{rows.map(row => {
        const amounts = operation.adjustments[row.sequence];
        return <tr key={row.sequence}><td className="date-text">{row.valueDate}</td>
          <td className="numeric">{positionAmount(amounts.previousAmount)}</td>
          <td className="numeric">{positionAmount(amounts.recalculatedAmount)}</td>
          <td className="numeric">{positionAmount(row.amount)}</td>
        </tr>;
      })}</tbody>
    </table></div> : <p>The replay produced no adjustment postings.</p>}
    {operation.frozenPostings.length > 0 && <p>Frozen postings preserved: {operation.frozenPostings.map(sequence => '#' + sequence).join(', ')}.</p>}
  </section>;
}

export function PostingDetails({ snapshot, sequence, onSelect }: {
  snapshot: SavingsSnapshot;
  sequence: string;
  onSelect: (sequence: string) => void;
}) {
  const index = snapshot.ledger.findIndex(row => row.sequence === sequence);
  if (index < 0) return <p className="empty">This posting is unavailable.</p>;
  const posting = snapshot.ledger[index];
  const previous = snapshot.ledger[index - 1]?.positions;
  const operation = snapshot.operations.find(candidate => candidate.postings.includes(sequence));
  const proof = operation?.adjustments[sequence] ?? posting.legacyAdjustment;
  const related = snapshot.ledger.filter(row => row.sequence !== sequence &&
    (operation?.postings.includes(row.sequence) || row.sequence === posting.parent || row.parent === sequence ||
      (posting.parent !== null && row.parent === posting.parent)));
  const changed = availablePositions.filter(position =>
    positionAmount(previous?.[position] ?? '0') !== positionAmount(posting.positions[position]));
  return <div className="posting-detail-body">
    <DetailFacts entries={[
      ['Posting', postingName(posting)],
      ['Reference', '#' + sequence],
      ['Value date', posting.valueDate],
      ['Action date', posting.actionDate ?? 'Unavailable'],
      ['Origin', postingOrigin(posting) + (posting.frozen ? ' · Frozen' : '')],
      ['Amount (USD)', positionAmount(posting.amount)],
    ]} />
    {changed.length > 0 && <section className="replay-details">
      <h3>Positions in posting order</h3>
      <div className="table-scroll"><table className="adjustment-breakdown">
        <thead><tr><th>Position</th><th className="numeric">Before (USD)</th><th className="numeric">After (USD)</th></tr></thead>
        <tbody>{changed.map(position => <tr key={position}><td>{positionLabels[position]}</td>
          <td className="numeric">{positionAmount(previous?.[position] ?? '0')}</td>
          <td className="numeric">{positionAmount(posting.positions[position])}</td>
        </tr>)}</tbody>
      </table></div>
    </section>}
    {proof && <p className="notice detail-note">For value date {posting.valueDate}, this posting records the difference between USD {positionAmount(proof.previousAmount)} previously posted and USD {positionAmount(proof.recalculatedAmount)} recalculated.</p>}
    {posting.adjustment && !proof && <p className="hint">This older adjustment has a recorded amount and related postings where available.</p>}
    {operation && <ReplayDetails operation={operation} ledger={snapshot.ledger} />}
    {related.length > 0 && <section className="replay-details">
      <h3>Related postings</h3>
      <ul className="related-postings">{related.map(row => <li key={row.sequence}>
        <button type="button" className="posting-link" onClick={() => onSelect(row.sequence)}>
          <span>{postingName(row)} · #{row.sequence}{row.sequence === posting.parent ? ' · Source' : row.adjustment ? ' · Adjustment' : ''}</span>
          <span className="date-text">{row.valueDate}</span>
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      </li>)}</ul>
    </section>}
  </div>;
}
