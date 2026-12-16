// Splits an expression into readable chips (names the user defined, rate calls, functions) and the text between them.
import { tokenize, type Token } from './expression-text';

export type ChipKind = 'position' | 'property' | 'date' | 'rate' | 'variable' | 'function';
export interface ChipNames { positions: string[]; properties: string[]; dates: string[]; rates: string[] }
export interface Segment { kind: ChipKind | 'text'; text: string; label: string }

const RATE_CALLS: Record<string, string> = { get_rate: 'rate', get_fee: 'fee', get_daily_fee: 'daily fee' };
const humanize = (name: string) => { const text = name.replace(/_/g, ' '); return text.charAt(0).toUpperCase() + text.slice(1); };

/** `label(kind, name)` gives the presentation label of a position, property or date, when it has one. */
export function chipSegments(source: string, names: ChipNames, label: (kind: 'position' | 'property' | 'date', name: string) => string | undefined): Segment[] {
  const tokens = tokenize(source);
  const out: Segment[] = [];
  let at = 0;
  const is = (i: number, text: string) => tokens[i]?.text === text;
  const dotted = (i: number) => is(i + 1, '.') && tokens[i + 2]?.kind === 'ident';
  const take = (from: Token, to: Token, kind: ChipKind, text: string) => {
    if (from.start > at) out.push({ kind: 'text', text: source.slice(at, from.start), label: '' });
    out.push({ kind, text: source.slice(from.start, to.end), label: text });
    at = to.end;
  };
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.kind !== 'ident' || is(i - 1, '.')) continue;
    if (token.text === 'account' && dotted(i)) {
      const name = tokens[i + 2].text;
      const kind = names.positions.includes(name) ? 'position' : names.properties.includes(name) ? 'property'
        : names.dates.includes(name) || name === 'start_date' ? 'date' : undefined;
      if (kind) { take(token, tokens[i + 2], kind, label(kind, name) ?? humanize(name)); i += 2; }
    } else if (token.text === 'accountType' && dotted(i) && names.rates.includes(tokens[i + 2].text)
      && is(i + 3, '.') && tokens[i + 4]?.kind === 'ident' && tokens[i + 4].text in RATE_CALLS) {
      take(token, tokens[i + 4], 'rate', `${humanize(tokens[i + 2].text)} ${RATE_CALLS[tokens[i + 4].text]}`);
      i += 4;
    } else if (token.text === 'transaction' && is(i + 1, '.') && tokens[i + 2]?.text === 'amount') {
      take(token, tokens[i + 2], 'variable', 'Transaction amount'); i += 2;
    } else if (token.text === 'value_date') {
      take(token, token, 'variable', 'Value date');
    } else if (is(i + 1, '(') && !['account', 'accountType', 'transaction'].includes(token.text)) {
      take(token, token, 'function', token.text);
    }
  }
  if (at < source.length) out.push({ kind: 'text', text: source.slice(at), label: '' });
  return out;
}
