import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { moveItem } from '../../lib/presentation-edit';
import { Button } from '../ui/button';

export function OrderedPicker({ label, items, options, onChange, disabled }: {
  label: string; items: string[]; options: { value: string; label: string }[]; onChange: (items: string[]) => void; disabled?: boolean;
}) {
  const nameOf = (value: string) => options.find(option => option.value === value)?.label ?? value;
  const free = options.filter(option => !items.includes(option.value));
  return <div role="group" aria-label={label}>
    <ol className="layout-fields">
      {items.map((item, index) => {
        const name = nameOf(item);
        return <li key={item + ':' + index}>
          <span>{name}</span>
          <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move ${name} up in ${label}`} disabled={disabled || index === 0}
            onClick={() => onChange(moveItem(items, index, -1))}><ArrowUp /></Button>
          <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move ${name} down in ${label}`} disabled={disabled || index === items.length - 1}
            onClick={() => onChange(moveItem(items, index, 1))}><ArrowDown /></Button>
          <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove ${name} from ${label}`} disabled={disabled}
            onClick={() => onChange(items.filter((_, at) => at !== index))}><Trash2 /></Button>
        </li>;
      })}
    </ol>
    <select aria-label={'Add to ' + label} value="" disabled={disabled || free.length === 0}
      onChange={event => event.target.value && onChange([...items, event.target.value])}>
      <option value="">Add…</option>
      {free.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  </div>;
}
