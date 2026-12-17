import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Browser zoom gives a window a fractional CSS width, such as 1199.5 px. The tour panel's layouts are chosen by
// media queries, and every width has to get exactly one of them. Playwright's viewports and frames are whole
// pixels, so the queries themselves are read from the stylesheet and checked at fractional widths here.
const css = readFileSync(join(import.meta.dir, '../../styles.css'), 'utf8');

/** Every top-level @media block: its condition and its body. */
function mediaBlocks(source: string) {
  const blocks: { query: string; body: string }[] = [];
  const at = /@media\s*([^{]+)\{/g;
  let match: RegExpExecArray | null;
  while ((match = at.exec(source))) {
    let depth = 1, i = at.lastIndex;
    for (; i < source.length && depth; i++) depth += source[i] === '{' ? 1 : source[i] === '}' ? -1 : 0;
    blocks.push({ query: match[1].trim(), body: source.slice(at.lastIndex, i - 1) });
    at.lastIndex = i;
  }
  return blocks;
}

const px = (value: string) => Number(value.replace('px', ''));
/** Whether a width-only media condition (min-/max-width or range syntax, joined with `and`) matches `width`. */
function matches(query: string, width: number): boolean {
  return query.split(/\s+and\s+/).every(part => {
    const feature = part.trim().replace(/^\(|\)$/g, '').trim();
    let m: RegExpExecArray | null;
    if ((m = /^min-width:\s*([\d.]+px)$/.exec(feature))) return width >= px(m[1]);
    if ((m = /^max-width:\s*([\d.]+px)$/.exec(feature))) return width <= px(m[1]);
    if ((m = /^([\d.]+px)\s*(<=?)\s*width\s*(<=?)\s*([\d.]+px)$/.exec(feature))) {
      const low = m[2] === '<' ? width > px(m[1]) : width >= px(m[1]);
      return low && (m[3] === '<' ? width < px(m[4]) : width <= px(m[4]));
    }
    if ((m = /^width\s*(>=|>|<=|<)\s*([\d.]+px)$/.exec(feature))) {
      const bound = px(m[2]);
      return { '>=': width >= bound, '>': width > bound, '<=': width <= bound, '<': width < bound }[m[1] as '>=']!;
    }
    throw new Error('Not a width condition: ' + part);
  });
}

const blocks = mediaBlocks(css);
const only = (what: string, pick: (body: string) => boolean) => {
  const found = blocks.filter(block => pick(block.body));
  expect(found.length, what).toBe(1);
  return found[0].query;
};
const wide = only('the wide tour layout', body => body.includes('width: calc(100% - var(--tour-panel-width))'));
const narrow = only('the narrow tour layout', body => /(^|\s)\.tour-card \{/.test(body));
const sidebar = only('the tour sidebar rule', body => body.includes('html[data-tour-panel] .sidebar'));
const phone = only('the phone layout', body => body.includes('.shell { display: block; }'));

test('every width, whole or fractional, gets exactly one tour layout', () => {
  for (const width of [320, 640, 640.5, 641, 900, 1199, 1199.25, 1199.5, 1199.99, 1200, 1200.5, 1600]) {
    expect([matches(wide, width), matches(narrow, width)], `${width}px`).toContainEqual(true);
    expect(matches(wide, width) !== matches(narrow, width), `${width}px`).toBe(true);
  }
});

test('the tour sidebar rule covers exactly the narrow widths where the sidebar is beside the page', () => {
  for (const width of [320, 640, 640.25, 640.5, 641, 900, 1199, 1199.5, 1200]) {
    expect(matches(sidebar, width), `${width}px`).toBe(matches(narrow, width) && !matches(phone, width));
  }
});
