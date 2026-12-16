import { expect, test } from 'bun:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PublishDiagnostics } from './publish-dialog';

const href = (section: string) => '#/s/' + section;
test('publish diagnostics link to the section their pointer names', () => {
  const html = renderToStaticMarkup(h(PublishDiagnostics, {href: href, diagnostics: [{ path: '/rates/0/name', code: 'x', message: 'Bad rate' }]}));
  expect(html).toContain('href="#/s/rates"');
  expect(html).toContain('Bad rate');
});
test('bare presentation pointers are routed by the error code', () => {
  const diagnostics = [{ path: '/account_type/label', code: 'x', message: 'Bad label' }];
  const withCode = renderToStaticMarkup(h(PublishDiagnostics, {href: href, diagnostics: diagnostics, code: "presentation_invalid"}));
  const without = renderToStaticMarkup(h(PublishDiagnostics, {href: href, diagnostics: diagnostics}));
  expect(withCode).not.toBe(without);
  expect(without).toContain('href="#/s/json"');
  expect(withCode).not.toContain('href="#/s/json"');
});
