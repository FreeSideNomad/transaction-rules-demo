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
const dailySchedule = (name, extra = {}) => ({
  name, frequency: 'Daily', end_type: 'NoEnd', business_day_adjustment: 'NoAdjustment',
  interval_expression: '1', start_date_expression: 'account.start_date',
  end_date_expression: null, number_of_repeats_expression: null, ...extra,
});
const amountOf = (snapshot, name) => Number(snapshot.positions.find(row => row.name === name).amount);
const termsOf = (snapshot, date) => call({ operation: 'inspect_account_terms', ...revision, state: snapshot.state, date });
const addRule = (snapshot, id, change, from = '2027-01-02', to = '2027-01-04') =>
  applySavings(snapshot, { kind: 'override', id, from, to, change });

const withRate = addRule(genericAdvanced, 'bonus-table', {
  type: 'add_rate', name: 'bonus', tiers: [{ from: '0', to: '1000000', rate: '0.0365' }],
});
const withBonus = addRule(withRate, 'bonus-post', {
  type: 'add_scheduled_transaction', name: 'bonus_interest', schedule: 'daily', timing: 'EndOfDay',
  transaction_type: 'daily_interest',
  amount_expression: 'account.balance * accountRate.bonus.get_rate(value_date, account.balance) / 365',
});
assert.equal(amountOf(withBonus, 'accrued'), 3.5);
const bonusRule = date => termsOf(withBonus, date).rules.find(rule => rule.name === 'bonus_interest');
assert.equal(bonusRule('2027-01-02').source, 'account');
assert.equal(bonusRule('2027-01-02').ruleId, 'bonus-post');
assert.equal(bonusRule('2027-01-01'), undefined);
assert.equal(bonusRule('2027-01-04'), undefined);
assert.ok(termsOf(withBonus, '2027-01-02').overrideOptions.transactionTypes.includes('withdrawal'));

const withFee = addRule(genericAdvanced, 'fee', {
  type: 'add_scheduled_transaction', name: 'account_fee',
  new_schedule: dailySchedule('every_other_day', { interval_expression: '2' }),
  timing: 'EndOfDay', transaction_type: 'withdrawal', amount_expression: '1',
});
assert.equal(amountOf(withFee, 'balance'), 9999);
const feeTerms = termsOf(withFee, '2027-01-02');
assert.ok(feeTerms.rules.some(rule => rule.kind === 'schedule' && rule.source === 'account' && rule.ruleId === 'fee:schedule'));
assert.ok(feeTerms.overrideOptions.schedules.includes('account:every_other_day'));

const scheduleOnly = addRule(genericAdvanced, 'spare', { type: 'add_schedule', definition: dailySchedule('spare') });
assert.ok(termsOf(scheduleOnly, '2027-01-02').rules.some(rule => rule.ruleId === 'spare' && rule.source === 'account'));

const withTrigger = addRule(genericAdvanced, 'deposit-fee', {
  type: 'add_trigger', name: 'deposit_fee', trigger: 'deposit', generated: 'withdrawal', amount_expression: '1',
}, '2027-01-04', '2027-01-05');
const inside = applySavings(withTrigger, { kind: 'post', transaction_type: 'deposit', amount: '100', value_date: '2027-01-04' });
assert.equal(amountOf(inside, 'balance'), 10099);
const nextPeriod = applySavings(inside, { kind: 'advance', to: '2027-01-05' });
const outside = applySavings(nextPeriod, { kind: 'post', transaction_type: 'deposit', amount: '100', value_date: '2027-01-05' });
assert.equal(amountOf(outside, 'balance'), 10199);

const posting = extra => ({
  type: 'add_scheduled_transaction', name: 'extra', timing: 'EndOfDay',
  transaction_type: 'withdrawal', amount_expression: '1', ...extra,
});
assert.throws(() => addRule(genericAdvanced, 'x', posting({ name: 'interest', schedule: 'daily' })), /already/);
assert.throws(() => addRule(genericAdvanced, 'x', posting({})), /exactly one/);
assert.throws(() => addRule(genericAdvanced, 'x', posting({ schedule: 'daily', new_schedule: dailySchedule('two') })), /exactly one/);
assert.throws(() => addRule(genericAdvanced, 'x', posting({ new_schedule: dailySchedule('bad'), amount_expression: 'account.nope' })), /nope/);
assert.throws(() => addRule(genericAdvanced, 'x', {
  type: 'add_schedule',
  definition: dailySchedule('cal', { business_day_adjustment: 'NextWorkingDay', calendar_names: ['missing'] }),
}), /missing/);

const overpaid = call({
  operation: 'preview_account', configuration: { ...configuration, name: 'configurably_named_loan' },
  product_revision: 'loan-test-v1', state: solvedGeneric.state, action: {
    kind: 'override', id: 'extra-1', from: '2025-03-15', change: {
      type: 'add_scheduled_transaction', name: 'overpayment', schedule: 'interest', timing: 'EndOfDay',
      transaction_type: 'redemption', amount_expression: '100',
    },
  },
});
assert.ok(Number(overpaid.instalments[1].amount) < Number(solvedGeneric.instalments[1].amount));
assert.equal(Number(overpaid.projection.endingPosition), 0);
for (const name of [' ', 'account:extra']) {
  assert.throws(() => addRule(genericAdvanced, 'x', posting({ name, schedule: 'daily' })), /without a colon/);
}
assert.throws(() => addRule(genericAdvanced, 'x', posting({ new_schedule: dailySchedule('daily') })), /already has a schedule named daily/);
const onSpare = (from, to, base = scheduleOnly) => addRule(base, 'on-spare', posting({ schedule: 'account:spare' }), from, to);
assert.equal(amountOf(onSpare('2027-01-02', '2027-01-04'), 'balance'), 9998);
assert.equal(amountOf(onSpare('2027-01-03', '2027-01-04'), 'balance'), 9999);
const uncovered = /The schedule spare does not cover this effective period\./;
assert.throws(() => onSpare('2027-01-01', '2027-01-04'), uncovered);
assert.throws(() => onSpare('2027-01-02', '2027-01-05'), uncovered);
assert.throws(() => onSpare('2027-01-02', null), uncovered);
assert.throws(() => onSpare('2027-01-02', '2027-01-04', genericAdvanced), uncovered);
const openSpare = addRule(genericAdvanced, 'spare', { type: 'add_schedule', definition: dailySchedule('spare') }, '2027-01-02', null);
assert.equal(amountOf(onSpare('2027-01-02', null, openSpare), 'balance'), 9998);
assert.equal(amountOf(onSpare('2027-01-02', '2027-01-03', openSpare), 'balance'), 9999);
for (const name of ['bonus rate', 'bonus-rate', '1bonus']) {
  assert.throws(() => addRule(genericAdvanced, 'x', {
    type: 'add_rate', name, tiers: [{ from: '0', to: '1000000', rate: '0.01' }],
  }), /letters, digits and underscores/);
}
assert.ok(addRule(genericAdvanced, 'x', {
  type: 'add_rate', name: '_bonus_2', tiers: [{ from: '0', to: '1000000', rate: '0.01' }],
}));
const calendarModel = JSON.parse(await readFile(new URL('../engine/fixtures/calendar-mortgage.json', import.meta.url), 'utf8'));
const calendarSeed = JSON.parse(await readFile(new URL('../engine/fixtures/calendar-mortgage.seed.json', import.meta.url), 'utf8'));
const calendarRevision = { configuration: calendarModel, product_revision: calendarSeed.product_revision };
assert.deepEqual(call({ operation: 'describe_account_type', configuration: calendarModel }).calendars,
  ['bank_fixture', 'branch_fixture', 'settlement_fixture']);
const calendarAccount = call({ operation: 'open_account', ...calendarRevision, inputs: calendarSeed.inputs });
const calendarSolved = call({
  operation: 'preview_account', ...calendarRevision, state: calendarAccount.state, action: calendarSeed.actions[0],
});
assert.equal(calendarSolved.instalments[0].date, '2025-02-18');
assert.equal(Number(calendarSolved.projection.endingPosition), 0);
const calendarTerms = snapshot => call({
  operation: 'inspect_account_terms', ...calendarRevision, state: snapshot.state, date: '2025-02-01',
});
const bindings = calendarTerms(calendarSolved).calendars;
assert.deepEqual(bindings.accountSelection, ['branch_fixture']);
assert.deepEqual(bindings.runtimeDefault, ['bank_fixture']);
const binding = (terms, name) => terms.schedules.find(row => row.name === name);
assert.deepEqual(binding(bindings, 'interest').scheduleSelection, ['settlement_fixture']);
assert.deepEqual(binding(bindings, 'interest').effective, ['settlement_fixture']);
assert.deepEqual(binding(bindings, 'redemption').scheduleSelection, []);
assert.deepEqual(binding(bindings, 'redemption').effective, ['branch_fixture']);
assert.equal(binding(bindings, 'accrual').adjustment, 'NoAdjustment');
assert.equal(binding(bindings, 'accrual').effective, null);
assert.deepEqual(bindings.registered.find(row => row.name === 'branch_fixture'),
  { name: 'branch_fixture', holidays: 3, from: '2025-02-17', to: '2026-12-28' });
assert.deepEqual(calendarTerms(calendarSolved).overrideOptions.calendars,
  ['bank_fixture', 'branch_fixture', 'settlement_fixture']);

const { calendars: _selection, ...defaultInputs } = calendarSeed.inputs;
const defaultAccount = call({ operation: 'open_account', ...calendarRevision, inputs: defaultInputs });
assert.deepEqual(binding(calendarTerms(defaultAccount).calendars, 'redemption').effective, ['bank_fixture']);
assert.equal(defaultAccount.instalments[0].date, '2025-02-17');
assert.throws(() => call({
  operation: 'open_account', ...calendarRevision, inputs: { ...calendarSeed.inputs, calendars: ['nowhere'] },
}), /nowhere/);

const ownSchedule = call({
  operation: 'preview_account', ...calendarRevision, state: calendarSolved.state, action: {
    kind: 'override', id: 'review', from: '2025-02-01', change: { type: 'add_schedule', definition: {
      name: 'review', frequency: 'Monthly', end_type: 'NoEnd', business_day_adjustment: 'NextWorkingDay',
      interval_expression: '1', start_date_expression: 'account.start_date', end_date_expression: null,
      number_of_repeats_expression: null, calendar_names: ['bank_fixture'],
    } },
  },
});
const added = calendarTerms(ownSchedule).calendars.schedules.find(row => row.source === 'account');
assert.deepEqual(added.effective, ['bank_fixture']);
assert.deepEqual(added.scheduleSelection, ['bank_fixture']);

assert.deepEqual(promoTerms('2027-01-02').effectiveRates.map(rate => [rate.name, rate.source, rate.tiers[0].rate]),
  [['interest', 'replacement', '0.0365']]);
assert.equal(promoTerms('2027-01-02').effectiveRates[0].ruleId, 'promo-1');
assert.equal(promoTerms('2027-01-04').effectiveRates[0].tiers[0].rate, '0.01825');
assert.equal(promoTerms('2027-01-04').effectiveRates[0].ruleId, null);
assert.equal(termsOf(withBonus, '2027-01-02').effectiveRates.find(rate => rate.name === 'bonus').source, 'account');
const beforeTiers = call({
  operation: 'open_account', ...revision,
  inputs: { mode: 'forecast', opened_on: '2026-12-01', properties: { margin: '0' }, dates: {} },
});
assert.deepEqual(call({
  operation: 'inspect_account_terms', ...revision, state: beforeTiers.state, date: '2026-12-15',
}).effectiveRates[0].tiers, []);
console.log('WASM checks passed for configurable accounts, replay, terms, dated rate and rule overrides, account-level added rules, effective rates and calendar bindings.');
