import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { moveItem } from '../../../../lib/presentation-edit';
import { Button } from '../../../ui/button';

export interface Option { value: string; label: string }

/** A list the author orders with Move up/down, shortens with Remove and extends from the options not yet in it. */
export function OrderedList({ label, items, options, onChange, readOnly, scope, empty, tour }: {
  /** Anchor prefix: `<tour>:add` on the Add select and `<tour>:<value>:remove` on each Remove button. */
  tour?: string;
  label: string; items: string[]; options: Option[]; onChange: (items: string[]) => void; readOnly?: boolean;
  /** Added to each button name ("Move X up in <scope>") so that two lists never share one. */
  scope?: string; empty?: string;
}) {
  const nameOf = (value: string) => options.find(option => option.value === value)?.label ?? value;
  const free = options.filter(option => !items.includes(option.value));
  const where = scope ? ' in ' + scope : '';
  return <div role="group" aria-label={label} className="studio-ordered">
    {items.length === 0 && <p className="studio-muted">{empty ?? 'Nothing listed.'}</p>}
    <ol className="layout-fields">{items.map((item, index) => {
      const name = nameOf(item);
      return <li key={item}>
        <span>{name}</span>
        {!readOnly && <>
          <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move ${name} up${where}`} disabled={index === 0}
            onClick={() => onChange(moveItem(items, index, -1))}><ArrowUp /></Button>
          <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move ${name} down${where}`} disabled={index === items.length - 1}
            onClick={() => onChange(moveItem(items, index, 1))}><ArrowDown /></Button>
          <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove ${name}${where}`} data-tour={tour && `${tour}:${item}:remove`}
            onClick={() => onChange(items.filter((_, at) => at !== index))}><Trash2 /></Button>
        </>}
      </li>;
    })}</ol>
    {!readOnly && <select aria-label={'Add to ' + label} data-tour={tour && tour + ':add'} value="" disabled={free.length === 0}
      onChange={event => event.target.value && onChange([...items, event.target.value])}>
      <option value="">Add…</option>
      {free.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>}
  </div>;
}
