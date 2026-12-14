import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { addGroup, moveGroup, removeGroup, updateGroup } from '../../lib/presentation-edit';
import type { Group, Presentation } from '../../lib/presentation-doc';
import { Button } from '../ui/button';
import { DiagnosticText } from './diagnostics-context';

function swap(ids: string[], index: number, delta: -1 | 1) {
  const target = index + delta;
  if (target < 0 || target >= ids.length) return ids;
  const next = [...ids];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function LayoutEditor({ document, onChange, disabled }: { document: Presentation; onChange: (next: Presentation) => void; disabled: boolean }) {
  const fields = document.opening?.fields ?? [];
  const layout = document.opening?.layout ?? [];
  const labelOf = (id: string) => fields.find(field => field.id === id)?.label ?? id;
  const grouped = new Set(layout.flatMap(group => group.fields));
  const free = fields.filter(field => !grouped.has(field.id));
  const edit = (index: number, patch: Partial<Group>) => onChange(updateGroup(document, index, patch));

  return <>
    {layout.length === 0 && <p className="hint">Without sections the form shows every field in order.</p>}
    {layout.map((group, index) => {
      const n = index + 1;
      return <div key={index} className="layout-group">
        <div className="actions">
          <input aria-label={`Title for section ${n}`} value={group.title ?? ''} disabled={disabled}
            onChange={event => edit(index, { title: event.target.value })} />
          <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move section ${n} up`} disabled={disabled || index === 0}
            onClick={() => onChange(moveGroup(document, index, -1))}><ArrowUp /></Button>
          <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move section ${n} down`} disabled={disabled || index === layout.length - 1}
            onClick={() => onChange(moveGroup(document, index, 1))}><ArrowDown /></Button>
          <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove section ${n}`} disabled={disabled}
            onClick={() => onChange(removeGroup(document, index))}><Trash2 /></Button>
        </div>
        <ol className="layout-fields">
          {group.fields.map((id, at) => {
            const label = labelOf(id);
            return <li key={id}>
              <span>{label}</span>
              <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move ${label} up in section ${n}`} disabled={disabled || at === 0}
                onClick={() => edit(index, { fields: swap(group.fields, at, -1) })}><ArrowUp /></Button>
              <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move ${label} down in section ${n}`} disabled={disabled || at === group.fields.length - 1}
                onClick={() => edit(index, { fields: swap(group.fields, at, 1) })}><ArrowDown /></Button>
              <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove ${label} from section ${n}`} disabled={disabled}
                onClick={() => edit(index, { fields: group.fields.filter(item => item !== id) })}><Trash2 /></Button>
            </li>;
          })}
        </ol>
        <select aria-label={`Add field to section ${n}`} value="" disabled={disabled || free.length === 0}
          onChange={event => event.target.value && edit(index, { fields: [...group.fields, event.target.value] })}>
          <option value="">Add field…</option>
          {free.map(field => <option key={field.id} value={field.id}>{field.label || field.id}</option>)}
        </select>
        <DiagnosticText pointer={'/opening/layout/' + index} deep />
      </div>;
    })}
    <div className="actions">
      <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => onChange(addGroup(document))}><Plus /> Add section</Button>
    </div>
  </>;
}
