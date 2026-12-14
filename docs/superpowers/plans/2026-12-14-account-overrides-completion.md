# Account Overrides Completion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Add account-level Add rules, effective rate and calendar bindings in Terms, and `check_rules_with_calendars` validation.

**Architecture:** New variants on the existing override action are mapped to `AccountChange::Attach` in `engine/src/overrides.rs`. `engine/src/terms.rs` reports effective rates and calendar selectors from engine calls. React only renders them. Spec: `docs/superpowers/specs/2026-12-14-account-overrides-completion-design.md`.

**Tech Stack:** Rust (`transaction-rules =0.3.1`) → WASM, React, TypeScript, Vite, Bun.

## Global Constraints

- Keep `transaction-rules = "=0.3.1"`. Its source is in `~/.cargo/registry/src/*/transaction-rules-0.3.1` (GUIDE.md there). Calendar types come from `business-calendar` (re-exported by the engine crate; check `src/lib.rs`).
- Show only provenance the engine reports. Never label which precedence level "won".
- Do not change `engine/fixtures/mortgage.json` or `tiered-savings-v2.json`: saved accounts are bound to them.
- Keep diffs small and in the existing style (a parallel session is replacing the TypeScript backend).
- If `api/openapi.yaml` exists, update it for any request or response shape change and run `bun run generate:api`.
- If `scripts/check-wasm.mjs` no longer exists, put the engine cases in `engine/src/tests/regression.rs`.
- Test cycle: `bun run build:engine && bun scripts/check-wasm.mjs && bun scripts/check-rest.ts && bun run build`, plus `cargo test --locked --manifest-path engine/Cargo.toml`.
- Commit messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do not push.

---

### Task 1: Account-level Add rules

**Files:**
- Modify: `engine/src/overrides.rs`, `engine/src/accounts.rs` (both `AccountAction::Override` arms), `engine/src/terms.rs` (`overrideOptions`), `src/account-api.ts`, `src/components/account-override-form.tsx`, `src/components/configured-accounts.tsx` (only if the Add button guard or labels need it)
- Create: `src/components/account-add-rule-fields.tsx`
- Test: `scripts/check-wasm.mjs` (append before the final `console.log`)

**Interfaces:**
- `Override::change(self, product, id, from, to, recorded_on) -> EngineResult<(String, Vec<AccountChange>)>`
- TypeScript:

```ts
export interface ScheduleDefinition {
  name: string;
  frequency: 'Daily' | 'Monthly' | 'MonthEnd';
  end_type: 'NoEnd' | 'EndDate' | 'EndRepeats';
  business_day_adjustment: 'NoAdjustment' | 'NextWorkingDay' | 'PreviousWorkingDay' | 'ClosestWorkingDay' | 'NextWorkingDayThisMonthOrPrevious';
  interval_expression: string;
  start_date_expression: string;
  end_date_expression: string | null;
  number_of_repeats_expression: string | null;
  calendar_names?: string[];
}
// added to the AccountOverride union
  | { type: 'add_rate'; name: string; tiers: RateTier[] }
  | { type: 'add_schedule'; definition: ScheduleDefinition }
  | { type: 'add_scheduled_transaction'; name: string; schedule?: string; new_schedule?: ScheduleDefinition; timing: 'StartOfDay' | 'EndOfDay'; transaction_type: string; amount_expression: string }
  | { type: 'add_trigger'; name: string; trigger: string; generated: string; amount_expression: string }
// added to AccountTerms['overrideOptions']
  transactionTypes: string[];   // every product transaction type name
  schedules: string[];          // product schedule names, then 'account:<name>' for each added schedule rule
```

- [ ] **Step 1: Write the failing engine cases**

```js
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
assert.throws(() => addRule(genericAdvanced, 'x', posting({ new_schedule: dailySchedule('bad'), amount_expression: 'account.nope' })));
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
```

Expected amounts follow from: 10000 balance, bonus 3.65% → 1.00/day for 2 and 3 January. If an assertion disagrees with engine behaviour, work out why from the engine source and fix the implementation or the expectation; record the reason in your report. Do not weaken an assertion to make it pass without understanding it.

- [ ] **Step 2:** Run `bun run build:engine && bun scripts/check-wasm.mjs`. Expected: FAIL, `unknown variant add_rate`.

- [ ] **Step 3: Implement** in `overrides.rs`:

```rust
    AddRate { name: String, tiers: Vec<RateTier> },
    AddSchedule { definition: ScheduleType },
    AddScheduledTransaction {
        name: String,
        schedule: Option<String>,
        new_schedule: Option<ScheduleType>,
        timing: Timing,
        transaction_type: String,
        amount_expression: String,
    },
    AddTrigger {
        name: String,
        trigger: String,
        generated: String,
        amount_expression: String,
    },
```

`change` returns a `Vec<AccountChange>`; each rule is `AccountChange::Attach(AccountRule { id, effective_from: from, effective_to: to, recorded_on, action })`. Existing variants return one element. Add rules use `RuleAction::Add(body)` with `RuleBody::Schedule { definition, evaluated: None }`, `RuleBody::ScheduledTransaction(ScheduledTransaction { .. })`, `RuleBody::Trigger(TriggeredTransaction { .. })`, `RuleBody::Rate { .. }`. For a new schedule, attach it first with id `format!("{id}:schedule")` and set the posting's `schedule` to `format!("account:{}", definition.name)`. Return `Err("Choose exactly one of an existing schedule or a new one.".into())` unless exactly one is given. Before building, reject an added name that is blank or contains `:` (`"Enter a rule name without a colon."`), and one the product already uses for the same kind (`format!("The product already has a {label} named {name}. Replace it instead.")`).

- [ ] **Step 4:** In `accounts.rs`, both override arms pass the `Vec` to `runtime.apply_changes(&mut account, &changes, ..)` and then validate the candidate:

```rust
runtime.check_rules_with_calendars(runtime.rules(&account), account.calendar_names())?;
```

- [ ] **Step 5:** In `terms.rs`, add to `overrideOptions`: `"transactionTypes"` (product transaction type names) and `"schedules"` (product `schedule_types` names, then `account:<name>` for every `RuleAction::Add(RuleBody::Schedule { .. })` in `runtime.rules(account)`, without duplicates). If the engine reports resolved account schedule names with the `account:` prefix, keep what it reports.

- [ ] **Step 6:** Run the full test cycle. Expected: PASS.

- [ ] **Step 7: UI.** In `account-override-form.tsx` add a third "Override type" option, "Add rule". Its fields live in `account-add-rule-fields.tsx`, exporting the component and a function that reads `FormData` into an `AccountOverride`. A "Rule kind" select offers "Scheduled posting", "Trigger", "Schedule", "Rate table".
  - All kinds: "Rule name" (required).
  - Scheduled posting: "Schedule" select (`options.schedules` plus "New schedule…"), "Posting time" (Start of day / End of day), "Transaction type" (`options.transactionTypes`), "Amount formula" (required).
  - Trigger: "Triggered by" and "Generates" (both `options.transactionTypes`), "Amount formula".
  - Schedule (also shown when "New schedule…" is chosen): "Schedule name" (for the Schedule kind the rule name is the schedule name, so omit this field there), "Frequency", "Every" (number, default 1), "Starts on" (expression, default `account.start_date`), "Business-day adjustment" (default none). `end_type` is `NoEnd`.
  - Rate table: rows of "Tier from" / "Tier to" / "Rate (decimal)" with "Add tier" and "Remove tier"; start with one row `0` to `1000000000000`.
  Keep the existing labels and layout classes (`field-grid`, `actions`, `table-scroll`). The submit button stays "Preview override". Use `displayModelName`-style labels only for display; values stay engine names. The preview must be cleared on any edit (the form's `onInput={onEdit}` covers inputs and selects; call `onEdit` after adding or removing a tier).
- [ ] **Step 8:** Update `src/account-api.ts` with the types above. Run the full test cycle. Expected: PASS.
- [ ] **Step 9: Commit** `Add account-level rules through the override action`.

---

### Task 2: Effective rates and calendar bindings

**Files:**
- Modify: `engine/src/accounts.rs`, `engine/src/terms.rs`, `src/account-api.ts`, `src/demo-catalog.ts`, `src/components/configured-accounts.tsx`, `src/components/account-add-rule-fields.tsx`
- Create: `engine/fixtures/calendar-mortgage.json`, `engine/fixtures/calendar-mortgage.seed.json`, `src/components/effective-terms.tsx`
- Test: `scripts/check-wasm.mjs`

**Interfaces:**
- Consumes Task 1's `overrideOptions` and add-rule fields.
- TypeScript additions:

```ts
// AccountTypeDescriptor
  calendars: string[];
// AccountOpening
  calendars?: string[];
// AccountTerms
  effectiveRates: { name: string; source: string; ruleId: string | null; tiers: RateTier[] }[];
  calendars: {
    accountSelection: string[];
    runtimeDefault: string[];
    registered: { name: string; holidays: number; from: string | null; to: string | null }[];
    schedules: { name: string; source: string; adjustment: string; scheduleSelection: string[]; effective: string[] | null }[];
  };
// AccountTerms['overrideOptions']
  calendars: string[];
```

- [ ] **Step 1: Fixtures.** `calendar-mortgage.json` is a copy of `mortgage.json` with: `"name": "calendar_mortgage"`; the `interest` schedule with `"business_day_adjustment": "NextWorkingDayThisMonthOrPrevious"` and `"calendar_names": ["settlement_fixture"]`; the `redemption` schedule with `"business_day_adjustment": "NextWorkingDay"` and no `calendar_names`; and a top-level `"calendars"` array in the `business_calendar::Calendar` serde shape (`name`, `is_default`, `holidays: [{ "description", "value" }]`):
  - `bank_fixture` (`is_default: true`): 2025-01-01, 2025-12-25, 2026-01-01, 2026-12-25, 2027-01-01
  - `branch_fixture`: 2025-02-17, 2025-12-26, 2026-12-28
  - `settlement_fixture`: 2025-03-17, 2026-03-17, 2027-03-17
  Descriptions read "Fixture holiday".

  `calendar-mortgage.seed.json` is `mortgage.seed.json` with `"id": "calendar-mortgage"`, `"label": "Calendar Mortgage"`, `"product_revision": "calendar-mortgage-v1"`, and `"calendars": ["branch_fixture"]` inside `inputs`.

- [ ] **Step 2: Failing engine cases**

```js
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
assert.equal(promoTerms('2027-01-04').effectiveRates[0].tiers[0].rate, '0.01825');
assert.equal(termsOf(withBonus, '2027-01-02').effectiveRates.find(rate => rate.name === 'bonus').source, 'account');
```

If a first-instalment date differs, confirm it against the engine's `instalments` for a forecast account with no solve; the solve action may be needed before instalments are listed, in which case assert on the solved preview for the default account too.

- [ ] **Step 3:** Run the cycle; expected FAIL on `calendars`.

- [ ] **Step 4: Implement calendars in `accounts.rs`.** `ProductConfiguration` gains `#[serde(default)] calendars: Vec<Calendar>`. Add

```rust
fn build_runtime(product: AccountType, calendars: &[Calendar]) -> EngineResult<AccountTypeRuntime> {
    let mut builder = AccountTypeRuntime::builder(product);
    for calendar in calendars {
        builder = builder.calendar(calendar.clone());
    }
    Ok(builder.build()?)
}
```

and use it at every `AccountTypeRuntime::new(configuration.product)` site. `describe` returns `"calendars"` (names). `OpenInputs` gains `#[serde(default)] calendars: Vec<String>`, assigned to `params.calendar_names`. `inspect_terms` passes `&configuration.calendars` to `terms::inspect`.

- [ ] **Step 5: Implement `terms.rs`.**
  - `effectiveRates`: for each `(name, source)` in `resolved.rates`, tiers come from the rule with the reported id (`runtime.rules(account)`, `Add`/`Replace` `RuleBody::Rate`), or, for `Source::Product`, from the product table with `tiers.range(..=date).next_back().or_else(|| tiers.first_key_value())`.
  - `calendars.schedules`: for each `(name, source)` in `resolved.schedules`, the active definition is the reported rule's `RuleBody::Schedule { definition, .. }`, or the product `ScheduleType`. Report `adjustment` (its serde string), `scheduleSelection` (`definition.calendar_names`), and `effective` from `runtime.effective_calendar_names(account, &name, date)?`.
  - `accountSelection` = `account.calendar_names()`, `runtimeDefault` = `runtime.default_calendar_names()`.
  - `registered`: for each configured calendar, in name order: `name`, holiday count, first and last holiday date (`Calendar` keeps holidays private; read them from `serde_json::to_value(calendar)`).
  - `overrideOptions.calendars`: registered names.
- [ ] **Step 6:** Full test cycle; expected PASS.

- [ ] **Step 7: UI.**
  - `effective-terms.tsx` renders two sections from `AccountTerms`: "Effective rates" (one table per rate: name, source, From / To / Rate) and, only when `calendars.registered` is not empty or a schedule has an adjustment other than `NoAdjustment`, "Calendar bindings": a sentence "The engine selects a schedule's own calendars first, then the account's, then the runtime default.", a table with columns Schedule, Source, Adjustment, Schedule calendars, Account calendars, Runtime default, Used (show "—" for an empty list and "Not adjusted" for `effective: null`), and a line per registered calendar with its holiday count and date coverage, labelled as fixture data when the name ends in `_fixture`. Wrap tables in `table-scroll`. Use `displayModelName` for names.
  - Render it inside the Terms panel in `configured-accounts.tsx`, under "Resolved rules".
  - Opening form (`OpenConfiguredAccount`): when `descriptor.calendars.length > 0`, a fieldset "Account calendars (optional)" with a checkbox per calendar; send `calendars` only when at least one is checked.
  - Add-rule schedule fields: when `options.calendars.length > 0`, "Schedule calendars (optional)" checkboxes that set `calendar_names`.
  - `demo-catalog.ts`: add the calendar mortgage pair to `bundledAccounts`. Check `src/main.tsx` and other consumers of `bundledAccounts` for assumptions about two accounts (names, routes, portfolio cards) and fix what the third one breaks.
- [ ] **Step 8:** Update `src/account-api.ts`. Full test cycle; expected PASS.
- [ ] **Step 9: Commit** `Show effective rates and calendar bindings in Terms`.

---

### Task 3: Deploy, verify, mark shipped (controller)

- [ ] After each task: rebase on `origin/main`, run the cycle, verify in the browser, `git push origin HEAD:main`, `gh run watch`, verify on https://freesidenomad.github.io/transaction-rules-demo/.
- [ ] Deployed mortgage check: open Fixed Mortgage Terms, replace the rate table from a later date, preview, apply, confirm revised instalments and zero ending position, reload.
- [ ] Update the `PLAN.md` release row to **Shipped** and the status paragraph. Commit and push.
