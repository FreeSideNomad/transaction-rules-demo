import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { AccountMode, AccountTypeDisplay, OpeningForm as OpeningFormValues } from '../account-api';
import { accountCurrencies } from '../lib/account-money';
import { modeLabels } from '../lib/presentation';
import { Button } from './ui/button';

type Field = AccountTypeDisplay['opening']['fields'][number];

function localToday() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(part => String(part).padStart(2, '0')).join('-');
}

/** The fields that pick the opening transaction and take its amount, when both are entered by hand. */
function openingTransactionFields({ fields, opening_transaction: transaction }: AccountTypeDisplay['opening']) {
  const bound = (source: unknown) => {
    const id = typeof source === 'object' && source && 'field' in source ? source.field : undefined;
    return fields.find(field => field.id === id);
  };
  return { type: bound(transaction?.transaction_type), amount: bound(transaction?.amount) };
}

function ErrorText({ id, error }: { id: string; error?: string }) {
  return error ? <small id={id} className="field-error" role="alert">{error}</small> : null;
}

const invalid = (id: string, error?: string) =>
  ({ 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? id + '-error' : undefined });

function RecipeField({ field, isAmount = false, currency, emptyLabel, required, busy, error, onChoose, initial }: {
  initial?: string; field: Field; isAmount?: boolean; currency: string; emptyLabel: string; required: boolean; busy: boolean; error?: string;
  onChoose?: (value: string) => void;
}) {
  const id = 'opening-' + field.id;
  const unit = field.unit === 'currency' ? currency : field.unit === 'percent' ? '%' : field.unit === 'number' ? undefined : field.unit;
  const describedBy = [unit && id + '-unit', field.help && id + '-help', error && id + '-error'].filter(Boolean).join(' ');
  const shared = {
    id, name: 'value:' + field.id, required, disabled: busy,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy || undefined,
  };
  return <div className="field">
    <label htmlFor={id}>{field.label}</label>
    <div className="field-input">
      {field.type === 'choice' ? <select {...shared} defaultValue={field.fixed ?? initial ?? field.default}
        onChange={event => onChoose?.(event.target.value)}>
        {!field.required && field.fixed === undefined && <option value="">{emptyLabel}</option>}
        {field.options?.filter(option => field.fixed === undefined || option.value === field.fixed)
          .map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select> : <input {...shared} className={field.unit === 'currency' || isAmount ? 'numeric-input' : undefined} type={field.type === 'date' ? 'date' : 'text'}
        inputMode={field.type === 'decimal' ? 'decimal' : field.type === 'integer' ? 'numeric' : undefined}
        readOnly={field.fixed !== undefined} defaultValue={field.fixed ?? initial ?? field.default} />}
      {unit && <span id={id + '-unit'} className="field-unit">{unit}</span>}
    </div>
    {field.help && <small id={id + '-help'} className="hint">{field.help}</small>}
    <ErrorText id={id + '-error'} error={error} />
  </div>;
}

/** The opening form of an Account Type, as its resolved presentation describes it. */
export function OpeningForm({ display, busy, onSubmit, errors, onEdit, nameless = false, submitLabel = 'Review opening', submitTour, preview = false, initial, children }: {
  display: AccountTypeDisplay;
  /** Values the form starts with, instead of the defaults; give the form a new key to start it again from other values. */
  initial?: OpeningFormValues;
  busy: boolean;
  onSubmit: (label: string, form: OpeningFormValues) => void;
  /** Keyed by diagnostic path, for example /form/values/loan_amount. */
  errors: Record<string, string>;
  onEdit: () => void;
  /** Leaves out the account name; onSubmit then receives an empty label. */
  nameless?: boolean;
  submitLabel?: string;
  /** The `data-tour` role key of the submit button. */
  submitTour?: string;
  /** A preview inside the editor: the form cannot be submitted. */
  preview?: boolean;
  /** Extra controls placed before the submit button. */
  children?: ReactNode;
}) {
  const { opening } = display;
  const transaction = openingTransactionFields(opening);
  const [mode, setMode] = useState(initial?.mode && opening.modes.includes(initial.mode) ? initial.mode : opening.modes[0]);
  const [chosenCurrency, setCurrency] = useState(initial?.currency ?? opening.currency_default);
  const [chosenType, setChosenType] = useState(transaction.type?.fixed ?? initial?.values?.[transaction.type?.id ?? ''] ?? transaction.type?.default ?? '');
  const currency = opening.currency_fixed ?? chosenCurrency;
  // As long as no opening transaction is chosen, there is no amount to ask for.
  const optionalAmount = transaction.type && !transaction.type.required && transaction.amount && !transaction.amount.required;
  const visible = (field: Field) => field.modes.includes(mode) &&
    !(optionalAmount && !chosenType && field.id === transaction.amount?.id);
  // The index in the whole layout identifies a group, whichever groups the mode leaves empty.
  const groups = opening.layout.map((group, index) => ({
    index,
    title: group.title,
    fields: group.fields.flatMap(id => opening.fields.filter(field => field.id === id && visible(field))),
  })).filter(group => group.fields.length);

  const shown = new Set([...nameless ? [] : ['/label'], '/form/currency', '/form/opened_on',
    ...groups.flatMap(group => group.fields.map(field => '/form/values/' + field.id))]);
  if (opening.modes.length > 1) shown.add('/form/mode');
  if (opening.calendars.available.length) shown.add('/form/calendars');
  const unplaced = Object.entries(errors).filter(([path]) => !shown.has(path));

  const formElement = useRef<HTMLFormElement>(null);
  // Controls are disabled while the server answers, so wait until they can take the focus.
  useEffect(() => {
    if (!busy) formElement.current?.querySelector<HTMLElement>('input[aria-invalid="true"], select[aria-invalid="true"]')?.focus();
  }, [errors, busy]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (preview) return;
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? '').trim();
    const values = Object.fromEntries(groups.flatMap(group => group.fields)
      .filter(field => field.fixed === undefined)
      .map(field => [field.id, text('value:' + field.id)]));
    const form: OpeningFormValues = { mode, opened_on: text('opened_on'), currency, values };
    if (opening.calendars.available.length) form.calendars = data.getAll('calendar').map(String);
    onSubmit(nameless ? '' : text('label'), form);
  }

  // The server checks the form, so that every problem is reported in one place.
  // onChange, not onInput: re-rendering between the two would put a select back to its old value.
  const content = <>
    {unplaced.length > 0 && <div className="notice error" role="alert">{unplaced.map(([path, text]) => <p key={path}>{text}</p>)}</div>}
    <div className="field-grid">
      {!nameless && <div className="field">
        <label htmlFor="opening-label">Account name</label>
        <input id="opening-label" name="label" required disabled={busy} {...invalid('opening-label', errors['/label'])} />
        <ErrorText id="opening-label-error" error={errors['/label']} />
      </div>}
      <div className="field">
        <label htmlFor="opening-currency">Currency</label>
        {opening.currency_fixed
          ? <input id="opening-currency" value={opening.currency_fixed} readOnly disabled={busy} {...invalid('opening-currency', errors['/form/currency'])} />
          : <select id="opening-currency" value={currency} disabled={busy} onChange={event => setCurrency(event.target.value)}
            {...invalid('opening-currency', errors['/form/currency'])}>
            {accountCurrencies.map(code => <option key={code}>{code}</option>)}
          </select>}
        <ErrorText id="opening-currency-error" error={errors['/form/currency']} />
      </div>
      <div className="field">
        <label htmlFor="opening-date">Opening date</label>
        <input id="opening-date" name="opened_on" type="date" required disabled={busy}
          defaultValue={initial?.opened_on ?? (opening.opened_on_default === 'today' ? localToday() : opening.opened_on_default)}
          {...invalid('opening-date', errors['/form/opened_on'])} />
        <ErrorText id="opening-date-error" error={errors['/form/opened_on']} />
      </div>
      {opening.modes.length > 1 && <div className="field">
        <label htmlFor="opening-mode">Account mode</label>
        <select id="opening-mode" name="mode" value={mode} disabled={busy} {...invalid('opening-mode', errors['/form/mode'])}
          onChange={event => {
            setMode(event.target.value as AccountMode);
            setChosenType(transaction.type?.fixed ?? transaction.type?.default ?? '');
          }}>
          {opening.modes.map(option => <option key={option} value={option}>{modeLabels[option]}</option>)}
        </select>
        <ErrorText id="opening-mode-error" error={errors['/form/mode']} />
      </div>}
    </div>
    {opening.calendars.available.length > 0 && <fieldset className="actions" disabled={busy}>
      <legend>Account calendars (optional)</legend>
      {opening.calendars.available.map(calendar => <label key={calendar.name} className="inline-checkbox">
        <input type="checkbox" name="calendar" value={calendar.name} {...invalid('opening-calendars', errors['/form/calendars'])}
          defaultChecked={(initial?.calendars ?? opening.calendars.default).includes(calendar.name)} /> {calendar.label}
      </label>)}
      <ErrorText id="opening-calendars-error" error={errors['/form/calendars']} />
    </fieldset>}
    {/* Keyed on the mode so that what was typed for one mode does not carry into another. */}
    {groups.map(group => <fieldset key={mode + ':' + group.index}>
      {group.title && <legend>{group.title}</legend>}
      <div className="field-grid">
        {group.fields.map(field => <RecipeField key={field.id} field={field} initial={initial?.values?.[field.id]} isAmount={field.id === transaction.amount?.id} currency={currency} busy={busy}
          error={errors['/form/values/' + field.id]}
          emptyLabel={field.id === transaction.type?.id ? 'No opening transaction' : 'None'}
          required={!!field.required || (field.id === transaction.amount?.id && !!chosenType)}
          onChoose={field.id === transaction.type?.id ? setChosenType : undefined} />)}
      </div>
    </fieldset>)}
    {children}
    <div className="actions"><Button type={preview ? 'button' : 'submit'} variant="outline" data-tour={submitTour} disabled={busy || preview}>{preview ? 'Preview only' : submitLabel}</Button></div>
  </>;
  // A preview sits inside the editor's own form, so it must not be a form itself.
  return preview
    ? <div role="form" aria-label="Opening form preview form" className="panel panel-body account-operation-form">{content}</div>
    : <form ref={formElement} className="panel panel-body account-operation-form" noValidate onSubmit={submit} onChange={onEdit}>{content}</form>;
}
