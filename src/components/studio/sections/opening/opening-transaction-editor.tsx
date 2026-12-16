import type { AccountTypeDisplay } from '../../../../account-api';
import { labelWithin } from '../../../../lib/presentation';
import type { EngineNames, Presentation } from '../../../../lib/presentation-doc';
import { setOpeningTransaction } from '../../../../lib/presentation-edit';
import { DiagnosticText } from '../../diagnostics-context';
import { SourcePicker } from './source-picker';

interface Props {
  document: Presentation; names: EngineNames | undefined; display: AccountTypeDisplay | undefined;
  onChange: (next: Presentation) => void; disabled: boolean;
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
    <select aria-label="Opening transaction" data-tour="studio:opening-transaction" value={mode} disabled={disabled} onChange={event => choose(event.target.value)}>
      <option value="">None</option>
      {(current && !types.includes(current) ? [...types, current] : types).map(type => <option key={type} value={type}>{labelWithin(labels, document.transaction_types, type)}</option>)}
      {choices.length > 0 && <option value="@field">Chosen by a choice field</option>}
    </select>
    {byField && tx && typeof tx.transaction_type !== 'string' && <select aria-label="Opening transaction field" disabled={disabled}
      value={tx.transaction_type.source === 'field' ? tx.transaction_type.field : ''}
      onChange={event => event.target.value && onChange(setOpeningTransaction(document, { ...tx, transaction_type: { source: 'field', field: event.target.value } }))}>
      <option value="">Choose a field</option>
      {choices.map(field => <option key={field.id} value={field.id}>{field.label || field.id}</option>)}
    </select>}
    {tx && <SourcePicker want="decimal" label="Amount of the opening transaction" tour="studio:opening-transaction:amount" pointer="/opening/opening_transaction/amount"
      fields={fields} disabled={disabled} value={tx.amount}
      onChange={next => onChange(setOpeningTransaction(document, { ...tx, amount: next ?? amount }))} />}
    <DiagnosticText pointer="/opening/opening_transaction" />
    <DiagnosticText pointer="/opening/opening_transaction/transaction_type" deep />
  </>;
}
