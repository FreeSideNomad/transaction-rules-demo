import type { AccountTypeDisplay } from '../../account-api';
import { jsonPointer, type EngineNames, type Label, type Presentation } from '../../lib/presentation-doc';
import { setAccountType, setLabel, setTransactionLabel, type LabelKind } from '../../lib/presentation-edit';
import { ActionsEditor } from './actions-editor';
import { DiagnosticText, useDiagnostics } from './diagnostics-context';
import { LedgerEditor, OverviewEditor, ScheduleEditor } from './screens-editor';

interface Props {
  document: Presentation; names: EngineNames | undefined; display: AccountTypeDisplay | undefined;
  onChange: (next: Presentation) => void; disabled: boolean;
}

const units: NonNullable<Label['unit']>[] = ['currency', 'rate', 'percent', 'number', 'years', 'months', 'days'];
const loading = <p className="hint">Loading engine names…</p>;

function LabelRow({ kind, word, name, label, resolved, document, onChange, disabled }: {
  kind: LabelKind; word: string; name: string; label: Label | undefined; resolved: { label: string; description?: string } | undefined;
  document: Presentation; onChange: (next: Presentation) => void; disabled: boolean;
}) {
  const pointer = jsonPointer(kind, name);
  const whole = useDiagnostics(pointer, true);
  const patch = (change: Partial<Label>) => onChange(setLabel(document, kind, name, change));
  return <tr>
    <th scope="row"><code>{name}</code></th>
    <td><input aria-label={`Label for ${word} ${name}`} value={label?.label ?? ''} placeholder={resolved?.label} disabled={disabled}
      {...whole.props} onChange={event => patch({ label: event.target.value })} /></td>
    <td><input aria-label={`Description for ${word} ${name}`} value={label?.description ?? ''} placeholder={resolved?.description} disabled={disabled}
      onChange={event => patch({ description: event.target.value })} /></td>
    <td><select aria-label={`Unit for ${word} ${name}`} value={label?.unit ?? ''} disabled={disabled}
      onChange={event => patch({ unit: (event.target.value || undefined) as Label['unit'] })}>
      <option value="">Default</option>{units.map(unit => <option key={unit} value={unit}>{unit}</option>)}
    </select><DiagnosticText pointer={pointer} deep /></td>
  </tr>;
}

function LabelTable({ kind, word, title, names, resolved, document, onChange, disabled }: {
  kind: LabelKind; word: string; title: string; names: string[] | undefined; resolved: { name: string; label: string; description?: string }[];
  document: Presentation; onChange: (next: Presentation) => void; disabled: boolean;
}) {
  if (!names) return loading;
  const authored = document[kind] ?? {};
  // A key the engine does not know stays listed so that its diagnostic can be seen and fixed.
  const rows = [...names, ...Object.keys(authored).filter(name => !names.includes(name))];
  if (!rows.length) return <p className="hint">Nothing to label.</p>;
  return <div className="table-scroll"><table className="compact-table" aria-label={title}>
    <thead><tr><th>Name</th><th>Label</th><th>Description</th><th>Unit</th></tr></thead>
    <tbody>{rows.map(name => <LabelRow key={name} kind={kind} word={word} name={name} label={authored[name]}
      resolved={resolved.find(item => item.name === name)} document={document} onChange={onChange} disabled={disabled} />)}</tbody>
  </table></div>;
}

function TransactionRow({ name, document, display, onChange, disabled }: {
  name: string; document: Presentation; display: AccountTypeDisplay | undefined; onChange: (next: Presentation) => void; disabled: boolean;
}) {
  const label = document.transaction_types?.[name];
  const resolved = display?.transaction_types.find(item => item.name === name);
  const pointer = jsonPointer('transaction_types', name);
  const whole = useDiagnostics(pointer, true);
  const patch = (change: Parameters<typeof setTransactionLabel>[2]) => onChange(setTransactionLabel(document, name, change));
  return <tr>
    <th scope="row"><code>{name}</code></th>
    <td><input aria-label={`Label for transaction type ${name}`} value={label?.label ?? ''} placeholder={resolved?.label} disabled={disabled}
      {...whole.props} onChange={event => patch({ label: event.target.value })} /></td>
    <td><input aria-label={`Description for transaction type ${name}`} value={label?.description ?? ''} placeholder={resolved?.description} disabled={disabled}
      onChange={event => patch({ description: event.target.value })} /></td>
    <td><select aria-label={`Accrual for transaction type ${name}`} value={label?.accrual === undefined ? '' : String(label.accrual)} disabled={disabled}
      onChange={event => patch({ accrual: event.target.value === '' ? undefined : event.target.value === 'true' })}>
      <option value="">Default{resolved ? ` (${resolved.accrual ? 'Yes' : 'No'})` : ''}</option><option value="true">Yes</option><option value="false">No</option>
    </select><DiagnosticText pointer={pointer} deep /></td>
  </tr>;
}

export function LabelsEditor({ document, names, display, onChange, disabled }: Props) {
  const accountType = document.account_type ?? {};
  const dLabel = useDiagnostics('/account_type/label');
  const dDescription = useDiagnostics('/account_type/description');
  const common = { document, onChange, disabled };
  const transactions = names ? [...names.transactionTypes, ...Object.keys(document.transaction_types ?? {}).filter(name => !names.transactionTypes.includes(name))] : undefined;
  return <div className="recipe-editor" onKeyDown={event => {
    // Enter in a text box must not submit (publish) the surrounding form.
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault();
  }}>
    <fieldset><legend>Account type</legend>
      <div className="inline-form">
        <input aria-label="Account type label" value={accountType.label ?? ''} placeholder={display?.account_type.label} disabled={disabled} {...dLabel.props}
          onChange={event => onChange(setAccountType(document, { label: event.target.value }))} />
        <input aria-label="Account type description" value={accountType.description ?? ''} placeholder={display?.account_type.description} disabled={disabled} {...dDescription.props}
          onChange={event => onChange(setAccountType(document, { description: event.target.value }))} />
      </div>
      <DiagnosticText pointer="/account_type" deep />
    </fieldset>
    <fieldset><legend>Positions</legend>
      <LabelTable {...common} kind="positions" word="position" title="Position labels" names={names?.positions} resolved={display?.positions ?? []} /></fieldset>
    <fieldset><legend>Properties</legend>
      <LabelTable {...common} kind="properties" word="property" title="Property labels" names={names?.properties} resolved={display?.properties ?? []} /></fieldset>
    <fieldset><legend>Dates</legend>
      <LabelTable {...common} kind="dates" word="date" title="Date labels" names={names?.dates} resolved={display?.dates ?? []} /></fieldset>
    <fieldset><legend>Transaction types</legend>{transactions
      ? <div className="table-scroll"><table className="compact-table" aria-label="Transaction type labels">
        <thead><tr><th>Name</th><th>Label</th><th>Description</th><th>Accrual</th></tr></thead>
        <tbody>{transactions.map(name => <TransactionRow key={name} name={name} {...common} display={display} />)}</tbody>
      </table></div> : loading}</fieldset>
    <fieldset><legend>Overview</legend>
      <OverviewEditor {...common} display={display} positions={names?.positions ?? []} /></fieldset>
    <fieldset><legend>Actions</legend><ActionsEditor {...common} names={names} display={display} /></fieldset>
    <fieldset><legend>Ledger</legend>
      <LedgerEditor {...common} display={display} positions={names?.positions ?? []} /></fieldset>
    <fieldset><legend>Schedule</legend><ScheduleEditor {...common} display={display} /></fieldset>
  </div>;
}
