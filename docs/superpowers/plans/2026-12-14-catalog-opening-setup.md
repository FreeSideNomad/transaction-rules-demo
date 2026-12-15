# Catalog Opening Setup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A newly opened account of each catalog product gets the product-defining setup that only its seed had, so it reproduces the catalog figures.

**Architecture:** The opening recipe gains positional fixed instalments on `solve` steps and a new `override` step kind. The engine adapter resolves positions against the account's instalments. Seven catalog recipes use them, their seeds drop the duplicated setup actions, and the Product Studio steps editor edits both structurally.

**Tech Stack:** Rust (`transaction-rules` 0.3.1, serde, jiff, rust_decimal), React 19 + TypeScript, Bun tests, Playwright (Chromium).

Spec: `docs/superpowers/specs/2026-12-14-catalog-opening-setup-design.md`. Read it first.

## Global Constraints

- Cargo: always `-j 4` and `-- --test-threads 4`. Run from `engine/`: `cargo test -j 4 --lib <filter> -- --test-threads 4`.
- Never edit any `calendars` block in `engine/fixtures/**`. A parallel session owns them.
- Every document without the new keys must serialise exactly as authored, because `bundled_documents_serialize_as_authored` and the catalog fixtures rely on it. Use `#[serde(default, skip_serializing_if = "Vec::is_empty")]` and `Option` with `skip_serializing_if`.
- User-facing messages are plain sentences ending in a full stop. They name things by label, and they don't use "please" or "successfully".
- Commit after each task, with a message ending in `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Don't push.
- Test-first: write the failing test, see it fail, implement, see it pass.

---

### Task 1: Adapter resolves positional fixed instalments

**Files:**
- Modify: `engine/src/accounts.rs`. The `AccountAction::Solve` variant is near line 259 and its handler near line 711.
- Test: add `#[cfg(test)] mod fixed_positions_tests` at the end of `engine/src/accounts.rs`, or extend an existing adapter test module if there is one (`grep -n "mod tests" engine/src/accounts.rs engine/src/tests/*.rs`). Tests that open accounts through the adapter live in `engine/src/tests/service.rs` and `engine/src/tests/regression.rs`, which show how to build a forecast account. The simplest route is `crate::accounts::open` plus `crate::accounts::preview` (`grep -n "pub(crate) fn" engine/src/accounts.rs`) with `engine/fixtures/catalog/08-balloon-mortgage.json`.
- Modify: `api/openapi.yaml`, the `SolveAction` schema near line 1470.

**Interfaces:**
- Produces: the engine action JSON `{"kind":"solve","from":D,"fixed":{},"adjust_final":B,"fixed_instalments":[{"at":"first"|"last","count":N,"amount":"150000"}]}`. `fixed_instalments` is optional and defaults to empty, and `count` is optional with a default of 1. Task 2 emits exactly this shape.

- [ ] **Step 1: Write failing tests.** Use the balloon configuration: forecast mode, opened 2025-01-31, `advance` 500000, `payment` 0, `end_date` 2030-06-30, calendars `["US","GB"]`. Open it, then run a solve action with `fixed_instalments: [{"at":"last","amount":"150000"}]`, `adjust_final: true`, from 2025-01-31. Assert that the view's last instalment is `{"date":"2030-06-28","amount":"150000","fixed":true}` and the first is `2025-02-28` `6944.66`. Add three more tests:
  - `{"at":"first","count":2,"amount":"7000"}` fixes the first two dates.
  - `count` 1000 errors with "There are only 65 instalments on or after 2025-01-31."
  - `{"at":"last"}` combined with dated `fixed: {"2030-06-28":"1"}` errors with "The instalment on 2030-06-28 is fixed twice."
- [ ] **Step 2: Run them and confirm they fail.** `cargo test -j 4 --lib fixed_positions -- --test-threads 4` should fail, because the unknown field is ignored or the assertion fails.
- [ ] **Step 3: Implement.**

```rust
#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum InstalmentEnd { First, Last }

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct FixedInstalments {
    at: InstalmentEnd,
    #[serde(default = "one")]
    count: usize,
    amount: Decimal,
}
fn one() -> usize { 1 }
```

Add `#[serde(default)] fixed_instalments: Vec<FixedInstalments>` to `AccountAction::Solve`. At the top of the Solve handler, before the unfix loop, merge the positions into a mutable `fixed`:

```rust
let mut fixed = fixed;
if !fixed_instalments.is_empty() {
    let slots: Vec<Date> = runtime.instalments(&account).into_iter()
        .map(|(date, _)| date).filter(|date| *date >= from).collect();
    for entry in fixed_instalments {
        if entry.count > slots.len() {
            return Err(format!("There are only {} instalments on or after {from}.", slots.len()).into());
        }
        let picked = match entry.at {
            InstalmentEnd::First => &slots[..entry.count],
            InstalmentEnd::Last => &slots[slots.len() - entry.count..],
        };
        for &date in picked {
            if fixed.insert(date, entry.amount).is_some() {
                return Err(format!("The instalment on {date} is fixed twice.").into());
            }
        }
    }
}
```

The existing code then validates the amounts, fixes, solves and sets the flags.
- [ ] **Step 4: Update `SolveAction` in `api/openapi.yaml`.** Add an optional `fixed_instalments` array whose items are `{at: enum [first,last], count: integer minimum 0 default 1, amount: string}`, with `additionalProperties: false`, `required: [at, amount]`, and the description "Instalments to keep, by position among those on or after from." Run `bun run generate:api` and `bun run lint:api`.
- [ ] **Step 5: Run the tests and confirm they pass,** with the full Rust suite: `cargo test -j 4 -- --test-threads 4`.
- [ ] **Step 6: Commit** with "Fix instalments by position in a solve action".

---

### Task 2: Recipe model, expansion, field modes and validation

**Files:**
- Modify: `engine/src/presentation/model.rs`, where `Step` is near line 288.
- Modify: `engine/src/presentation/recipe.rs`. The `expand` steps loop is near line 140.
- Modify: `engine/src/presentation/resolve.rs`, in `set_field_modes`.
- Modify: `engine/src/presentation/validate.rs`. The steps loop is near line 432.
- Modify: `engine/src/overrides.rs`. Make `Override` deserialisable from the validator; it is already `pub(crate)`, so `serde_json::from_value::<crate::overrides::Override>` works. Check that it has `#[serde(tag = "type", rename_all = "snake_case")]`.
- Modify: `api/openapi.yaml`, the `OpeningStep` schema near line 1778. Add the new `RecipeOverrideChange` schema. Then regenerate `src/api/schema.d.ts`.
- Test: `engine/src/presentation/tests.rs`.

**Interfaces:**
- Consumes: the Task 1 engine action shape.
- Produces the Rust model:

```rust
pub enum Step {
    Solve {
        from: Source,
        adjust_final: bool,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        fixed: Vec<FixedInstalment>,
    },
    Advance { to: Source },
    Override {
        id: String,
        from: Source,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        to: Option<Source>,
        /// An account override's change; a rate tier's `rate` may be a source.
        change: serde_json::Value,
    },
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FixedInstalment {
    pub at: InstalmentEnd, // enum First/Last, snake_case
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub count: Option<Source>,
    pub amount: Source,
}
```

- Produces in TS (after `generate:api`): `Step` in `src/lib/presentation-doc.ts` includes `{kind:'override', id, from, to?, change}`, and solve gets `fixed?: {at:'first'|'last'; count?: Source; amount: Source}[]`.

- [ ] **Step 1: Write failing tests** in `presentation/tests.rs`, following the existing expansion tests (`grep -n "fn expand\|expand(" engine/src/presentation/tests.rs`, which shows how they build a `Display` with `resolve` and `EngineNames`):
  1. A solve step with `fixed: [{at: last, amount: field balloon}]` and balloon `150000` expands to a step with `"fixed_instalments": [{"at":"last","count":1,"amount":"150000"}]` and `"fixed": {}`.
  2. `at: first` with `count` from an integer field set to `6` and amount `200` expands to `count: 6`.
  3. An entry whose amount field is empty and not required, with no default, is omitted from `fixed_instalments`.
  4. An override step with `from: opened_on + 1 day` and `change: {type: rate, name: drawn_rate, tiers: [{from:"0", to:"100000000", rate: {source: percent, of: {source: field, field: r}}}]}`, where r = `3.65`, expands to `{"kind":"override","id":"neg-drawn","from":"2027-01-02","to":null,"change":{... "rate":"0.0365"}}`. Without `to`, the expansion has `"to": null`.
  5. An override step whose `from` field is empty emits no step.
  6. Field modes: a field used only in an override step is active in both modes of a live+forecast type. A field used only in `fixed` is active in forecast only.
  7. Validation errors, with exact paths:
     - an empty id, or one with a colon: `/opening/steps/0/id`, `invalid_value`;
     - a duplicate id: `/opening/steps/1/id`, `invalid_value`, "The override id x is used twice.";
     - `from` pointing at a decimal field: the existing `source` kind error at `/opening/steps/0/from`;
     - `change: {"type":"rate"}` with its tiers missing: `/opening/steps/0/change`, `invalid_value`, with the message "This is not an account override: …" plus the serde error's text;
     - a tier rate source pointing at a date field: `/opening/steps/0/change/tiers/0/rate`;
     - a `fixed` amount from a date field: `/opening/steps/0/fixed/0/amount`;
     - a `fixed` count from a decimal field with a non-integer `fixed` value: `/opening/steps/0/fixed/0/count`.
  8. Round trip: an override step and a solve step with `fixed` serialise exactly as authored, and a solve step without `fixed` serialises without the key.
- [ ] **Step 2: Run the tests and confirm they fail** (compile errors count as failing): `cargo test -j 4 --lib presentation -- --test-threads 4`.
- [ ] **Step 3: Implement.**
  - **recipe.rs**: for `Step::Solve` in forecast mode, evaluate each entry. Skip it if its amount is `None`. `count` defaults to 1; otherwise it must be `Value::Decimal` with no fraction, converted to `u64`, or else diagnose `out_of_range` at the field. Emit `"fixed_instalments"` only when non-empty, so existing expansion tests keep `{kind, from, fixed, adjust_final}`.
  - **recipe.rs**: for `Step::Override` in any mode, evaluate `from`. If it is empty, skip. `to` is `None` or empty → `Json::Null`. Clone `change`, and when `change["tiers"]` is an array, replace each `tier["rate"]` that is an object: deserialise it as `Source`, evaluate it, and require `Value::Decimal`, putting in its text. When the rate source is empty, push the `required` diagnostic "Enter the rate for override {id}." at the source's field path.
  - **resolve.rs `set_field_modes`**: `Solve` collects `from` plus each fixed entry's count and amount into `forecast`. `Override` collects `from`, `to` and every tier rate source into `always`. Add a helper `fn tier_sources(change: &Json) -> Vec<Source>` in `model.rs`, which recipe and validate reuse.
  - **validate.rs**:
    - `Solve` availability stays as it is.
    - Fixed entries: `self.source(amount, Kind::Decimal, …/fixed/{j}/amount)`, and count `Kind::Decimal` at `…/count`.
    - `Override` is available in every mode.
    - The id rules.
    - `from`/`to` are `Kind::Date`.
    - Tier sources are `Kind::Decimal` at `…/change/tiers/{t}/rate`.
    - The shape check: clone the change, replace the object tier rates with `"0"`, then `serde_json::from_value::<crate::overrides::Override>`, and on `Err(e)` push `invalid_value` at `…/change`.
    - Make sure every field a step uses is added to `self.used`, so the "No value of the opening uses the field" check stays correct.
  - **openapi.yaml**: add the solve variant's `fixed` and the override variant (`required: [kind, id, from, change]`, `change: $ref RecipeOverrideChange`). `RecipeOverrideChange` is `AccountOverride` with `rate` widened: define it as `allOf`/`oneOf` copying the `rate` and `add_rate` variants with tier `rate: oneOf [string, PresentationSource]`, plus `$ref`s to the other `AccountOverride` variants (look at how `AccountOverride` is written at line 1152). Run `bun run generate:api && bun run lint:api && bunx tsc --noEmit`. Fix the TS compile errors the new `Step` union causes in `src/lib/presentation-edit.ts` (line 82 maps steps; keep `fixed` and handle `override`, passing it through unchanged) and in `src/lib/recipe-summary.ts` (describe override steps as "Adds override {id} from {from}"; solve steps with fixed say "…, fixing the last instalment at {amount}" or "the first {count} instalments at {amount}"). Add Bun tests for both in the existing `*.test.ts` files beside them.
  - Conformance: run `cargo test -j 4 --lib conformance -- --test-threads 4` and update any conformance sample that lists the step schema.
- [ ] **Step 4: Run all Rust tests, `bun test` and `bunx tsc --noEmit`, and confirm they pass.**
- [ ] **Step 5: Commit** with "Fix instalments and add overrides from the opening recipe".

---

### Task 3: Catalog recipes, seeds, descriptions and catalog opening tests

**Files:**
- Modify the `.presentation.json` files under `engine/fixtures/catalog/`: 07, 08, 10, 11, 15, 19, 20 (`opening` and `account_type.description` only).
- Modify the `.seed.json` files under `engine/fixtures/catalog/`: 07, 08, 10, 11, 15, 19, 20 (`actions` only).
- Create: `engine/src/tests/catalog/opening.rs`, registered with `mod opening;` in `engine/src/tests/catalog/mod.rs`.
- Use: `engine/src/tests/catalog/opening_baseline.json`, which is already committed. It holds the positions and instalments of the seven seeded accounts before this change.
- Modify: `SEEDED_INSTALMENTS` in `engine/src/tests/catalog/mod.rs`. Add `("balloon-mortgage", "2030-06-28", "150000")`.

**Interfaces:**
- Consumes: the Task 2 recipe JSON (`fixed`, `override`) and Task 1.

- [ ] **Step 1: Write the failing test `opening.rs`.** For each product, given as (seed file, seed id):
  1. Run `block_on(service.ensure_seeded())`.
  2. Read the seed JSON and take its `form` and `product_revision`.
  3. Call `service.preview_opening(&revision, OpeningRequest::Form(serde_json::from_value(form)))`, then `service.open_account("fresh", preview["id"], None)`.
  4. Find the new id in the result (look at how `tests/service.rs` reads it).
  5. For each remaining seed action **after this task's seed edit**, use a hard-coded list per product below (the seed file is the same list once edited): call `service.preview_action(&id, revision, action)` and then `apply_action(&id, revision, preview["id"])`, increasing `revision` by 1 each time.
  6. Assert that `get_account(&id)["record"]["snapshot"]` `positions` and `instalments` equal `opening_baseline.json[seed id]`. Compare the full arrays for equality; if the key order differs, compare as `serde_json::Value`.

  Remaining servicing actions per product:
  - 07: `forecast` to 2035-01-15.
  - 08: `forecast` to 2030-06-30.
  - 10: `forecast` to 2030-01-02.
  - 11: `forecast` to 2027-07-07.
  - 15: `advance` to 2027-03-01.
  - 19: post `margin_borrow` 50000 on 2027-02-01; `advance` to 2027-02-15; `property` `custody_units` from 2027-02-11, value 20; `advance` to 2027-03-02.
  - 20: `advance` to 2027-01-05; post `cash_out` 8000 on 2027-01-05; `advance` to 2027-01-06.

  The forms come straight from the seed, so the new fields take their defaults. Add one test that also asserts the seeded accounts themselves still equal the baseline (`get_account(seed id)`).
- [ ] **Step 2: Run the tests and confirm they fail:** `cargo test -j 4 --lib catalog::opening -- --test-threads 4`. The fresh accounts lack the setup.
- [ ] **Step 3: Edit the recipes as spec D3 says.** Exact JSON:
  - **07**: append to `opening.steps`, **before** the solve step: `{"kind":"override","id":"io-phase","from":{"source":"opened_on"},"to":{"source":"date_offset","from":{"source":"opened_on"},"years":{"source":"field","field":"io_years"},"days":{"source":"fixed","value":"1"}},"change":{"type":"suppress","kind":"Schedule","name":"redemption"}}`.
  - **08**: field `{"id":"balloon","label":"Balloon payment","type":"decimal","unit":"currency","default":"150000","min":"0","help":"Fixed as the final instalment on the adjusted maturity date; the level instalments are solved around it. The catalog example uses 150,000."}`. Add it to the layout group, and on the solve step add `"fixed":[{"at":"last","amount":{"source":"field","field":"balloon"}}]`.
  - **10**: field `residual` ("Guaranteed residual", currency, default 15000, min 0, with help on the buyout on the adjusted maturity), plus layout and `fixed` last.
  - **11**: fields `promo_instalments` (integer, unit absent or `number`, as other integer fields do, default 6, min 0, label "Promotional instalments") and `promo_instalment` (currency, default 200, min 0, label "Promotional instalment"), plus layout and `"fixed":[{"at":"first","count":{"source":"field","field":"promo_instalments"},"amount":{"source":"field","field":"promo_instalment"}}]`.
  - **15**: fields `drawn_rate_percent` ("Negotiated drawn rate", percent, default 3.65, min 0) and `utilisation_fee_percent` ("Utilisation fee", percent, default 0.365, min 0). Set `from` = `{"source":"date_offset","from":{"source":"opened_on"},"days":{"source":"fixed","value":"1"}}` on three steps:
    - `neg-drawn`: rate `drawn_rate`, tiers `[{"from":"0","to":"100000000","rate":{"source":"percent","of":{"source":"field","field":"drawn_rate_percent"}}}]`;
    - `util-tbl`: add_rate `util_fee`, the same tier with `utilisation_fee_percent`;
    - `util-tx`: the seed's `add_scheduled_transaction` verbatim.
  - **19**: field `margin_rebate_percent` ("Margin rebate", percent, default 3.65, min 0). Steps from `opened_on`:
    - `vip-rebate-tbl`: add_rate `vip_rebate`, tier `{"from":"0","to":"10000000","rate":{percent of the field}}`;
    - `vip-rebate-tx`: the seed's change, with `amount_expression` `"-(max(0, account.margin_loan) * accountRate.vip_rebate.get_rate(value_date, account.margin_loan) / 365)"`.

    If the baseline then differs, use the fallback in spec D3: the field defaults to `-3.65`, is labelled "Margin rebate (negative rate)" with no `min`, and the seed's expression stays verbatim. Report which variant was used.
  - **20**: field `bonus_rate_percent` ("Negotiated bonus rate", percent, default 3.65, min 0). Steps `bonus-tbl` (add_rate `sweep_bonus`, tier 0–100000000) and `bonus-accr` (the seed's change verbatim), both from `opened_on`.

  Then remove the matching setup actions from each seed's `actions`, which leaves exactly the servicing lists in Step 1. For 07 that also removes the seed's `solve`. Update the descriptions per spec D7, removing every "seeded account … / newly opened account …" caveat. For example, #8: "… The balloon is an opening field (150,000 in the catalog example), fixed as the final instalment on the adjusted maturity date." Keep the 2-space JSON formatting, and touch nothing outside `opening`, `account_type.description` and seed `actions`.
- [ ] **Step 4: Run the catalog tests and the full suite, and confirm they pass:** `cargo test -j 4 -- --test-threads 4`. If #7 differs because the solve starts 2026-02-15 rather than 2026-02-17, report it before changing anything else.
- [ ] **Step 5: Check the TS side.** Run `bun test` and `bunx tsc --noEmit`. Some TS tests import the fixture JSON (`grep -rln "presentation.json\|seed.json" src e2e`).
- [ ] **Step 6: Commit** with "Open catalog products with their defining setup".

---

### Task 4: Studio steps editor for fixed instalments and override steps

**Files:**
- Modify: `src/components/studio/steps-editor.tsx`, which currently has 54 lines.
- Create: `src/components/studio/override-step-editor.tsx`, which holds the change editor so that `steps-editor.tsx` stays small.
- Modify: `src/components/studio/source-picker.tsx`, if needed, so that a `want="decimal"` picker can offer integer fields for counts. Add `want="integer"`, offering `field` (integer fields) and `fixed`.
- Read: `src/components/studio/recipe-editor.tsx`, which passes `document` to `StepsEditor`. Find how the configuration draft (rates, schedules, transaction types, rules) reaches the presentation editor (`grep -n "configuration" src/components/studio/presentation-editor.tsx src/components/studio/account-type-revision.tsx`). Pass a `names` prop `{ rates: string[]; schedules: string[]; transactionTypes: string[]; rules: { kind: 'Schedule'|'ScheduledTransaction'|'Trigger'|'Rate'; name: string }[] }` down to `StepsEditor`. If the configuration isn't available there, derive the names from the descriptor the editor already has, and fall back to free text inputs.
- Test: the e2e in Task 5 covers the UI. Unit-test any pure helper you add, for example `src/lib/override-template.test.ts` for building default changes and swapping a tier rate between a literal and a source.

**Interfaces:**
- Consumes: the `Step` TS type from Task 2, and `setSteps` in `src/lib/presentation-edit.ts`.

Requirements, all with accessible labels following the existing pattern (`aria-label={`… for step ${n}`}`):
- [ ] **Step 1: Write a failing Bun test for the pure helpers.**
  - `defaultChange(type, names)` returns a valid change for each supported type, for example `rate` → `{type:'rate', name: names.rates[0] ?? '', tiers:[{from:'0', to:'100000000', rate:'0'}]}`.
  - `tierRateSource(tier)` returns the source or a fixed source made from the literal.

  Run `bun test src/lib/override-template.test.ts`, which should fail. Then implement in `src/lib/override-template.ts` and see it pass.
- [ ] **Step 2: Solve step "Fixed instalments".** List the existing entries. Each row has:
  - a select "Fixed instalment position {j} for step {n}" (First/Last);
  - a count `SourcePicker` (`want="integer"`, `allowUnset`, label "Count for fixed instalment {j} of step {n}"), where unset removes `count`;
  - an amount `SourcePicker` (decimal, label "Amount for fixed instalment {j} of step {n}");
  - a Remove button.

  An "Add fixed instalment" button appends `{at:'last', amount:{source:'fixed', value:'0'}}`. Add `DiagnosticText` at `…/fixed/{j}`, `…/fixed/{j}/count` and `…/fixed/{j}/amount`.
- [ ] **Step 3: The override step kind.** Add the option "Add account override" to the kind select, and an "Add override step" button that creates `{kind:'override', id:'override-'+(n), from:{source:'opened_on'}, change: defaultChange('rate', names)}`. Its fields:
  - an "Id for step {n}" text input;
  - a From `SourcePicker` (date);
  - an "Ends before" `SourcePicker` (date, allowUnset; unset removes `to`);
  - the change editor in `override-step-editor.tsx`.

  The change editor has a type select: Replace rate table (`rate`), Add rate table (`add_rate`), Add scheduled posting (`add_scheduled_transaction`), Suppress rule (`suppress`), Replace amount formula (`replace_amount`) and Add trigger (`add_trigger`). Per type:
  - **rate**: a rate-table select, and a tier table of From and To text inputs with a rate `SourcePicker` (decimal); add and remove tier.
  - **add_rate**: a name input, plus the tier table.
  - **add_scheduled_transaction**: name; a schedule select from `names.schedules`; timing (StartOfDay/EndOfDay); a transaction type select; an amount formula text input.
  - **suppress**: a rule select from `names.rules`, which sets `kind` and `name`.
  - **replace_amount**: a rule select (not Schedule), and an amount formula.
  - **add_trigger**: name, trigger, generated (transaction type select) and amount formula.

  For `add_schedule`, or `add_scheduled_transaction` with `new_schedule`, show `<p className="hint">This override adds a schedule; edit it in the JSON tab.</p>` and keep the value unchanged. Add `DiagnosticText` at `…/id`, `…/from`, `…/to`, `…/change` and `…/change/tiers/{t}/rate`.
- [ ] **Step 4: Run `bunx tsc --noEmit` and `bun test`.** Then build and preview: `bun run build:engine` (cargo `-j 4` is not settable there, so set `CARGO_BUILD_JOBS=4`), then `bun run dev`. Open the balloon mortgage type in the Studio, and check the fixed row renders and that editing it updates the JSON tab.
- [ ] **Step 5: Commit** with "Edit fixed instalments and override steps in the recipe editor".

---

### Task 5: End-to-end tests

**Files:**
- Create: `e2e/catalog-opening.spec.ts`. Copy the setup patterns from `e2e/catalog.spec.ts` and `e2e/fixtures.ts`: how a test opens an account through the opening form, fills dates (use `fill` after focusing, never per-key typing), and reads the schedule and positions.
- Modify: `e2e/presentation-editor.spec.ts`, or `e2e/studio.spec.ts`, whichever holds the steps-editor tests.

- [ ] **Step 1: Balloon test.** Open a new Balloon mortgage: loan 500000, opening date 2025-01-31, maturity 2030-06-30, everything else default, calendars default. Assert the schedule's first instalment shows 6,944.66 on 2025-02-28, and the last shows 150,000 on 2030-06-28, marked fixed. Use whatever the schedule view shows for `fixed`; look at how `e2e/presentation.spec.ts` checks fixed instalments.
- [ ] **Step 2: Revolving credit facility test.** Open a new facility: opening date 2027-01-01, limit 1000000, draw 400000, and leave the negotiated-rate fields at their defaults. Run "Run day ends" to 2027-03-01 and assert billed interest is 2,500.00, with billed commitment 672.00.
- [ ] **Step 3: Studio test.** In the Studio, on a draft of the balloon type:
  - change the fixed instalment's position to First;
  - add an override step of type Suppress rule;
  - check that the JSON tab reflects both;
  - make the override id empty and check that the diagnostic shows at the step.

  Use the existing draft and revision helpers in that spec file.
- [ ] **Step 4: Run Chromium only:** `bunx playwright test --project=chromium e2e/catalog-opening.spec.ts e2e/presentation-editor.spec.ts`, and then the whole Chromium suite. Check how CI starts the app in `.github/workflows/pages.yml` and `playwright.config.ts`; the wasm engine must be built first (`bun run build:engine`).
- [ ] **Step 5: Commit** with "Open the balloon mortgage and credit facility through the UI in e2e".
