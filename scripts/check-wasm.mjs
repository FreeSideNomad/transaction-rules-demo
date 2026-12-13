import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import init, { dispatch } from '../public/engine/transaction_rules_browser.js';

await init({ module_or_path: await readFile(new URL('../public/engine/transaction_rules_browser_bg.wasm', import.meta.url)) });
const call = request => JSON.parse(dispatch(JSON.stringify(request)));

const { state, history } = call({ operation: 'open_savings' });
const deposit = call({
  operation: 'preview_savings',
  state,
  history,
  change: { kind: 'deposit', date: '2027-01-02', amount: '10000' },
});
assert.deepEqual(deposit.ledger.filter(row => row.adjustment).map(row => Number(row.amount)), [1, 1]);

const margin = call({
  operation: 'preview_savings',
  state: deposit.state,
  history: deposit.history,
  change: { kind: 'margin', date: '2027-01-02', value: '0.0365' },
});
const latest = margin.ledger.slice(deposit.ledger.length);
assert.deepEqual(latest.filter(row => row.adjustment).map(row => Number(row.amount)), [2, 2]);
assert.equal(Number(margin.accrued), 7.5);

const solved = call({
  operation: 'solve_mortgage',
  fixed: [['2025-02-15', '3000']],
  from: '2025-01-15',
  adjust_final: true,
});
assert.equal(solved.schedule.length, 360);
assert.equal(solved.schedule[0].amount, '3000');
assert.equal(Number(solved.endingPosition), 0);

const configuration = JSON.parse(await readFile(new URL('../engine/fixtures/mortgage.json', import.meta.url), 'utf8'));
assert.equal(call({ operation: 'validate_account_type', configuration }).name, 'mortgage');
console.log('WASM checks passed for sequential backdated changes, instalment solving, and account type validation.');
