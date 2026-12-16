import { useEffect, useId, useRef, useState } from 'react';
import type { AccountApi, ExpressionPlace, ExpressionValidation, ExpressionVocabulary, PaletteItem } from '../../account-api';
import { insertAt, utf16Span } from '../../lib/expression-text';
import { requestFailure } from '../../lib/request-failure';
import { Button } from '../ui/button';
import { DiagnosticText, useDiagnostics } from './diagnostics-context';
import type { VocabularyFailure } from './hooks/use-vocabulary';

type Outcome = { kind: 'valid'; type: string } | { kind: 'invalid'; message: string; expression: string; span: [number, number] } | { kind: 'failed'; message: string };

const forPlace = (items: PaletteItem[], place: ExpressionPlace) => items.filter(item => !item.places || item.places.includes(place));

function outcomeOf(result: ExpressionValidation, expression: string): Outcome {
  if (result.valid) return { kind: 'valid', type: (result.type ?? 'value').replace(/_/g, ' ') };
  const first = result.diagnostics[0];
  let span: [number, number] = [0, expression.length];
  if (first?.span) {
    span = utf16Span(expression, first.span.start, first.span.end);
    if (span[0] === span[1]) span = span[0] >= expression.length ? [Math.max(0, expression.length - 1), expression.length] : [span[0], span[0] + 1];
  }
  return { kind: 'invalid', message: first?.message ?? 'The expression is not valid.', expression, span };
}

export function ExpressionEditor({ label, value, onChange, place, pointer, configuration, api, vocabulary, vocabularyFailure, disabled }: {
  label: string; value: string; onChange: (next: string) => void; place: ExpressionPlace; pointer: string;
  configuration: Record<string, unknown>; api: AccountApi; vocabulary?: ExpressionVocabulary; vocabularyFailure?: VocabularyFailure; disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const paletteId = useId();
  const selection = useRef<[number, number] | null>(null);
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>();
  const request = useRef(0);
  const latest = useRef({ configuration, value, place });
  latest.current = { configuration, value, place };
  const diagnostic = useDiagnostics(pointer);

  const validate = () => {
    const id = ++request.current;
    const { configuration: config, value: text, place: where } = latest.current;
    api.validateExpression(config, text, where).then(
      result => { if (id === request.current) setOutcome(outcomeOf(result, text)); },
      failure => { if (id === request.current) setOutcome({ kind: 'failed', message: requestFailure(failure) }); },
    );
  };

  // Validate shortly after the last change, but not when the editor first appears.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    // A reply about the previous text must not be shown against this one.
    request.current++;
    setOutcome(undefined);
    if (disabled) return;
    const timer = setTimeout(validate, 600);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, place, disabled]);

  useEffect(() => () => { request.current++; }, []);

  const [restore, setRestore] = useState<{ selection: [number, number] }>();
  useEffect(() => {
    const element = input.current;
    if (!restore || !element) return;
    element.focus();
    element.setSelectionRange(restore.selection[0], restore.selection[1]);
  }, [restore]);

  const remember = () => {
    const element = input.current;
    if (element) selection.current = [element.selectionStart ?? element.value.length, element.selectionEnd ?? element.value.length];
  };

  const insert = (text: string) => {
    const end = value.length;
    // The remembered selection is kept up to date by the input's own events and by every insert, so it
    // does not depend on how a browser reports the selection of an input that is not focused.
    const element = input.current;
    const [from, to] = selection.current
      ?? (element && element.selectionStart !== null && element.selectionEnd !== null
        ? [element.selectionStart, element.selectionEnd] : [end, end]);
    const result = insertAt(value, [Math.min(from, end), Math.min(to, end)], text);
    selection.current = result.selection;
    onChange(result.value);
    // the new value is only in the input after React commits, so the selection is set then
    setRestore({ selection: result.selection });
  };

  const groups: { name: string; items: { label: string; insert: string; detail?: string }[] }[] = vocabulary ? [
    { name: 'Account', items: forPlace(vocabulary.account, place) },
    { name: 'Account type', items: forPlace(vocabulary.rates, place) },
    { name: 'Variables', items: forPlace(vocabulary.variables, place) },
    { name: 'Operators', items: [...vocabulary.operators, ...['(', ')'].filter(p => !vocabulary.operators.includes(p))].map(o => ({ label: o, insert: o })) },
    { name: 'Functions', items: forPlace(vocabulary.functions, place) },
  ] : [];

  return <div className="expression-editor">
    <div className="expression-row">
      <input ref={input} className="expression-input" aria-label={label} spellCheck={false} value={value} disabled={disabled} {...diagnostic.props}
        onChange={event => { selection.current = [event.target.selectionStart ?? 0, event.target.selectionEnd ?? 0]; onChange(event.target.value); }}
        onSelect={remember} onKeyUp={remember} onClick={remember} onBlur={() => { if (!disabled) validate(); }} />
      <Button ref={toggle} type="button" variant="outline" size="xs" aria-expanded={open} aria-controls={open ? paletteId : undefined} aria-label={`Show palette for ${label}`} disabled={disabled}
        onClick={() => setOpen(!open)}>Palette</Button>
      <Button type="button" variant="outline" size="xs" aria-label={`Validate ${label}`} disabled={disabled} onClick={validate}>Validate expression</Button>
    </div>
    {open && vocabularyFailure && <p className="hint">The palette is unavailable. {vocabularyFailure.message}{' '}
      <Button type="button" variant="outline" size="xs" onClick={() => {
        // This button goes with the failure, so focus moves on before it does.
        toggle.current?.focus();
        vocabularyFailure.retry();
      }}>Retry the palette</Button></p>}
    {open && <div className="expression-palette" id={paletteId}>{groups.map(group => group.items.length > 0 &&
      <div key={group.name} role="group" aria-label={group.name} className="palette-group">
        {group.items.map((item, index) => <button type="button" key={item.label + ':' + index} className="palette-chip" title={item.detail}
          disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={() => insert(item.insert)}>{item.label}</button>)}
      </div>)}</div>}
    <div role="status" aria-live="polite" className="expression-result">
      {outcome?.kind === 'valid' && <span className="studio-expression-valid">{`Valid · ${outcome.type}`}</span>}
      {outcome?.kind === 'invalid' && <><span className="field-error">{outcome.message}</span>{' '}
        <code>{outcome.expression.slice(0, outcome.span[0])}<mark>{outcome.expression.slice(...outcome.span)}</mark>{outcome.expression.slice(outcome.span[1])}</code></>}
      {outcome?.kind === 'failed' && <span className="hint">Could not validate the expression. {outcome.message}</span>}
    </div>
    <DiagnosticText pointer={pointer} />
  </div>;
}
