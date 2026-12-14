import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import init, { dispatch } from '../public/engine/transaction_rules_browser.js';
import { noHistoryFilters, tracedPostingHistory } from '../src/lib/savings-history.ts';

await init({ module_or_path: await readFile(new URL('../public/engine/transaction_rules_browser_bg.wasm', import.meta.url)) });
const call = request => JSON.parse(dispatch(JSON.stringify(request)));

const { state, history, openDate, ledger, actionDates } = call({ operation: 'open_savings' });
assert.equal(openDate, '2027-01-04');
assert.deepEqual(ledger.map(row => row.actionDate), ['2027-01-01', '2027-01-01', '2027-01-02', '2027-01-03']);
assert.ok(ledger.every(row => Number(row.positions.balance) === 10000));
assert.deepEqual(ledger.map(row => Number(row.positions.accrued)), [0, 0.5, 1, 1.5]);
const dayEnd = call({ operation: 'run_savings_day_end', state, history, action_dates: actionDates });
assert.equal(dayEnd.openDate, '2027-01-05');
assert.equal(dayEnd.ledger.at(-1).valueDate, '2027-01-04');
assert.equal(dayEnd.ledger.at(-1).actionDate, '2027-01-04');
assert.equal(Number(dayEnd.ledger.at(-1).positions.accrued), 2);
const restoredDay = call({ operation: 'inspect_savings', state: dayEnd.state, history: dayEnd.history, action_dates: dayEnd.actionDates, operations: dayEnd.operations });
assert.deepEqual(restoredDay, dayEnd);
const legacy = call({ operation: 'inspect_savings', state, history });
assert.equal(legacy.openDate, openDate);
assert.equal(legacy.ledger[0].actionDate, null);
assert.equal(Number(legacy.ledger.at(-1).positions.accrued), 1.5);
const deposit = call({
  operation: 'preview_savings',
  state,
  history,
  action_dates: actionDates,
  change: { kind: 'deposit', date: '2027-01-02', amount: '10000' },
});
assert.deepEqual(deposit.ledger.filter(row => row.adjustment).map(row => Number(row.amount)), [1, 1]);
assert.deepEqual(deposit.ledger.slice(ledger.length).map(row => row.actionDate), ['2027-01-04', '2027-01-04', '2027-01-04']);
assert.deepEqual(deposit.ledger.slice(ledger.length).map(row => Number(row.positions.accrued)), [1.5, 2.5, 3.5]);
const legacyReplay = call({
  operation: 'inspect_savings', state: deposit.state, history: deposit.history, action_dates: deposit.actionDates,
});
const legacyAdjustment = legacyReplay.ledger.find(row => row.adjustment);
assert.equal(Number(legacyAdjustment.legacyAdjustment.previousAmount), 0.5);
assert.equal(Number(legacyAdjustment.legacyAdjustment.recalculatedAmount), 1.5);
const laterValueFirst = call({
  operation: 'preview_savings', state, history, action_dates: actionDates,
  change: { kind: 'deposit', date: '2027-01-03', amount: '100' },
});
const earlierValueSecond = call({
  operation: 'preview_savings', state: laterValueFirst.state, history: laterValueFirst.history,
  action_dates: laterValueFirst.actionDates, operations: laterValueFirst.operations,
  change: { kind: 'deposit', date: '2027-01-02', amount: '200' },
});
const balanceRows = tracedPostingHistory(earlierValueSecond.ledger, ['balance'], false, noHistoryFilters);
assert.deepEqual(balanceRows.map(row => [row.actionDate, row.valueDate]), [
  ['2027-01-01', '2027-01-01'], ['2027-01-04', '2027-01-02'], ['2027-01-04', '2027-01-03'],
]);
const filteredRows = tracedPostingHistory(earlierValueSecond.ledger, ['balance'], false, {
  ...noHistoryFilters, through: '2027-01-02', type: 'deposit', origin: 'External',
});
assert.deepEqual(filteredRows.map(row => row.valueDate), ['2027-01-01', '2027-01-02']);
const accrualRows = tracedPostingHistory(earlierValueSecond.ledger, ['accrued'], false, noHistoryFilters);
assert.ok(accrualRows.length > 0 && accrualRows.every(row => row.type === 'daily_interest'));

const margin = call({
  operation: 'preview_savings',
  state: deposit.state,
  history: deposit.history,
  change: { kind: 'margin', date: '2027-01-02', value: '0.0365' },
});
const latest = margin.ledger.slice(deposit.ledger.length);
assert.deepEqual(latest.filter(row => row.adjustment).map(row => Number(row.amount)), [2, 2]);
assert.equal(Number(margin.accrued), 7.5);

const opened = call({
  operation: 'open_savings_account',
  product_revision: 'tiered-savings-v1',
  opened_on: '2027-01-07',
  opening_deposit: '123.45',
  margin: '0.001',
});
assert.equal(opened.balance, '123.45');
assert.equal(opened.productRevision, 'tiered-savings-v1');
assert.equal(opened.ledger.length, 1);
assert.equal(opened.ledger[0].valueDate, '2027-01-07');
assert.throws(() => call({
  operation: 'open_savings_account',
  product_revision: 'tiered-savings-v1',
  opened_on: '2027-01-07',
  opening_deposit: '-5',
  margin: '0',
}));
const newlyPosted = call({
  operation: 'preview_savings',
  state: opened.state,
  history: opened.history,
  change: { kind: 'deposit', date: '2027-01-07', amount: '1.00' },
});
assert.equal(newlyPosted.balance, '124.45');
assert.equal(newlyPosted.productRevision, 'tiered-savings-v2');
assert.equal(newlyPosted.ledger.length, 2);

const saved = snapshot => ({
  state: snapshot.state,
  history: snapshot.history,
  action_dates: snapshot.actionDates,
  operations: snapshot.operations,
});
const withdrawal = call({
  operation: 'preview_savings',
  ...saved(call({ operation: 'inspect_savings', state, history, action_dates: actionDates })),
  change: { kind: 'withdrawal', date: '2027-01-02', amount: '1000.00' },
});
const sameDayWithdrawal = call({
  operation: 'preview_savings', state, history, action_dates: actionDates,
  change: { kind: 'withdrawal', date: '2027-01-04', amount: '25.00' },
});
assert.equal(Number(sameDayWithdrawal.balance), 9975);
assert.equal(sameDayWithdrawal.ledger.at(-1).valueDate, '2027-01-04');
assert.equal(sameDayWithdrawal.ledger.at(-1).actionDate, '2027-01-04');
assert.equal(sameDayWithdrawal.ledger.at(-1).adjustment, false);
assert.equal(Number(withdrawal.balance), 9000);
const withdrawalOperation = withdrawal.operations.at(-1);
assert.equal(withdrawalOperation.kind, 'withdrawal');
assert.equal(withdrawalOperation.valueDate, '2027-01-02');
assert.equal(withdrawalOperation.actionDate, '2027-01-04');
const adjusted = withdrawal.ledger.filter(row => row.adjustment);
assert.deepEqual(adjusted.map(row => Number(row.amount)), [-0.05, -0.05]);
assert.deepEqual(adjusted.map(row => {
  const detail = withdrawalOperation.adjustments[row.sequence];
  return [Number(detail.previousAmount), Number(detail.recalculatedAmount)];
}), [[0.5, 0.45], [0.5, 0.45]]);
assert.equal(withdrawal.ledger.find(row => row.type === 'withdrawal').positions.balance, '9000.00');
assert.throws(() => call({
  operation: 'preview_savings', ...saved(withdrawal),
  change: { kind: 'withdrawal', date: '2027-01-04', amount: '9000.01' },
}), /funds/i);
assert.throws(() => call({
  operation: 'preview_savings', ...saved(withdrawal),
  change: { kind: 'withdrawal', date: '2027-01-04', amount: '0.005' },
}), /decimal places/i);
const previewClose = call({ operation: 'preview_savings_day_end', ...saved(withdrawal) });
assert.equal(previewClose.snapshot.openDate, '2027-01-05');
assert.equal(Number(previewClose.snapshot.accrued), 1.85);
assert.deepEqual(call({ operation: 'inspect_savings', ...saved(withdrawal) }), withdrawal);
const confirmedClose = call({
  operation: 'confirm_savings_day_end', ...saved(withdrawal), pending: previewClose.pending,
});
assert.deepEqual(confirmedClose, previewClose.snapshot);
assert.throws(() => call({
  operation: 'confirm_savings_day_end', ...saved(confirmedClose), pending: previewClose.pending,
}));
const changedBeforeClose = call({
  operation: 'preview_savings', ...saved(withdrawal),
  change: { kind: 'deposit', date: '2027-01-04', amount: '1.00' },
});
assert.throws(() => call({
  operation: 'confirm_savings_day_end', ...saved(changedBeforeClose), pending: previewClose.pending,
}));

const batchClose = call({
  operation: 'preview_savings_day_end', ...saved(withdrawal), target_open_date: '2027-01-07',
});
assert.equal(batchClose.snapshot.openDate, '2027-01-07');
const closedDates = ['2027-01-04', '2027-01-05', '2027-01-06'];
assert.deepEqual(
  batchClose.snapshot.ledger.slice(withdrawal.ledger.length).map(row => [row.valueDate, row.actionDate]),
  closedDates.map(date => [date, date]),
);
const sequentialClose = closedDates.reduce(snapshot => call({
  operation: 'run_savings_day_end', ...saved(snapshot),
}), withdrawal);
assert.deepEqual(batchClose.snapshot, sequentialClose);
assert.deepEqual(call({ operation: 'inspect_savings', ...saved(withdrawal) }), withdrawal);
assert.deepEqual(call({
  operation: 'confirm_savings_day_end', ...saved(withdrawal), pending: batchClose.pending,
}), batchClose.snapshot);
assert.throws(() => call({
  operation: 'confirm_savings_day_end', ...saved(confirmedClose), pending: batchClose.pending,
}));
for (const date of ['2027-01-03', '2027-01-04']) {
  assert.throws(() => call({
    operation: 'preview_savings_day_end', ...saved(withdrawal), target_open_date: date,
  }), /after the current business date/i);
}

const changedMargin = call({
  operation: 'preview_savings', ...saved(withdrawal),
  change: { kind: 'margin', date: '2027-01-02', value: '0.0365' },
});
const laterMargin = call({
  operation: 'preview_savings', ...saved(changedMargin),
  change: { kind: 'margin', date: '2027-01-09', value: '0.01' },
});
const marginOn = date => call({ operation: 'inspect_savings_terms', ...saved(laterMargin), date });
assert.deepEqual(marginOn('2027-01-01').properties[0].active, { effectiveFrom: '2027-01-01', value: '0' });
const january2 = marginOn('2027-01-02');
assert.deepEqual(january2.properties[0].active, { effectiveFrom: '2027-01-02', value: '0.0365' });
assert.deepEqual(january2.properties[0].timeline.map(row => row.effectiveFrom), [
  '2027-01-01', '2027-01-02', '2027-01-09',
]);
assert.equal(marginOn('2027-01-09').properties[0].active.value, '0.01');
assert.ok(january2.rules.some(row => row.kind === 'rate' && row.name === 'interest' && row.source === 'product'));

const legacyForReplay = call({
  operation: 'open_savings_account', product_revision: 'tiered-savings-v1',
  opened_on: '2027-01-01', opening_deposit: '100', margin: '0',
});
const migrated = call({ operation: 'inspect_savings', ...saved(legacyForReplay) });
assert.equal(migrated.productRevision, 'tiered-savings-v2');
assert.deepEqual(migrated.ledger, legacyForReplay.ledger);
assert.deepEqual(migrated.operations, legacyForReplay.operations);
assert.equal(migrated.earliestValueDate, '2027-01-01');
const firstRoll = call({ operation: 'run_savings_day_end', ...saved(legacyForReplay) });
const earlierWithdrawal = call({
  operation: 'preview_savings', ...saved(firstRoll),
  change: { kind: 'withdrawal', date: '2027-01-02', amount: '80' },
});
const laterDeposit = call({
  operation: 'preview_savings', ...saved(earlierWithdrawal),
  change: { kind: 'deposit', date: '2027-01-02', amount: '200' },
});
assert.throws(() => call({
  operation: 'preview_savings', ...saved(laterDeposit),
  change: { kind: 'withdrawal', date: '2027-01-01', amount: '30' },
}), /Insufficient funds on 2027-01-02/);

const solved = call({
  operation: 'solve_mortgage',
  fixed: [['2025-02-15', '3000']],
  from: '2025-01-15',
  adjust_final: true,
});
assert.equal(solved.schedule.length, 360);
assert.equal(solved.schedule[0].amount, '3000');
assert.equal(Number(solved.endingPosition), 0);
const mortgageScenario = call({
  operation: 'solve_mortgage',
  fixed: [['2025-02-15', '3000'], ['2025-03-15', '0']],
  from: '2025-02-15',
  adjust_final: true,
});
assert.deepEqual(mortgageScenario.schedule.slice(0, 2).map(row => [row.amount, row.fixed]), [
  ['3000', true], ['0', true],
]);
assert.equal(Number(mortgageScenario.endingPosition), 0);
assert.ok(mortgageScenario.schedule.at(-1).adjusted);
assert.deepEqual(call({ operation: 'restore_mortgage', state: mortgageScenario.state }), mortgageScenario);
assert.throws(() => call({
  operation: 'solve_mortgage',
  fixed: [['2025-02-15', '3000'], ['2025-02-15', '0']],
  from: '2025-01-15',
  adjust_final: true,
}), /once/i);

const configuration = JSON.parse(await readFile(new URL('../engine/fixtures/mortgage.json', import.meta.url), 'utf8'));
assert.equal(call({ operation: 'validate_account_type', configuration }).name, 'mortgage');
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
assert.deepEqual(solvedGeneric.instalments[0], { date: '2025-02-15', amount: '3000' });
console.log('WASM checks passed for live replay, terms and legacy revisions, mortgage solving, and the generic account contract.');

const savingsModel = JSON.parse(await readFile(new URL('../engine/fixtures/tiered-savings-v2.json', import.meta.url), 'utf8'));
const savingsSeed = JSON.parse(await readFile(new URL('../engine/fixtures/tiered-savings.seed.json', import.meta.url), 'utf8'));
const revision = { configuration: savingsModel, product_revision: savingsSeed.product_revision };
const genericSeed = call({ operation: 'open_account', ...revision, inputs: savingsSeed.inputs });
const genericAdvanced = call({
  operation: 'preview_account', ...revision, state: genericSeed.state, action: savingsSeed.actions[0],
});
assert.deepEqual(genericAdvanced.postings.map(row => row.actionDate), ledger.map(row => row.actionDate));
const genericBackdate = call({
  operation: 'preview_account', ...revision, state: genericAdvanced.state,
  action: { kind: 'post', transaction_type: 'deposit', amount: '10000', value_date: '2027-01-02' },
});
assert.deepEqual(genericBackdate.postings.filter(row => row.adjustment).map(row => Number(row.amount)), [1, 1]);
assert.deepEqual(genericBackdate.operations.at(-1).adjustments, deposit.operations.at(-1).adjustments);
