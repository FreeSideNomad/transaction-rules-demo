import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfiguredAccountDetail } from './configured-accounts';
import { fakeApi, fixture } from '../test/fake-api';
import account from '../test/fixtures/account-credit-card.json';
import terms from '../test/fixtures/terms-credit-card.json';

const api = fakeApi({
  'GET /accounts/{id}': ({ params }) => { expect(params.id).toBe('credit-card'); return fixture(account); },
  'GET /accounts/{id}/terms': ({ query }) => { expect(query.get('asOf')).toBe('2026-12-31'); return fixture(terms); },
});

/** The panel a heading names, as the e2e `panel()` helper finds it. */
const panel = async (name: string) => (await screen.findByRole('heading', { name, level: 2 })).closest('section')!;

test('the Terms tab has headed sections and rules grouped by kind with counts', async () => {
  render(<ConfiguredAccountDetail id="credit-card" section="terms" api={api} />);
  const panelElement = await panel('Account terms');
  const terms = within(panelElement);
  await terms.findByRole('heading', { name: 'Account properties', level: 3 });
  // Playwright matched these names as substrings; the rules and rates headings carry a count.
  for (const name of [/^Resolved rules \(\d+\)$/, /^Effective rates \(\d+\)$/]) {
    expect(terms.getByRole('heading', { name, level: 3 })).toBeInTheDocument();
  }
  for (const name of [/^Schedules \(\d+\)$/, /^Scheduled transactions \(\d+\)$/, /^Triggers \(\d+\)$/, /^Rates \(\d+\)$/]) {
    expect(terms.getByRole('heading', { name, level: 4 })).toBeInTheDocument();
  }
  // Counts add up to the rows listed under Resolved rules.
  const rules = terms.getByRole('heading', { name: /^Resolved rules/, level: 3 }).closest('section.term-section')!;
  const counts = within(rules as HTMLElement).getAllByRole('heading', { level: 4 })
    .map(heading => Number(/\((\d+)\)/.exec(heading.textContent!)![1]));
  const rows = rules.querySelectorAll('.term-row');
  expect(counts.length).toBe(4);
  expect(rows.length).toBe(counts.reduce((sum, count) => sum + count, 0));
  expect(rows[0].querySelector('.term-badge')).toHaveTextContent(/^Product$/);
  // No "A · B · C" lines remain in the rules.
  expect(rules.textContent).not.toContain(' · ');

  // A property row still expands to its timeline (its disclosure marker is CSS: see the next test).
  const limit = Array.from(panelElement.querySelectorAll('details')).find(details => details.textContent!.includes('Credit limit'))!;
  // The row the stylesheet rules in the next test apply to.
  expect(limit).toHaveClass('term-detail');
  expect(limit).not.toHaveAttribute('open');
  await userEvent.click(limit.querySelector('summary')!);
  expect(limit).toHaveAttribute('open');
  expect(limit.querySelector('.term-row')).toHaveTextContent('2026-');
});

// The test DOM applies no stylesheet, so the marker the e2e test read from getComputedStyle is checked in the CSS itself.
test('a property row draws its own disclosure marker in place of the hidden native one', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const rule = (selector: string) => new RegExp(selector.replace(/[.>*:[\]()]/g, '\\$&').replace(/ /g, '\\s*') + '\\s*\\{([^}]*)\\}').exec(css)?.[1] ?? '';
  expect(rule('.term-detail > summary')).toMatch(/list-style:\s*none/);
  expect(rule('.term-detail > summary::before')).toMatch(/content:\s*''/);
  expect(rule('.term-detail[open] > summary::before')).toMatch(/transform:\s*rotate\(90deg\)/);
});
