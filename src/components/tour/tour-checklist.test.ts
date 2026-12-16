import { expect, test } from 'bun:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TourChecklist } from './tour-checklist';

// A .ts file, like the other render tests: tsconfig leaves out only *.test.ts, so a .tsx test would fail the build.
const items = [{ label: 'balance · Balance · currency', held: true }, { label: 'accrued_interest · Accrued interest · currency', held: false }];
const render = (props: Parameters<typeof TourChecklist>[0]) => renderToStaticMarkup(h(TourChecklist, props));

test('the checklist counts what is done and marks each line', () => {
  const html = render({ items, checkpoint: false, valid: undefined, why: 'Because.' });
  expect(html).toContain('1 of 2 done');
  expect(html).toContain('data-held="true"');
  expect(html).toContain('data-held="false"');
  expect(html).toContain('Because.');
});

test('a checkpoint adds the validity line, which says when it is still checking', () => {
  const checking = render({ items, checkpoint: true, valid: undefined, why: undefined });
  expect(checking).toContain('Checking the draft…');
  expect(checking).toContain('1 of 3 done');
  const valid = render({ items, checkpoint: true, valid: true, why: undefined });
  expect(valid).toContain('Draft is valid');
  expect(valid).toContain('2 of 3 done');
  const invalid = render({ items, checkpoint: true, valid: false, why: undefined });
  expect(invalid).toContain('Draft is not valid yet');
  expect(invalid).not.toContain('Draft is valid');
  expect(invalid).toContain('1 of 3 done');
});

test('a step with nothing to build and no checkpoint shows only the why, with no count', () => {
  const html = render({ items: [], checkpoint: false, valid: undefined, why: 'Because.' });
  expect(html).not.toContain(' done');
  expect(html).not.toContain('<ul');
  expect(html).toContain('Because.');
});
