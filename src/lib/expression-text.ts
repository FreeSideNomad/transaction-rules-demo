// Pure text helpers for the expression editor. The tokenizer mirrors
// engine/src/configuration/lexer.rs.

export interface Token {
  kind: 'number' | 'string' | 'ident' | 'op' | 'punct';
  text: string;
  start: number; // UTF-16 index
  end: number;
}

const OPS = ['==', '!=', '<=', '>=', '&&', '||', '+', '-', '*', '/', '%', '^', '<', '>', '!', '?', ':'];
const PUNCT = '()[],.';

const isDigit = (c: string) => c >= '0' && c <= '9';
const isIdentStart = (c: string) => /[A-Za-z_]/.test(c);
const isIdentPart = (c: string) => /[A-Za-z0-9_]/.test(c);

/** Tokens of `source`, never throwing: an unknown character becomes a one-character 'op'. */
export function tokenize(source: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  const push = (kind: Token['kind'], start: number, end: number) =>
    out.push({ kind, text: source.slice(start, end), start, end });
  while (i < source.length) {
    const c = source[i];
    if (/\s/.test(c)) {
      i += 1;
    } else if (isDigit(c)) {
      const s = i;
      while (i < source.length && (isDigit(source[i]) || source[i] === '_')) i += 1;
      if (source[i] === '.' && i + 1 < source.length && isDigit(source[i + 1])) {
        i += 1;
        while (i < source.length && (isDigit(source[i]) || source[i] === '_')) i += 1;
      }
      push('number', s, i);
    } else if (isIdentStart(c)) {
      const s = i;
      while (i < source.length && isIdentPart(source[i])) i += 1;
      push('ident', s, i);
    } else if (c === '"' || c === "'") {
      const s = i;
      const close = source.indexOf(c, i + 1);
      i = close === -1 ? source.length : close + 1;
      push('string', s, i);
    } else {
      const op = OPS.find(o => source.startsWith(o, i));
      if (op) {
        push('op', i, i + op.length);
        i += op.length;
      } else if (PUNCT.includes(c)) {
        push('punct', i, i + 1);
        i += 1;
      } else {
        // a whole code point, so surrogate pairs are not split
        const len = String.fromCodePoint(source.codePointAt(i)!).length;
        push('op', i, i + len);
        i += len;
      }
    }
  }
  return out;
}

/** Converts engine byte offsets (UTF-8) to string indices, clamped to the source. */
export function utf16Span(source: string, start: number, end: number): [number, number] {
  const encoder = new TextEncoder();
  const convert = (byte: number): number => {
    let bytes = 0;
    let index = 0;
    while (index < source.length) {
      const cp = source.codePointAt(index)!;
      const width = encoder.encode(String.fromCodePoint(cp)).length;
      if (bytes + width > byte) break;
      bytes += width;
      index += cp > 0xffff ? 2 : 1;
    }
    return index;
  };
  return [convert(start), convert(end)];
}

const OPERATORS = new Set(OPS);

/** Replaces the selection with `insert`, padding operators and selecting a call's first parameter. */
export function insertAt(
  value: string,
  selection: [number, number],
  insert: string,
): { value: string; selection: [number, number] } {
  const [from, to] = selection;
  const before = value.slice(0, from);
  const after = value.slice(to);
  const isOperator = OPERATORS.has(insert);
  const prev = before.slice(-1);
  const next = after.charAt(0);
  const lead = isOperator && before !== '' && !' (['.includes(prev) ? ' ' : '';
  const trail = isOperator && !(next === ' ' || next === ')' || next === ']') ? ' ' : '';
  const text = lead + insert + trail;
  const next_value = before + text + after;
  const call = /^([\w.]+)\(([^,)]+)/.exec(insert);
  if (call) {
    const start = before.length + lead.length + call[1].length + 1;
    return { value: next_value, selection: [start, start + call[2].length] };
  }
  const caret = before.length + text.length;
  return { value: next_value, selection: [caret, caret] };
}
