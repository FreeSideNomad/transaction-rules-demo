import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import init, { dispatch } from '../public/engine/transaction_rules_browser.js';

await init({ module_or_path: await readFile(new URL('../public/engine/transaction_rules_browser_bg.wasm', import.meta.url)) });
const call = request => JSON.parse(dispatch(JSON.stringify(request)));

const configuration = JSON.parse(await readFile(new URL('../engine/fixtures/mortgage.json', import.meta.url), 'utf8'));
assert.deepEqual(call({ operation: 'describe_account_type', configuration }).modes, ['forecast']);

const configurable = {
  name: 'field_and_equipment_reserve',
  positions: ['cash_on_hand'],
  properties: ['operating_allowance'],
  dates: ['review_date'],
  rates: [],
  transaction_types: [{
    name: 'receive_grant', rules: [['Credit', 'cash_on_hand']], maximum_precision: false,
  }],
  schedule_types: [],
  scheduled_transactions: [],
  triggered_transactions: [],
  instalment: null,
};
const description = call({ operation: 'describe_account_type', configuration: configurable });
assert.deepEqual(description.positions, ['cash_on_hand']);
assert.deepEqual(description.properties, ['operating_allowance']);
assert.deepEqual(description.dates, ['review_date']);
assert.deepEqual(description.modes, ['live', 'forecast']);
assert.deepEqual(description.transactionTypes, ['receive_grant']);
const openedGeneric = call({
  operation: 'open_account', configuration: configurable, product_revision: 'reserve-test-v1',
  inputs: {
    mode: 'live', opened_on: '2027-01-03', properties: { operating_allowance: '10' },
    dates: { review_date: '2027-06-01' }, opening_posting: { transaction_type: 'receive_grant', amount: '125' },
  },
});
assert.equal(openedGeneric.positions[0].name, 'cash_on_hand');
assert.equal(Number(openedGeneric.positions[0].amount), 125);
assert.equal(openedGeneric.postings[0].type, 'receive_grant');
assert.deepEqual(call({
  operation: 'inspect_account', configuration: configurable, product_revision: 'reserve-test-v1',
  state: openedGeneric.state,
}), openedGeneric);
assert.throws(() => call({
  operation: 'inspect_account', configuration: configurable, product_revision: 'reserve-test-v2',
  state: openedGeneric.state,
}), /revision/i);
const postedGeneric = call({
  operation: 'preview_account', configuration: configurable, product_revision: 'reserve-test-v1',
  state: openedGeneric.state,
  action: { kind: 'post', transaction_type: 'receive_grant', amount: '25', value_date: '2027-01-03' },
});
assert.equal(Number(postedGeneric.positions[0].amount), 150);
assert.equal(postedGeneric.postings.length, 2);
assert.equal(openedGeneric.postings.length, 1);
const advancedGeneric = call({
  operation: 'preview_account', configuration: configurable, product_revision: 'reserve-test-v1',
  state: postedGeneric.state,
  action: { kind: 'advance', to: '2027-01-08' },
});
assert.equal(advancedGeneric.businessDate, '2027-01-08');
assert.deepEqual(call({
  operation: 'inspect_account', configuration: configurable, product_revision: 'reserve-test-v1',
  state: advancedGeneric.state,
}), advancedGeneric);

const forecastGeneric = call({
  operation: 'open_account', configuration: { ...configuration, name: 'configurably_named_loan' },
  product_revision: 'loan-test-v1',
  inputs: {
    mode: 'forecast', opened_on: '2025-01-15', properties: { advance: '500000', payment: '0' },
    dates: { end_date: '2055-01-15' },
  },
});
const solvedGeneric = call({
  operation: 'preview_account', configuration: { ...configuration, name: 'configurably_named_loan' },
  product_revision: 'loan-test-v1', state: forecastGeneric.state,
  action: { kind: 'solve', from: '2025-01-15', fixed: { '2025-02-15': '3000' }, adjust_final: true },
});
assert.equal(Number(solvedGeneric.projection.endingPosition), 0);
assert.deepEqual(solvedGeneric.instalments[0], { date: '2025-02-15', amount: '3000', fixed: true, adjusted: false });

const savingsModel = JSON.parse(await readFile(new URL('../engine/fixtures/tiered-savings-v2.json', import.meta.url), 'utf8'));
const savingsSeed = JSON.parse(await readFile(new URL('../engine/fixtures/tiered-savings.seed.json', import.meta.url), 'utf8'));
const revision = { configuration: savingsModel, product_revision: savingsSeed.product_revision };
const genericSeed = call({ operation: 'open_account', ...revision, inputs: savingsSeed.inputs });
assert.equal(genericSeed.currency, 'USD');
assert.deepEqual(call({ operation: 'describe_account_type', configuration: savingsModel }).transactionTypes, ['deposit', 'withdrawal']);
assert.throws(() => call({
  operation: 'open_account', ...revision,
  inputs: { ...savingsSeed.inputs, opening_posting: { transaction_type: 'daily_interest', amount: '25' } },
}), /unavailable for external posting/);
assert.throws(() => call({
  operation: 'preview_account', ...revision, state: genericSeed.state,
  action: { kind: 'post', transaction_type: 'daily_interest', value_date: '2027-01-01', amount: '25' },
}), /unavailable for external posting/);
const cadOpening = call({ operation: 'open_account', ...revision, inputs: { ...savingsSeed.inputs, currency: 'CAD' } });
assert.equal(call({ operation: 'inspect_account', ...revision, state: cadOpening.state }).currency, 'CAD');
assert.equal(genericSeed.positions.find(position => position.name === 'balance').fullPrecision, false);
assert.equal(genericSeed.positions.find(position => position.name === 'accrued').fullPrecision, true);
const genericAdvanced = call({
  operation: 'preview_account', ...revision, state: genericSeed.state, action: savingsSeed.actions[0],
});
assert.deepEqual(genericAdvanced.postings.map(row => row.actionDate), ['2027-01-01', '2027-01-01', '2027-01-02', '2027-01-03']);
const genericBackdate = call({
  operation: 'preview_account', ...revision, state: genericAdvanced.state,
  action: { kind: 'post', transaction_type: 'deposit', amount: '10000', value_date: '2027-01-02' },
});
assert.deepEqual(genericBackdate.postings.filter(row => row.adjustment).map(row => Number(row.amount)), [1, 1]);
assert.deepEqual(Object.values(genericBackdate.operations.at(-1).adjustments).map(amount => [
  Number(amount.previousAmount), Number(amount.recalculatedAmount),
]), [[0.5, 1.5], [0.5, 1.5]]);
const changedProperty = call({
  operation: 'preview_account', ...revision, state: genericBackdate.state,
  action: { kind: 'property', name: 'margin', from: '2027-01-02', value: '0.0365' },
});
assert.deepEqual(changedProperty.postings.slice(-2).map(row => Number(row.amount)), [2, 2]);
const terms = call({ operation: 'inspect_account_terms', ...revision, state: changedProperty.state, date: '2027-01-02' });
assert.deepEqual(terms.properties[0].active, { effectiveFrom: '2027-01-02', value: '0.0365' });
const unfix = call({
  operation: 'preview_account', configuration: { ...configuration, name: 'configurably_named_loan' },
  product_revision: 'loan-test-v1', state: solvedGeneric.state,
  action: { kind: 'solve', from: '2025-01-15', fixed: {}, adjust_final: true },
});
assert.equal(unfix.instalments[0].fixed, false);
assert.equal(Number(unfix.projection.endingPosition), 0);
const smallSavings = call({
  operation: 'open_account', ...revision, inputs: {
    ...savingsSeed.inputs, opening_posting: { transaction_type: 'deposit', amount: '100' },
  },
});
const applySavings = (snapshot, action) => call({ operation: 'preview_account', ...revision, state: snapshot.state, action });
const nextDay = applySavings(smallSavings, { kind: 'advance', to: '2027-01-02' });
const withdrawal = applySavings(nextDay, { kind: 'post', transaction_type: 'withdrawal', value_date: '2027-01-02', amount: '80' });
const funded = applySavings(withdrawal, { kind: 'post', transaction_type: 'deposit', value_date: '2027-01-02', amount: '200' });
assert.throws(() => applySavings(funded, {
  kind: 'post', transaction_type: 'withdrawal', value_date: '2027-01-01', amount: '30',
}), /Insufficient funds on 2027-01-02/);

const promo = applySavings(genericAdvanced, {
  kind: 'override', id: 'promo-1', from: '2027-01-02', to: '2027-01-04',
  change: { type: 'rate', name: 'interest', tiers: [{ from: '0', to: '1000000', rate: '0.0365' }] },
});
assert.deepEqual(promo.postings.slice(-2).map(row => Number(row.amount)), [0.5, 0.5]);
assert.equal(Number(promo.positions.find(row => row.name === 'accrued').amount), 2.5);
const promoTerms = date => call({ operation: 'inspect_account_terms', ...revision, state: promo.state, date });
assert.equal(promoTerms('2027-01-02').rules.find(rule => rule.kind === 'rate').source, 'replacement');
assert.equal(promoTerms('2027-01-04').rules.find(rule => rule.kind === 'rate').source, 'product');
assert.equal(promoTerms('2027-01-04').overrides[0].active, false);
assert.equal(Number(genericAdvanced.positions.find(row => row.name === 'accrued').amount), 1.5);
const suppressed = applySavings(genericAdvanced, {
  kind: 'override', id: 'pause-1', from: '2027-01-02', to: '2027-01-04',
  change: { type: 'suppress', kind: 'ScheduledTransaction', name: 'interest' },
});
assert.deepEqual(suppressed.postings.slice(-2).map(row => Number(row.amount)), [-0.5, -0.5]);
const loanOverride = call({
  operation: 'preview_account', configuration: { ...configuration, name: 'configurably_named_loan' },
  product_revision: 'loan-test-v1', state: solvedGeneric.state, action: {
    kind: 'override', id: 'rate-1', from: '2025-03-15',
    change: { type: 'rate', name: 'interest', tiers: [{ from: '0', to: '1000000000000', rate: '0.04' }] },
  },
});
assert.equal(loanOverride.instalments[0].amount, '3000');
assert.notEqual(loanOverride.instalments[1].amount, solvedGeneric.instalments[1].amount);
assert.equal(Number(loanOverride.projection.endingPosition), 0);
assert.deepEqual(call({
  operation: 'inspect_account', configuration: { ...configuration, name: 'configurably_named_loan' },
  product_revision: 'loan-test-v1', state: loanOverride.state,
}).instalments, loanOverride.instalments);
assert.throws(() => applySavings(genericAdvanced, {
  kind: 'override', id: 'invalid-period', from: '2027-01-03', to: '2027-01-02',
  change: { type: 'suppress', kind: 'ScheduledTransaction', name: 'interest' },
}));
console.log('WASM checks passed for configurable accounts, replay, terms, and dated rate and rule overrides.');
