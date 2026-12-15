import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { Configuration } from '../../lib/configuration-doc';
import {
  addName, addRate, removeName, removeRate, setReplayMinimum, setSettings, type NameListKey,
} from '../../lib/configuration-edit';
import { rename, type NameKind } from '../../lib/configuration-rename';
import { jsonPointer, type Presentation } from '../../lib/presentation-doc';
import { Button } from '../ui/button';
import { DiagnosticText, useDiagnostics } from './diagnostics-context';

export type Renamed = { configuration: Configuration; presentation: Presentation | undefined };
interface Shared {
  c: Configuration; document: Presentation | undefined; disabled: boolean;
  onChange: (next: Configuration) => void;
  /** Returns the reason the rename was not applied, or nothing when it was. */
  onRename: (next: Renamed) => string | void;
}

/** One name with its Rename flow: an input with Save and Cancel, and the refusal shown beneath it. */
export function NameCell({ kind, noun, name, pointer, c, document, disabled, onRename }: Pick<Shared, 'c' | 'document' | 'disabled' | 'onRename'> & {
  kind: NameKind; noun: string; name: string; pointer: string;
}) {
  const [draft, setDraft] = useState<string>();
  const [problem, setProblem] = useState('');
  const diagnostic = useDiagnostics(pointer);
  const save = () => {
    const result = rename(c, document, kind, name, draft ?? name);
    if ('problem' in result) { setProblem(result.problem); return; }
    const refused = onRename(result);
    if (refused) { setProblem(refused); return; }
    setDraft(undefined);
    setProblem('');
  };
  const cancel = () => { setDraft(undefined); setProblem(''); };
  if (draft === undefined) {
    return <>
      <span className="name-text">{name}</span>
      <Button type="button" variant="outline" size="xs" aria-label={`Rename ${noun} ${name}`} disabled={disabled} aria-describedby={diagnostic.props['aria-describedby']}
        onClick={() => setDraft(name)}>Rename</Button>
      <DiagnosticText pointer={pointer} />
    </>;
  }
  return <>
    <input type="text" aria-label={`New name for ${noun} ${name}`} value={draft} autoFocus {...diagnostic.props} aria-invalid={problem || diagnostic.messages.length ? true : undefined}
      onChange={event => { setDraft(event.target.value); setProblem(''); }}
      onKeyDown={event => {
        if (event.key === 'Enter') { event.preventDefault(); save(); }
        if (event.key === 'Escape') cancel();
      }} />
    <Button type="button" size="xs" onClick={save}>Save</Button>
    <Button type="button" variant="ghost" size="xs" onClick={cancel}>Cancel</Button>
    {problem && <small className="field-error" role="alert">{problem}</small>}
    <DiagnosticText pointer={pointer} />
  </>;
}

function ReplayMinimum({ c, name, disabled, onChange }: Pick<Shared, 'c' | 'disabled' | 'onChange'> & { name: string }) {
  const pointer = jsonPointer('configuration', 'replay_minimums', name);
  const { props } = useDiagnostics(pointer);
  return <label className="inline-field">
    <span className="sr-only">{`Replay minimum for ${name}`}</span>
    <input type="text" inputMode="decimal" placeholder="Replay minimum" aria-label={`Replay minimum for ${name}`}
      value={c.replay_minimums?.[name] ?? ''} disabled={disabled} {...props}
      onChange={event => onChange(setReplayMinimum(c, name, event.target.value === '' ? undefined : event.target.value))} />
    <DiagnosticText pointer={pointer} />
  </label>;
}

function NameList({ title, noun, listKey, kind, add, withMinimum, ...shared }: Shared & {
  title: string; noun: string; listKey: NameListKey; kind: 'position' | 'property' | 'date'; add: string; withMinimum?: boolean;
}) {
  const { c, disabled, onChange } = shared;
  return <section aria-label={title} className="names-section">
    <h3>{title}</h3>
    <ul className="names-list">
      {c[listKey].map((name, index) => <li key={index} className="names-row">
        <NameCell kind={kind} noun={noun} name={name} pointer={`/configuration/${listKey}/${index}`} {...shared} />
        {withMinimum && <ReplayMinimum c={c} name={name} disabled={disabled} onChange={onChange} />}
        <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove ${noun} ${name}`} disabled={disabled}
          onClick={() => onChange(removeName(c, listKey, index))}><Trash2 /></Button>
      </li>)}
    </ul>
    <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => onChange(addName(c, listKey))}><Plus />{add}</Button>
  </section>;
}

const integer = /^\d+$/;

/** A non-negative whole-number field; characters that would not make one are ignored as typed. */
function WholeNumber({ label, pointer, value, disabled, onValue }: {
  label: string; pointer: string; value: number | null | undefined; disabled: boolean; onValue: (next: number | null) => void;
}) {
  const { props } = useDiagnostics(pointer);
  return <label className="note-field">{label}
    <input type="text" inputMode="numeric" value={value == null ? '' : String(value)} disabled={disabled} {...props}
      onChange={event => {
        const v = event.target.value.trim();
        if (v === '' || integer.test(v)) onValue(v === '' ? null : Number(v));
      }} />
    <DiagnosticText pointer={pointer} />
  </label>;
}

function Settings({ c, disabled, onChange }: Pick<Shared, 'c' | 'disabled' | 'onChange'>) {
  const [compatible, setCompatible] = useState<string>();
  const shown = compatible ?? (c.compatible_versions ?? []).join(', ');
  const compatibleProps = useDiagnostics('/configuration/compatible_versions', true).props;
  return <section aria-label="Settings" className="names-section">
    <h3>Settings</h3>
    <WholeNumber label="Version" pointer="/configuration/version" value={c.version} disabled={disabled} onValue={version => onChange(setSettings(c, { version }))} />
    <label className="note-field">Compatible versions
      <input type="text" value={shown} disabled={disabled} {...compatibleProps}
        onChange={event => {
          const text = event.target.value;
          setCompatible(text);
          const parts = text.split(',').map(part => part.trim()).filter(part => part !== '');
          if (parts.every(part => integer.test(part))) onChange(setSettings(c, { compatible_versions: parts.length ? parts.map(Number) : null }));
        }}
        onBlur={() => setCompatible(undefined)} />
      <DiagnosticText pointer="/configuration/compatible_versions" deep />
    </label>
    <WholeNumber label="Back-value days" pointer="/configuration/max_back_value_days" value={c.max_back_value_days} disabled={disabled}
      onValue={max_back_value_days => onChange(setSettings(c, { max_back_value_days }))} />
  </section>;
}

function AccountTypeName({ c, readOnly, disabled, onChange }: Pick<Shared, 'c' | 'disabled' | 'onChange'> & { readOnly: boolean }) {
  const pointer = '/configuration/name';
  const { props } = useDiagnostics(pointer);
  return <div className="names-section">
    <label className="note-field">Name
      <input type="text" aria-label="Account Type name" value={c.name} readOnly={readOnly} disabled={disabled} {...props}
        onChange={event => onChange({ ...c, name: event.target.value })} />
    </label>
    {readOnly && <p className="hint">The name is the lineage; it cannot change in a new revision.</p>}
    <DiagnosticText pointer={pointer} />
  </div>;
}

export function NamesEditor({ configuration: c, document, busy, onChange, onRename, ratesHref, nameReadOnly, confirmLeave }: {
  configuration: Configuration; document: Presentation | undefined; busy: boolean;
  onChange: (next: Configuration) => void; onRename: (next: Renamed) => string | void; ratesHref?: string; nameReadOnly?: boolean; confirmLeave: () => boolean;
}) {
  const shared = { c, document, disabled: busy, onChange, onRename };
  return <div className="names-editor">
    <AccountTypeName c={c} readOnly={Boolean(nameReadOnly)} disabled={busy} onChange={onChange} />
    <NameList title="Positions" noun="position" listKey="positions" kind="position" add="Add position" withMinimum {...shared} />
    <NameList title="Properties" noun="property" listKey="properties" kind="property" add="Add property" {...shared} />
    <NameList title="Dates" noun="date" listKey="dates" kind="date" add="Add date" {...shared} />
    <section aria-label="Rates" className="names-section">
      <h3>Rates</h3>
      <ul className="names-list">
        {c.rates.map((rate, index) => <li key={index} className="names-row">
          <NameCell kind="rate" noun="rate" name={rate.name} pointer={`/configuration/rates/${index}/name`} {...shared} />
          <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove rate ${rate.name}`} disabled={busy}
            onClick={() => onChange(removeRate(c, index))}><Trash2 /></Button>
        </li>)}
      </ul>
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onChange(addRate(c))}><Plus />Add rate</Button>
      {ratesHref && <a className="inline-link" href={ratesHref} onClick={event => {
        // A modified click opens elsewhere and leaves this draft in place.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        if (!confirmLeave()) event.preventDefault();
      }}>Edit rate tiers</a>}
    </section>
    <Settings c={c} disabled={busy} onChange={onChange} />
  </div>;
}
