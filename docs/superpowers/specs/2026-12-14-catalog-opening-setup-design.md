# Catalog opening setup — design

Date: 2026-12-14. Status: approved under the standing design approval; decisions recorded here.

## Goal

When you open an account of a catalog product from the app, it gets the product-defining setup that today only the seeded demo account has. Given the catalog's example inputs, the new account produces the catalog's figures, the same ones the seed tests pin.

This supersedes D5 of `2026-12-14-catalog-and-polish-design.md`, which accepted that "opening a product through the UI may give a simpler account than its seed".

## Survey: seed actions against opening recipes

Each seed opens through the type's recipe (`Service::seed` → `candidate(Form)`) and then runs its own `actions`. Every seed action across the 20 products (17 catalog bundles plus tiered savings, mortgage, calendar mortgage and credit card) falls into one of two classes:

- **Setup**: what makes the account the product, such as fixed instalments or negotiated rates. It belongs in the recipe.
- **Servicing**: lifecycle events of the worked example, such as posts, day ends, forecasts, rollovers, holidays, waivers and resets. These stay seed actions, because a new account goes through them only when its user does.

| # | Product | Seed-only actions | Class | Decision |
|---|---|---|---|---|
| 1 | Everyday checking | rent schedule and capped standing order (from 15 Jan); February fee waiver; advance | servicing | Keep. The catalog spec lists them as override showcases (a customer instruction, a one-off waiver). They can be added in Terms. |
| 2 | Tiered savings | advance | servicing | — |
| 3 | Certificate of deposit | advance, early withdrawal, maturity rollover | servicing | — |
| 4 | Goal saver | one-month 3.65% base-rate override, advance | servicing | Keep. The product's description and catalog row name only the base rate, the bonus and the loyalty boost, which the recipe already covers. The January rate is a one-off promotion granted to the demo account. |
| 5 | Mortgage / calendar mortgage | none | — | — |
| 6 | Tracker mortgage | margin reset in 2028, forecast | servicing | Keep. The reset is the showcase of a dated property change; the opening margin is already a field. |
| 7 | Interest-only mortgage | `suppress` of `redemption` during the IO phase; solve from the amortisation start; forecast | **setup** (suppress) | Recipe gets an override step. Its solve step already starts after the IO phase. |
| 8 | Balloon mortgage | solve with the 150,000 balloon fixed on the adjusted maturity; forecast | **setup** | Fixed last instalment from a field. |
| 9 | Personal loan | two-month payment holiday | servicing | Keep (the description says so). |
| 10 | Equipment lease | solve with the 15,000 residual fixed on the adjusted maturity | **setup** | Fixed last instalment from a field. |
| 11 | Deferred-interest financing | solve with the first six instalments fixed at 200, `adjust_final: false` | **setup** | Fixed first N instalments from fields. |
| 12 | Student loan | grace extension and re-solve | servicing | — |
| 13 | Overdraft | limit raise, withdrawal, advances | servicing | — |
| 14 | Credit card (and twin) | posts, advances | servicing | — |
| 15 | Revolving credit facility | negotiated drawn rate (`rate` on `drawn_rate`), utilisation fee table (`add_rate`) and its daily accrual (`add_scheduled_transaction`), all from the day after opening | **setup** | Three override steps, rates from fields. |
| 16–18 | Factoring, escrow, bond | posts, advances, rollover | servicing | — |
| 19 | Brokerage margin | VIP rebate table and its daily accrual | **setup** | Two override steps, rate from a field. |
| 20 | Treasury sweep | sweep bonus table and its daily accrual | **setup** | Two override steps, rate from a field. |

## Decisions

### D1. A `solve` step can fix instalments by position

The recipe is expanded before the account exists, so it cannot know the business-day-adjusted instalment dates that `solve`'s dated `fixed` map needs. The seeds use exactly the adjusted dates (2030-06-28 for a 2030-06-30 maturity). So the recipe refers to instalments by **position**.

```json
{ "kind": "solve", "from": {"source": "opened_on"}, "adjust_final": true,
  "fixed": [ { "at": "last", "amount": {"source": "field", "field": "balloon"} } ] }
{ "kind": "solve", "from": {"source": "opened_on"}, "adjust_final": false,
  "fixed": [ { "at": "first", "count": {"source": "field", "field": "promo_instalments"},
               "amount": {"source": "field", "field": "promo_instalment"} } ] }
```

- `at` is `first` or `last`. `count` is an optional source of a whole number, 1 by default. `amount` is a decimal source. Positions count among the instalments on or after the step's `from`.
- `fixed` may be omitted; an empty list is not serialised, so existing documents round-trip unchanged.
- An entry whose amount or count source rests on an empty field is skipped, like a step whose date is empty. A count of 0 fixes nothing.
- The expansion emits the engine action `solve` with a new optional `fixed_instalments: [{at, count, amount}]` beside the dated `fixed: {}`. The adapter (`accounts.rs`, `AccountAction::Solve`) resolves positions against `runtime.instalments(&account)` and then takes the existing path, so `fixed_dates`, the `fixed` flags, unfixing and `adjusted_on` behave as they do for dated fixes.
- Adapter errors are plain sentences: a count larger than the instalments after `from` ("There are only N instalments on or after D."); one instalment fixed twice by two entries, or by an entry and a dated fix ("The instalment on D is fixed twice."); a negative amount or fractional cents (the existing message).
- `fixed_instalments` is also accepted by the public account action endpoint, which shares the deserializer. `AccountAction` in `api/openapi.yaml` documents it as optional.
- *Rejected: resolving positions in the service from the candidate view.* That would spread one concept across two layers, and the action could no longer be replayed alone.
- *Rejected: fixing by date with a "nearest slot" rule.* It is ambiguous for adjusted dates that cross a month boundary.

### D2. A new step kind `override` adds an account override at opening

```json
{ "kind": "override", "id": "neg-drawn",
  "from": {"source": "date_offset", "from": {"source": "opened_on"}, "days": {"source": "fixed", "value": "1"}},
  "change": { "type": "rate", "name": "drawn_rate",
              "tiers": [ { "from": "0", "to": "100000000",
                           "rate": {"source": "percent", "of": {"source": "field", "field": "drawn_rate_percent"}} } ] } }
```

- `id` (required, non-empty, no colon, unique among the recipe's override steps), `from` (date source), `to` (optional date source, exclusive end, as in Terms) and `change`.
- `change` has the same shape as an account override's `change` (`AccountOverride` in the API). The one difference: in `rate` and `add_rate`, each tier's `rate` may be a decimal **source** instead of a literal. Other values are literal, which keeps the template typed and avoids a general templating language.
- The step runs in every mode. It expands to the engine action `{"kind":"override","id","from","to","change"}`, with tier sources evaluated to their decimal text. A step whose `from` rests on an empty field does not run; a `to` that rests on an empty field is open-ended.
- Fields used by an override step are active in every offered mode (`set_field_modes`), and fields used by a solve step's `fixed` are active in forecast.
- Validation (`validate.rs`) checks the id rules, `from` and `to` as date sources, each tier source as a decimal source, and the shape of `change`. For the shape check, a copy of the change has every source replaced by `"0"` and is deserialised into the adapter's `overrides::Override`. A failure is reported at `/opening/steps/{i}/change`. Whether the named rate table, rule or transaction type exists, and whether an expression compiles, is left to the engine when the account opens, which is how Terms overrides are checked today. An invalid one is refused with the engine's sentence (422).
- *Rejected: moving negotiated rates into the configuration as properties.* That changes the configurations and the catalog fixtures that PRODUCTS.md pins, and it drops the override showcase.
- *Rejected: JSON-pointer bindings into a literal change.* It is untyped and hard to edit structurally.

### D3. Catalog recipes

All new fields default to the catalog's example values, so opening with the catalog's inputs and leaving the new fields as they are gives the catalog account.

- **#7 Interest-only mortgage**: an override step `io-phase` that suppresses the `Schedule` `redemption` from `opened_on` to `opened_on + io_years + 1 day`, before the existing solve step. The seed's own `solve` from 2026-02-17 is removed: the recipe's solve from `opened_on + io_years + 1 month` (2026-02-15) must give the same instalments, and the pinned tests check this.
- **#8 Balloon mortgage**: field `balloon` ("Balloon payment", currency, default 150000, min 0), and `fixed: [{at: last, amount: balloon}]` on the solve step.
- **#10 Equipment lease**: field `residual` ("Guaranteed residual", currency, default 15000, min 0), with `fixed` last.
- **#11 Deferred-interest financing**: fields `promo_instalments` ("Promotional instalments", integer, default 6, min 0) and `promo_instalment` ("Promotional instalment", currency, default 200, min 0), with `fixed: [{at: first, count, amount}]`. `adjust_final` stays false.
- **#15 Revolving credit facility**: fields `drawn_rate_percent` ("Negotiated drawn rate", percent, default 3.65) and `utilisation_fee_percent` ("Utilisation fee", percent, default 0.365). Three override steps from `opened_on + 1 day`, as in the catalog scenario: `neg-drawn` (`rate` `drawn_rate`), `util-tbl` (`add_rate` `util_fee`) and `util-tx` (`add_scheduled_transaction` `util_surcharge`, with the seed's expression). Tier bounds are as in the seed.
- **#19 Brokerage margin**: field `margin_rebate_percent` ("Margin rebate", percent, default 3.65). Override steps `vip-rebate-tbl` (`add_rate` `vip_rebate`, rate = the percent) and `vip-rebate-tx`, from `opened_on`. The rebate is entered as a positive percent. The table therefore stores +0.0365, and the accrual's expression negates it: `-(max(0, account.margin_loan) * accountRate.vip_rebate.get_rate(value_date, account.margin_loan) / 365)`. **Fallback**, if the figures differ by even a rounding unit: keep the seed's literal negative rate and label the field "Margin rebate (negative rate)" with default -3.65. Matching the catalog figures comes first.
- **#20 Treasury sweep**: field `bonus_rate_percent` ("Negotiated bonus rate", percent, default 3.65). Override steps `bonus-tbl` and `bonus-accr` from `opened_on`.
- Help text on each new field says what the catalog uses and what 0 means.
- Layout: the new fields join the type's existing layout group, or the untitled group when the type has none.

### D4. Seeds open through the recipe

The setup actions listed in the survey are removed from the seven seed files. The seeds then exercise the recipe path, and the existing pinned seed tests (`SEEDED`, `SEEDED_INSTALMENTS`) become regression tests for it. The servicing actions stay.

Returning browsers: `refresh_presentations` rewrites a bundled revision's stored presentation when its configuration matches the bundle. The configurations do not change, so returning browsers get the new recipes. Their already-seeded accounts are not touched.

### D5. Studio editing without JSON

In `src/components/studio/steps-editor.tsx`:

- **Solve step**: a "Fixed instalments" list. Each row has `at` (First/Last select), a count (`SourcePicker`, which accepts integer fields; Not set means 1) and an amount (`SourcePicker` decimal), plus Remove and an "Add fixed instalment" button.
- **New kind "Add account override"**: an Id input, From (date `SourcePicker`), Ends before (optional date `SourcePicker`) and a change editor. The change type select offers Replace rate table, Add rate table, Add scheduled posting (to an existing schedule), Suppress rule, Replace amount formula and Add trigger.
  - Rate-table, rule, schedule and transaction-type pickers list names from the configuration draft the editor already has.
  - Tier rates use a decimal `SourcePicker`.
  - Amount formulas use the existing expression editor where one is in scope, or a text input otherwise.
  - `add_schedule`, and `add_scheduled_transaction` with a `new_schedule`, are kept as authored and shown as a read-only summary that says to use the JSON tab. The catalog uses neither, and that keeps the scope down.
- Diagnostics show at the step, change, tier and fixed-entry pointers through `DiagnosticText`.
- `presentation-edit.ts`, `recipe-summary.ts` and any normalisation that maps steps keep the new keys. A recipe summary describes the new steps in words, for example "Fix the last instalment to Balloon payment" and "Add override neg-drawn from the day after opening".

### D6. API and types

`api/openapi.yaml`:

- `OpeningStep` gains the `fixed` list on `solve` and a third variant, `override`.
- A `RecipeOverrideChange` schema is added: `AccountOverride`, with tier `rate` as `string | PresentationSource`.
- `AccountAction` `solve` gains the optional `fixed_instalments`.

`bun run generate:api` regenerates `src/api/schema.d.ts`. The conformance tests are updated with these changes.

### D7. Descriptions

The "a newly opened account …" caveats are removed from #7, #8, #10, #11, #15, #19 and #20, and the descriptions say instead which setup is an opening field. #9's sentence about adding the holiday in Terms stays, because it is true.

## Tests

- **Rust unit (`presentation/tests.rs`)**:
  - Expansion of positional fixes, including skipping on empty fields.
  - Expansion of override steps, with a tier source, an empty `from` and an open-ended `to`.
  - Validation diagnostics for a bad id, a duplicate id, a non-date `from`, a bad change shape and a non-decimal tier source.
  - Field modes.
  - Round-trip of documents without the new keys.
- **Rust adapter (`accounts.rs` tests)**: a positional `first`/`last` resolution, too many instalments, a double fix, and the flags in the view.
- **Rust catalog (`engine/src/tests/catalog/opening.rs`)**: for each of #7, #8, #10, #11, #15, #19 and #20, open through `Service::open_account` with the seed's form, so the new fields take their defaults. Then run the seed's remaining servicing actions through the account action path, and assert every position and every instalment (date, amount, `fixed`) equals the baseline. The baseline was captured from the seeds before this change (2026-12-14), and the new seeds must match it too.
- **Existing**: `SEEDED`, `SEEDED_INSTALMENTS` and the PRODUCTS.md replays stay unchanged and must pass. `SEEDED_INSTALMENTS` gains the balloon's fixed 150000 on 2030-06-28.
- **Bun unit**: the presentation-edit and recipe-summary handling of the new step and keys.
- **Chromium e2e (`e2e/catalog-opening.spec.ts`)**: open a new balloon mortgage and a new revolving credit facility from the UI with the catalog inputs. Check the balloon's last instalment is 150,000 and fixed and its first is 6,944.66. For the facility, run day ends to 2027-03-01 and check billed interest of 2,500.00. Separately, `studio.spec.ts` or `presentation-editor.spec.ts` edits a fixed instalment and an override step without the JSON tab.

## Out of scope

- The servicing actions kept in seeds (table above).
- `add_schedule` editing in the recipe (read-only summary).
- Engine-side existence checks of override names at publish time.

## Coordination

A parallel session is extending calendars in the same fixture files. This work never edits `calendars` blocks. It rebases before every push and re-checks pinned figures after each rebase, and never force-pushes.
