import { useState } from 'react';
import type { AccountTypeDisplay } from '../../account-api';
import { accountCurrencies } from '../../lib/account-money';
import { displayModelName } from '../../lib/model-name';
import type { EngineNames, Opening, Presentation, Source } from '../../lib/presentation-doc';
import { labelOf, modeLabels } from '../../lib/presentation';
import { setOpeningTransaction, setSource, updateOpening } from '../../lib/presentation-edit';
import { DiagnosticText, useDiagnostics } from './diagnostics-context';
import { FieldTable } from './field-table';
import { LayoutEditor } from './layout-editor';
import { SourcePicker } from './source-picker';
import { overrideNames, type OverrideNames } from '../../lib/override-template';
import { StepsEditor } from './steps-editor';

interface Props {
  document: Presentation; names: EngineNames | undefined; display: AccountTypeDisplay | undefined;
  onChange: (next: Presentation) => void; disabled: boolean; overrides?: OverrideNames;
}

const loading = <p className="hint">Loading engine names…</p>;

function GeneralSettings({ document, names, onChange, disabled }: Omit<Props, 'display'>) {
  const opening = document.opening ?? {};
  const edit = (patch: Partial<Opening>) => onChange(updateOpening(document, patch));
  const modes = names?.modes ?? [];
  const chosen = opening.modes ?? modes;
  const toggleMode = (mode: (typeof modes)[number], on: boolean) => {
    const next = modes.filter(item => item === mode ? on : chosen.includes(item));
    edit({ modes: next.length === modes.length ? undefined : next });
  };
  const currency = (key: 'default' | 'fixed', value: string) => edit({ currency: { ...opening.currency, [key]: value || undefined } });
  const openedOn = opening.opened_on_default;
  // An empty date is not written, so choosing "A date" is remembered here until one is typed.
  const [picking, setPicking] = useState(false);
  const openedKind = openedOn === 'today' ? 'today' : openedOn || picking ? 'date' : 'none';
  const calendars = opening.calendars?.default ?? [];
  const dModes = useDiagnostics('/opening/modes', true);
  const dDefault = useDiagnostics('/opening/currency/default', true);
  const dFixed = useDiagnostics('/opening/currency/fixed', true);
  const dOpened = useDiagnostics('/opening/opened_on_default');

  return <fieldset><legend>General</legend>
    {names ? <div className="check-row" {...dModes.props}>
      <span>Modes</span>
      {modes.map(mode => <label key={mode} className="check"><input type="checkbox" checked={chosen.includes(mode)} disabled={disabled}
        onChange={event => toggleMode(mode, event.target.checked)} /> {modeLabels[mode]}</label>)}
    </div> : loading}
    <DiagnosticText pointer="/opening/modes" deep />
    <div className="inline-form">
      <label>Default currency <select aria-label="Default currency" value={opening.currency?.default ?? ''} disabled={disabled} {...dDefault.props}
        onChange={event => currency('default', event.target.value)}>
        <option value="">Engine default</option>
        {accountCurrencies.map(code => <option key={code} value={code}>{code}</option>)}
      </select></label>
      <label>Fixed currency <select aria-label="Fixed currency" value={opening.currency?.fixed ?? ''} disabled={disabled} {...dFixed.props}
        onChange={event => currency('fixed', event.target.value)}>
        <option value="">Not fixed</option>
        {accountCurrencies.map(code => <option key={code} value={code}>{code}</option>)}
      </select></label>
    </div>
    <DiagnosticText pointer="/opening/currency" deep />
    <div className="inline-form">
      <label>Opening date default <select aria-label="Opening date default" value={openedKind} disabled={disabled} {...dOpened.props}
        onChange={event => {
          setPicking(event.target.value === 'date');
          edit({ opened_on_default: event.target.value === 'today' ? 'today' : undefined });
        }}>
        <option value="none">None</option><option value="today">Today</option><option value="date">A date</option>
      </select></label>
      {openedKind === 'date' && <input type="date" aria-label="Opening date default date" value={openedOn ?? ''} disabled={disabled}
        onChange={event => edit({ opened_on_default: event.target.value })} />}
    </div>
    <DiagnosticText pointer="/opening/opened_on_default" />
    {names && names.calendars.length > 0 && <div className="check-row">
      <span>Default calendars</span>
      {names.calendars.map(name => <label key={name} className="check"><input type="checkbox" checked={calendars.includes(name)} disabled={disabled}
        onChange={event => {
          const next = event.target.checked ? [...calendars, name] : calendars.filter(item => item !== name);
          edit({ calendars: next.length ? { ...opening.calendars, default: next } : undefined });
        }} /> {displayModelName(name)}</label>)}
    </div>}
    <DiagnosticText pointer="/opening/calendars" deep />
  </fieldset>;
}

function SourceRows({ document, onChange, disabled, kind, names, labels }: {
  document: Presentation; onChange: (next: Presentation) => void; disabled: boolean;
  kind: 'properties' | 'dates'; names: string[]; labels: { name: string; label: string }[];
}) {
  const fields = document.opening?.fields ?? [];
  const sources: Record<string, Source> = document.opening?.[kind] ?? {};
  const word = kind === 'properties' ? 'property' : 'date';
  return <table aria-label={kind === 'properties' ? 'Engine properties' : 'Engine dates'}>
    <tbody>{names.map(name => {
      const label = labelOf(labels, name);
      return <tr key={name}>
        <th scope="row"><code>{name}</code>{label !== name && <span className="hint"> {label}</span>}</th>
        <td><SourcePicker want={kind === 'properties' ? 'decimal' : 'date'} label={`Source for ${word} ${name}`}
          pointer={`/opening/${kind}/${name}`} fields={fields} disabled={disabled} allowUnset value={sources[name]}
          onChange={next => onChange(setSource(document, kind, name, next))} /></td>
      </tr>;
    })}</tbody>
  </table>;
}

export function OpeningTransactionEditor({ document, names, display, onChange, disabled }: Props) {
  const opening = document.opening ?? {};
  const fields = opening.fields ?? [];
  const choices = fields.filter(field => field.type === 'choice');
  const tx = opening.opening_transaction;
  const byField = tx !== undefined && typeof tx.transaction_type !== 'string';
  const mode = !tx ? '' : byField ? '@field' : (tx.transaction_type as string);
  const labels = display?.transaction_types ?? [];
  const amount = { source: 'fixed', value: '0' } as const;
  const choose = (value: string) => {
    if (value === '') onChange(setOpeningTransaction(document, undefined));
    else if (value === '@field') {
      // The option exists only when a choice field does; never write an empty field name.
      if (choices[0]) onChange(setOpeningTransaction(document, { transaction_type: { source: 'field', field: choices[0].id }, amount: tx?.amount ?? amount }));
    }
    else onChange(setOpeningTransaction(document, { transaction_type: value, amount: tx?.amount ?? amount }));
  };
  const types = names?.externalTypes ?? [];
  const current = tx && typeof tx.transaction_type === 'string' ? tx.transaction_type : undefined;
  return <>
    <select aria-label="Opening transaction" value={mode} disabled={disabled} onChange={event => choose(event.target.value)}>
      <option value="">None</option>
      {(current && !types.includes(current) ? [...types, current] : types).map(type => <option key={type} value={type}>{labelOf(labels, type)}</option>)}
      {choices.length > 0 && <option value="@field">Chosen by a choice field</option>}
    </select>
    {byField && tx && typeof tx.transaction_type !== 'string' && <select aria-label="Opening transaction field" disabled={disabled}
      value={tx.transaction_type.source === 'field' ? tx.transaction_type.field : ''}
      onChange={event => event.target.value && onChange(setOpeningTransaction(document, { ...tx, transaction_type: { source: 'field', field: event.target.value } }))}>
      <option value="">Choose a field</option>
      {choices.map(field => <option key={field.id} value={field.id}>{field.label || field.id}</option>)}
    </select>}
    {tx && <SourcePicker want="decimal" label="Amount of the opening transaction" pointer="/opening/opening_transaction/amount"
      fields={fields} disabled={disabled} value={tx.amount}
      onChange={next => onChange(setOpeningTransaction(document, { ...tx, amount: next ?? amount }))} />}
    <DiagnosticText pointer="/opening/opening_transaction" />
    <DiagnosticText pointer="/opening/opening_transaction/transaction_type" deep />
  </>;
}

export function RecipeEditor(props: Props) {
  const { document, names, display, onChange, disabled } = props;
  return <div className="recipe-editor">
    <GeneralSettings document={document} names={names} onChange={onChange} disabled={disabled} />
    <fieldset><legend>Fields</legend><FieldTable document={document} onChange={onChange} disabled={disabled} /></fieldset>
    <fieldset><legend>Form sections</legend><LayoutEditor document={document} onChange={onChange} disabled={disabled} /></fieldset>
    <fieldset><legend>Engine properties</legend>{names
      ? <SourceRows document={document} onChange={onChange} disabled={disabled} kind="properties" names={names.properties} labels={display?.properties ?? []} />
      : loading}</fieldset>
    <fieldset><legend>Engine dates</legend>{names
      ? <SourceRows document={document} onChange={onChange} disabled={disabled} kind="dates" names={names.dates} labels={[]} />
      : loading}</fieldset>
    <fieldset><legend>Opening transaction</legend>{names ? <OpeningTransactionEditor {...props} /> : loading}</fieldset>
    <fieldset><legend>Steps</legend><StepsEditor document={document} onChange={onChange} disabled={disabled} names={props.overrides} /></fieldset>
  </div>;
}
