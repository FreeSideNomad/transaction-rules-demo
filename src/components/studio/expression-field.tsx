import { useEffect, useMemo, useRef, useState } from 'react';
import { DropdownMenu } from 'radix-ui';
import type { AccountApi, ExpressionPlace, ExpressionVocabulary, PaletteItem } from '../../account-api';
import type { Configuration } from '../../lib/configuration-doc';
import { chipSegments } from '../../lib/expression-chips';
import { insertAt } from '../../lib/expression-text';
import type { Presentation } from '../../lib/presentation-doc';
import { requestFailure } from '../../lib/request-failure';
import { Button } from '../ui/button';
import { useVocabulary } from './hooks/use-vocabulary';
import { useDiagnostics } from './diagnostics-context';
import { DiagnosticBadge } from './ui';

type Outcome = { kind: 'valid'; type?: string } | { kind: 'invalid'; message: string } | { kind: 'failed'; message: string };

const forPlace = (items: PaletteItem[], place: ExpressionPlace) => items.filter(item => !item.places || item.places.includes(place));

function groupsOf(vocabulary: ExpressionVocabulary, place: ExpressionPlace): { name: string; items: PaletteItem[] }[] {
  const account = forPlace(vocabulary.account, place);
  const of = (detail: string) => account.filter(item => item.detail === detail);
  return [
    { name: 'Positions', items: of('position') },
    { name: 'Properties', items: of('property') },
    { name: 'Dates', items: account.filter(item => item.detail !== 'position' && item.detail !== 'property') },
    { name: 'Rates', items: forPlace(vocabulary.rates, place) },
    { name: 'Variables', items: forPlace(vocabulary.variables, place) },
    { name: 'Functions', items: forPlace(vocabulary.functions, place) },
    { name: 'Operators', items: vocabulary.operators.map(o => ({ insert: o, label: o, detail: '' })) },
  ].filter(group => group.items.length > 0);
}

type Labelled = { configuration: Configuration; presentation?: Presentation };

function useSegments(value: string, { configuration, presentation }: Labelled) {
  const names = useMemo(() => ({
    positions: configuration.positions, properties: configuration.properties,
    dates: configuration.dates,
    rates: configuration.rates.map(rate => rate.name),
  }), [configuration]);
  return chipSegments(value, names, (kind, name) => presentation?.[kind === 'position' ? 'positions' : kind === 'property' ? 'properties' : 'dates']?.[name]?.label);
}

function Chips({ segments }: { segments: ReturnType<typeof chipSegments> }) {
  return <>{segments.length === 0 ? <span className="studio-muted">Empty</span> : segments.map((part, i) => part.kind === 'text'
    ? <span key={i} className="mono">{part.text}</span>
    : <span key={i} className={'expression-chip ' + part.kind} title={part.text}>{part.label}</span>)}</>;
}

/** A formula as short read-only chips, for a table row: no editing buttons. It is edited in the row's details modal. */
export function ExpressionSummary({ label, value, pointer, configuration, presentation }: Labelled & { label: string; value: string; pointer?: string }) {
  const segments = useSegments(value, { configuration, presentation });
  const { props } = useDiagnostics(pointer);
  return <>
    <div className="expression-chips expression-summary" role="group" aria-label={label} {...props}><Chips segments={segments} /></div>
    {pointer && <DiagnosticBadge pointer={pointer} />}
  </>;
}

/** An expression shown as readable chips, or as editable text. Give it room: a details modal or a card, never a table cell. A change is checked by the engine when it is committed. */
export function ExpressionField({ label, value, onCommit, place, pointer, configuration, api, readOnly, tour, presentation }: {
  label: string; value: string; onCommit: (next: string) => void; place: ExpressionPlace; pointer: string;
  configuration: Configuration; api: AccountApi; readOnly?: boolean; tour?: string; presentation?: Presentation;
}) {
  const [text, setText] = useState(false);
  const [local, setLocal] = useState(value);
  const [outcome, setOutcome] = useState<Outcome>();
  const [wanted, setWanted] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const selection = useRef<[number, number] | null>(null);
  const [restore, setRestore] = useState<[number, number]>();
  const request = useRef(0);
  const sent = useRef(value);
  const checked = useRef<string | undefined>(undefined);
  const latest = useRef({ configuration, place });
  latest.current = { configuration, place };
  const { props: invalid, messages } = useDiagnostics(pointer);
  const { vocabulary, failure } = useVocabulary(api, wanted ? configuration : undefined, 0);

  useEffect(() => {
    setLocal(value); sent.current = value;
    // A result about other text must not stay on screen.
    if (value !== checked.current) { request.current++; setOutcome(undefined); }
  }, [value]);
  useEffect(() => () => { request.current++; }, []);
  useEffect(() => {
    if (!restore || !input.current) return;
    input.current.focus();
    input.current.setSelectionRange(restore[0], restore[1]);
  }, [restore]);

  const validate = (expression: string) => {
    const id = ++request.current;
    checked.current = expression;
    api.validateExpression(latest.current.configuration, expression, latest.current.place).then(
      // The engine reports a sample value only for some versions; none is in the schema, so only validity and type are shown.
      result => { if (id === request.current) setOutcome(result.valid ? { kind: 'valid', type: result.type?.replace(/_/g, ' ') } : { kind: 'invalid', message: result.diagnostics[0]?.message ?? 'The expression is not valid.' }); },
      error => { if (id === request.current) setOutcome({ kind: 'failed', message: requestFailure(error) }); });
  };
  const commit = (next: string) => {
    if (readOnly) return;
    if (next === checked.current && next === sent.current) return;
    if (next !== sent.current) { sent.current = next; onCommit(next); }
    validate(next);
  };

  const segments = useSegments(value, { configuration, presentation });

  const remember = () => {
    const element = input.current;
    if (element) selection.current = [element.selectionStart ?? element.value.length, element.selectionEnd ?? element.value.length];
  };
  const insert = (item: string) => {
    if (!text) {
      const next = value + (value && !/[\s(]$/.test(value) ? ' ' : '') + item;
      setLocal(next); commit(next);
      return;
    }
    const end = local.length;
    const [from, to] = selection.current ?? [end, end];
    const result = insertAt(local, [Math.min(from, end), Math.min(to, end)], item);
    selection.current = result.selection;
    setLocal(result.value);
    setRestore(result.selection);
  };

  // One error per field: once the draft's diagnostics name this field, they stand in for the field's own refusal.
  const refused = outcome?.kind === 'invalid' && messages.length > 0;
  const status = refused ? '' : outcome?.kind === 'valid' ? `Valid${outcome.type ? ' · ' + outcome.type : ''}`
    : outcome?.kind === 'invalid' ? outcome.message : outcome?.kind === 'failed' ? 'Could not validate the expression. ' + outcome.message : '';
  return <div className="expression-field" data-tour={tour}>
    {text
      ? <input ref={input} className="mono" aria-label={label} spellCheck={false} value={local} readOnly={readOnly} {...invalid}
        onChange={event => { remember(); setLocal(event.target.value); request.current++; checked.current = undefined; setOutcome(undefined); }}
        onSelect={remember} onKeyUp={remember} onClick={remember}
        onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); commit(local); } }}
        onBlur={() => commit(local)} />
      : <div className="expression-chips" role="group" aria-label={label} {...invalid}>
        <Chips segments={segments} />
      </div>}
    <div className="expression-tools">
      <Button type="button" variant="ghost" size="xs" onClick={() => { if (text) commit(local); setText(!text); }}>{text ? 'Show as chips' : 'Show as text'}</Button>
      {!readOnly && <DropdownMenu.Root onOpenChange={open => { if (open) setWanted(true); }}>
        <DropdownMenu.Trigger asChild><Button type="button" variant="ghost" size="xs">Insert</Button></DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className="studio-menu expression-menu" align="start" sideOffset={4}
            onCloseAutoFocus={event => { if (text) { event.preventDefault(); input.current?.focus(); } }}>
            {failure && <>
              <p className="studio-muted">The palette is unavailable. {failure.message}</p>
              {/* Kept open, so that a second failure is seen to be a new one. */}
              <DropdownMenu.Item className="studio-menu-item" onSelect={event => { event.preventDefault(); failure.retry(); }}>Retry the palette</DropdownMenu.Item>
            </>}
            {!vocabulary && !failure && <p className="studio-muted">Loading…</p>}
            {vocabulary && groupsOf(vocabulary, place).map(group => <DropdownMenu.Group key={group.name}>
              <DropdownMenu.Label className="expression-menu-title">{group.name}</DropdownMenu.Label>
              {group.items.map((item, i) => <DropdownMenu.Item key={item.insert + i} className="studio-menu-item" onSelect={() => insert(item.insert)}>
                <span className="mono">{item.label}</span>{item.detail && <small>{item.detail}</small>}
              </DropdownMenu.Item>)}
            </DropdownMenu.Group>)}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>}
    </div>
    <div role="status" aria-live="polite" className={outcome?.kind === 'valid' ? 'studio-expression-valid' : 'field-error'}>{status}</div>
    <DiagnosticBadge pointer={pointer} />
  </div>;
}
