import { useId, useRef, useState, type FormEvent } from 'react';
import {
  AccountHttpError, AccountRevisionConflict, type AccountAction, type AccountApi, type AccountDetailResource, type AccountResource,
  type PreviewResource, type AccountTerms,
} from '../account-api';
import { formatMoney } from '../lib/account-money';
import { hasSchedule, instalmentsOf, openInstalments } from '../lib/instalments';
import { dateSummary, dayEndsSummary, forecastSummary, postSummary, propertySummary, solveSummary } from '../lib/action-summary';
import { formatUnitValue, labelOf, propertyLabel, transactionLabel, type Display } from '../lib/presentation';
import { ActionFields, buildAction } from './account-actions';
import { AccountOverrideForm, type OverrideBuilder } from './account-override-form';
import { ActionDialog } from './action-dialog';
import { Money } from './money';
import { OverrideSchedule, PositionSummary, PostingTable } from './posting-table';
import { Button } from './ui/button';

type DialogAction = Display['actions'][number];

const primaryLabels: Record<DialogAction['kind'], string> = {
  override: 'Apply', post: 'Post', advance: 'Run', property: 'Apply', date: 'Apply', solve: 'Solve', forecast: 'Forecast',
};

const amountText = (text: string, currency: string) =>
  /^-?\d+(\.\d+)?$/.test(text) ? formatMoney(text, currency) : text;

/** Every state-changing account action: its inputs, a line saying what it will do, a preview, and its apply. */
export function AccountActionDialog({ action, account, api, asOf, overrideOptions, initial, onApplied, onRejected, onClose }: {
  action: DialogAction;
  account: AccountDetailResource;
  api: AccountApi;
  /** The Terms tab's as-of date. */
  asOf?: string;
  /** The terms' override choices, loaded before an override dialog opens. */
  overrideOptions?: AccountTerms['overrideOptions'];
  /** Values to start the form with, by input name (a guided tour prefills it). */
  initial?: Record<string, string>;
  /** `applied` is the request that was applied. */
  onApplied: (record: AccountResource, applied?: AccountAction) => void;
  /** The engine refused the action (a guided tour waits for some refusals). */
  onRejected?: (message: string) => void;
  onClose: () => void;
}) {
  const { record, product: { display } } = account;
  const { snapshot } = record;
  const businessDate = snapshot.mode === 'live' ? snapshot.businessDate : undefined;
  const formId = useId();
  const form = useRef<HTMLFormElement | null>(null);
  const builder = useRef<OverrideBuilder | null>(null);
  const previewed = useRef<AccountAction | undefined>(undefined);
  const [values, setValues] = useState<FormData>();
  const [preview, setPreview] = useState<PreviewResource>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [fixed, setFixed] = useState<[string, string][]>(() => {
    if (action.kind !== 'solve' || !hasSchedule(snapshot)) return [];
    // A type with fixing off sends none, so a solve releases any the account already has.
    const kept: [string, string][] = display.schedule.fixable
      ? openInstalments(snapshot).filter(row => row.fixed).map(row => [row.date, row.amount]) : [];
    const asked = Object.entries(initial ?? {}).filter(([key]) => key.startsWith('fixed:'))
      .map(([key, amount]): [string, string] => [key.slice('fixed:'.length), amount]);
    return [...kept.filter(([date]) => !asked.some(([other]) => other === date)), ...asked];
  });

  // Bumped by every edit, so a preview made from older inputs is neither shown nor applied.
  const generation = useRef(0);

  const read = (name: string) => String(values?.get(name) ?? '').trim();
  const dropPreview = () => { generation.current++; setPreview(undefined); setError(''); };
  const changeFixed = (change: (items: [string, string][]) => [string, string][]) => { setFixed(change); dropPreview(); };

  function summary() {
    switch (action.kind) {
      case 'post': {
        const type = action.transaction_type ?? read('type');
        return postSummary(transactionLabel(display, type), amountText(read('amount'), snapshot.currency), read('value_date') || '…');
      }
      case 'property': {
        const name = action.property ?? read('property');
        const unit = display.properties.find(property => property.name === name)?.unit;
        const value = read('value');
        const text = action.inputs.value?.convert === 'percent' ? value + '%'
          : value ? formatUnitValue(value, unit, snapshot.currency) : '…';
        return propertySummary(propertyLabel(display, name), text, read('from') || '…');
      }
      case 'date': {
        const name = action.date ?? read('date');
        return dateSummary(labelOf(display.dates, name), read('value') || '…', read('from') || '…');
      }
      case 'advance': return businessDate ? dayEndsSummary(businessDate, read('to')) : 'Runs day ends up to the target date.';
      case 'forecast': return forecastSummary(read('to') || '…', businessDate);
      case 'solve': return solveSummary(read('from') || '…', fixed.length, snapshot.mode === 'live');
      case 'override': {
        const from = read('from');
        if (!from) return 'Choose when the override starts.';
        const to = read('to');
        return to ? `From ${from} to ${to} (exclusive).` : `From ${from} onward.`;
      }
    }
  }

  /** The request the form describes, or undefined with the reason shown. */
  function request(): AccountAction | undefined {
    const element = form.current;
    if (!element || !element.reportValidity()) return undefined;
    try {
      if (action.kind === 'override') {
        const override = builder.current?.(new FormData(element));
        if (!override) throw new Error('Choose what to override.');
        return override;
      }
      const built = buildAction(action, new FormData(element));
      if (built.kind !== 'solve') return built;
      if (new Set(fixed.map(([date]) => date)).size !== fixed.length) throw new Error('Fix each instalment date only once.');
      return { ...built, fixed: Object.fromEntries(fixed) };
    } catch (failure) {
      setPreview(undefined);
      setError(failure instanceof Error ? failure.message : String(failure));
      return undefined;
    }
  }

  async function failed(failure: unknown) {
    if (failure instanceof AccountHttpError && failure.diagnostics.length) {
      setError(failure.diagnostics.map(diagnostic => diagnostic.message).join(' '));
    } else {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
    onRejected?.(failure instanceof AccountHttpError && failure.diagnostics.length
      ? failure.diagnostics.map(diagnostic => diagnostic.message).join(' ')
      : failure instanceof Error ? failure.message : String(failure));
    if (failure instanceof AccountRevisionConflict) {
      setPreview(undefined);
      try { onApplied((await api.getAccount(record.id)).record); } catch (reload) { setError(String(reload)); }
    }
  }

  async function previewOnly() {
    const built = request();
    if (!built || busy) return undefined;
    const made = generation.current;
    setBusy(true);
    setError('');
    setPreview(undefined);
    try {
      const result = await api.previewAction(record.id, record.revision, built);
      if (made !== generation.current) return undefined;
      previewed.current = built;
      setPreview(result);
      return result;
    } catch (failure) {
      if (made !== generation.current) return undefined;
      await failed(failure);
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  async function run(event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    if (action.kind === 'forecast') { await previewOnly(); return; }
    const started = generation.current;
    const current = preview ?? await previewOnly();
    // An edit while the preview was being made: that preview is of other inputs, so nothing is applied.
    if (!current || started !== generation.current) return;
    setBusy(true);
    setError('');
    try {
      onApplied(await api.applyAction(record.id, record.revision, current.id), previewed.current);
      onClose();
    } catch (failure) {
      await failed(failure);
    } finally {
      setBusy(false);
    }
  }

  const open = openInstalments(snapshot);
  const projection = preview?.snapshot.projection;
  const forecast = projection && 'postings' in projection ? projection : undefined;
  const solved = projection && 'payment' in projection ? projection : undefined;
  const projected = forecast ? forecast.postings
    : preview?.snapshot.mode === 'live' && snapshot.mode === 'live' ? preview.snapshot.postings.slice(snapshot.postings.length) : [];
  const projectedAll = forecast ? forecast.postings
    : preview?.snapshot.mode === 'live' ? preview.snapshot.postings : projected;
  const currency = snapshot.currency;
  const result = preview?.snapshot;
  const formRef = (node: HTMLFormElement | null) => { form.current = node; if (node) setValues(current => current ?? new FormData(node)); };

  return <ActionDialog open onOpenChange={open => { if (!open) onClose(); }} title={action.label} summary={summary()}
    error={error} busy={busy}
    primary={action.kind === 'forecast' && preview ? undefined
      : { label: primaryLabels[action.kind as keyof typeof primaryLabels], form: formId }}
    secondary={action.kind === 'forecast' ? undefined : { label: 'Preview', onClick: () => void previewOnly() }}>
    {/* onChange, not onInput: re-rendering between the two would put a select back to its old value. */}
    {action.kind === 'override' && overrideOptions ? <AccountOverrideForm options={overrideOptions} openedOn={snapshot.openedOn}
      effectiveDate={asOf ?? snapshot.openedOn} formId={formId} formRef={formRef} build={builder} initial={initial}
      onChange={() => { if (form.current) setValues(new FormData(form.current)); dropPreview(); }} onSubmit={() => void run()} />
    : <form id={formId} className="account-operation-form" ref={formRef} onSubmit={event => void run(event)}
      onChange={event => { setValues(new FormData(event.currentTarget)); dropPreview(); }}>
      <div className="field-grid">
        <ActionFields action={action} display={display} currency={currency} busy={false} initial={initial}
          defaults={{ business_date: businessDate, opened_on: snapshot.openedOn, as_of: asOf }} />
        {action.kind === 'solve' && <label className="inline-checkbox"><input type="checkbox" name="adjust-final" defaultChecked /> Adjust final instalment</label>}
      </div>
      {action.kind === 'solve' && display.schedule.fixable && <>
        {fixed.map(([date, amount], index) => <div className="inline-form" key={index}>
          <label>Instalment {index + 1}<select value={date}
            onChange={event => changeFixed(items => items.map((item, i) => i === index ? [event.target.value, amount] : item))}>
            {open.map(row => <option key={row.date}>{row.date}</option>)}</select></label>
          <label>Fixed amount {index + 1}<input className="numeric-input" name={'fixed:' + date} value={amount} inputMode="decimal" required
            onChange={event => changeFixed(items => items.map((item, i) => i === index ? [date, event.target.value] : item))} /></label>
          <Button type="button" variant="outline" onClick={() => changeFixed(items => items.filter((_, i) => i !== index))}>Unfix</Button>
        </div>)}
        <Button type="button" variant="outline" disabled={fixed.length >= open.length}
          onClick={() => {
            const row = open.find(candidate => !fixed.some(([date]) => date === candidate.date));
            if (row) changeFixed(items => [...items, [row.date, row.amount]]);
          }}>Fix an instalment</Button>
      </>}
    </form>}
    {result && <section className="dialog-preview" data-tour="dialog:preview-result">
      <div className="dialog-preview-head"><h3>Preview</h3>{result.mode === 'live' && <span className="date-text">{result.businessDate}</span>}</div>
      {forecast && snapshot.mode === 'live' ? <>
        <h4>Today</h4>
        <PositionSummary positions={result.positions} currency={currency} display={display} />
        <h4>{'On ' + forecast.through}</h4>
        <PositionSummary positions={forecast.positions} currency={currency} display={display} />
      </> : <PositionSummary positions={forecast ? forecast.positions : result.positions} currency={currency} display={display} />}
      {solved && <p>Regular payment <Money amount={solved.payment} currency={currency} /> · Final payment <Money amount={solved.finalPayment} currency={currency} /> · Ending position <Money amount={solved.endingPosition} currency={currency} /></p>}
      {projected.length > 0 && <PostingTable rows={projected} allRows={projectedAll} display={display} currency={currency}
        operations={result.mode === 'live' ? result.operations : []} />}
      {action.kind === 'override' && result.mode === 'live' && projected.length === 0 &&
        <p>This effective period changes no posted transactions.</p>}
      {(action.kind === 'solve' || action.kind === 'override' || action.kind === 'property' || action.kind === 'date') &&
        hasSchedule(snapshot) && hasSchedule(result) &&
        <OverrideSchedule before={instalmentsOf(snapshot)} after={instalmentsOf(result)} currency={currency} />}
    </section>}
  </ActionDialog>;
}
