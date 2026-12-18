import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { DropdownMenu } from 'radix-ui';
import { MoreHorizontal, Plus } from 'lucide-react';
import { Button } from '../../ui/button';
import { DiagnosticBadge } from './diagnostic-badge';
import { useDiagnostics } from '../diagnostics-context';

export type MenuItem = { label: string; onSelect: () => void; disabled?: boolean; reason?: string; tour?: string };
export type Column<Row> = { key: string; header: string; width: string; cell: (row: Row, index: number) => ReactNode; numeric?: boolean };

function RowMenu({ label, items, tour }: { label: string; items: MenuItem[]; tour?: string }) {
  return <DropdownMenu.Root>
    <DropdownMenu.Trigger asChild>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={label} data-tour={tour}><MoreHorizontal /></Button>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content className="studio-menu" align="end" sideOffset={4}>
        {items.map(item => <DropdownMenu.Item key={item.label} className="studio-menu-item" disabled={item.disabled} data-tour={item.tour}
          onSelect={item.onSelect}>
          <span>{item.label}</span>
          {item.disabled && item.reason && <small>{item.reason}</small>}
        </DropdownMenu.Item>)}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>;
}

export function EditableTable<Row>({ label, columns, rows, rowKey, rowTour, rowMenuTour, onAdd, addLabel = 'Add', addTour, rowMenu, readOnly, empty, wide }:
  { label: string; columns: Column<Row>[]; rows: Row[]; rowKey: (row: Row, i: number) => string; rowTour?: (row: Row) => string; rowMenuTour?: (row: Row) => string;
    onAdd?: () => void; addLabel?: string; addTour?: string; rowMenu?: (row: Row, i: number) => MenuItem[]; readOnly?: boolean; empty?: ReactNode;
    /** Read-only summaries that need room: the table keeps a minimum width and scrolls sideways when the screen is narrower. */
    wide?: boolean }) {
  const onKeyDown = (event: KeyboardEvent<HTMLTableSectionElement>) => {
    const input = event.target as HTMLElement;
    if (!(input instanceof HTMLInputElement || input instanceof HTMLSelectElement)) return;
    if (event.key === 'Enter') {
      if (event.nativeEvent.isComposing) return;
      event.preventDefault(); input.blur(); input.focus(); return; }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (input instanceof HTMLSelectElement) return;
    const cell = input.closest('td'), row = cell?.parentElement as HTMLTableRowElement | null;
    const target = (event.key === 'ArrowDown' ? row?.nextElementSibling : row?.previousElementSibling) as HTMLTableRowElement | null;
    const next = target?.cells[cell!.cellIndex]?.querySelector<HTMLElement>('input, select');
    if (next) { event.preventDefault(); next.focus(); }
  };
  const add = onAdd && !readOnly && <Button type="button" variant="outline" onClick={onAdd} data-tour={addTour}><Plus />{addLabel}</Button>;
  if (!rows.length && empty) return <div className="studio-empty">{empty}{add}</div>;
  return <div className="table-scroll"><table className={wide ? 'studio-table studio-table-wide' : 'studio-table'} aria-label={label}>
    <thead><tr>{columns.map(c => <th key={c.key} scope="col" style={{ width: c.width }} className={c.numeric ? 'numeric' : undefined}>{c.header}</th>)}
      {rowMenu && !readOnly && <th scope="col" style={{ width: '48px' }}><span className="sr-only">Actions</span></th>}</tr></thead>
    <tbody onKeyDown={onKeyDown}>{rows.map((row, i) => <tr key={rowKey(row, i)} data-tour={rowTour?.(row)}>
      {columns.map(c => <td key={c.key} className={c.numeric ? 'numeric' : undefined}>{c.cell(row, i)}</td>)}
      {rowMenu && !readOnly && <td><RowMenu label={'More for row ' + (i + 1)} items={rowMenu(row, i)} tour={rowMenuTour?.(row)} /></td>}
    </tr>)}</tbody>
  </table>{add && <div className="studio-table-add">{add}</div>}</div>;
}

/** A text input that commits on blur (Enter blurs it through the table) and shows the engine's problems at `pointer`. */
export function TextCell({ label, value, onCommit, pointer, mono, readOnly, tour, inputMode }:
  { label: string; value: string; onCommit: (v: string) => void; pointer?: string; mono?: boolean; readOnly?: boolean; tour?: string;
    inputMode?: 'decimal' | 'numeric' }) {
  const [local, setLocal] = useState(value);
  useEffect(() => setLocal(value), [value]);
  const { props } = useDiagnostics(pointer);
  if (readOnly) return <span className={mono ? 'mono' : undefined} data-tour={tour}>{value}</span>;
  return <>
    <input aria-label={label} value={local} inputMode={inputMode} className={mono ? 'mono' : undefined} data-tour={tour}
      {...props}
      onChange={event => setLocal(event.target.value)}
      onBlur={() => { if (local !== value) onCommit(local); }} />
    {pointer && <DiagnosticBadge pointer={pointer} />}
  </>;
}
