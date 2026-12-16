# Seed rule coverage: implementation plan

> **Status: done (2026-12-15).** Tasks 1 to 9 shipped to main. The instalment part of the goal below is superseded: the nine (now ten) instalment seeds become live in Task 8 of [the live instalment plan](2026-12-15-live-instalment-accounts.md), on transaction-rules 0.4.0, which also keeps every rule covered. Do not re-run this plan.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every Account Type with a live recipe has a live seed account, and tiered savings also has a forecast one. The nine instalment types keep forecast seeds, because the engine refuses live instalments; the user paused live support for them on 2026-12-15. Every seeded demo account has a 2026-01-01 to 2026-12-31 history in which every rule of its Account Type fires. A Rust coverage test and a Chromium test prove it.

**Architecture:**
- **Coverage test.** A Rust test module (`engine/src/tests/coverage.rs`) reads `seed::BUNDLES` and fetches each seed account's 2026 ledger from `Service`. For a live account that is the stored postings; for a forecast account it is a forecast preview to 2026-12-31. It attributes each posting to a transaction type, scheduled transaction, trigger or instalment rule, and fails on any rule with no posting.
- **Seeds.** They are rewritten group by group so that each account opens in early 2026 and runs to year end. Pinned figures are re-pinned in the same commit, with reasons.
- **Chromium test.** One Chromium spec checks two ledgers in the UI.

**Tech stack:** Rust (the `transaction-rules` 0.3.1 engine, axum/SQLite service), JSON fixtures, Playwright and Bun.

Spec: `docs/superpowers/specs/2026-12-15-seed-rule-coverage-design.md`.

## Global constraints

- Cap cargo at `-j 4` and `--test-threads 4`. Run Rust tests with `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`.
- Do not edit any `calendars` block in `engine/fixtures/**`.
- Do not change `engine/src/tests/catalog/p*.rs`. If a replay figure changes, stop and report it: that is a bug.
- Money in the UI shows as `USD 1,000.00`, through `formatMoney` or `<Money>`.
- Coverage window: postings with `valueDate` from `2026-01-01` to `2026-12-31` inclusive and an amount other than zero.
- Live seed accounts end at business date `2026-12-31`, with a last action of `{"kind":"advance","to":"2026-12-31"}`.
- A forecast seed's last action is `{"kind":"forecast","to":"<maturity or 2026-12-31>"}`.
- Each re-pinned figure gets a one-line reason comment in code. The spec's "Re-pinned figures" section gets one line per seed account.
- Playwright: copy `playwright.config.ts` to an untracked `playwright.local.config.ts` with `const port = 4337;` and run `bunx playwright test -c playwright.local.config.ts --project chromium <spec>`. Never commit the copy. Ports 4317, 4327 and 4617 belong to other sessions.
- Work test-first: un-ignore an account's coverage test, see it fail, then change the seed.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

### Task 1: The coverage test

**Files:**
- Create: `engine/src/tests/coverage.rs`
- Modify: `engine/src/tests/mod.rs`, to add `mod coverage;`
- Modify: `engine/src/service.rs`, to add a `#[cfg(test)]` state accessor
- Modify: `engine/src/accounts.rs`, to add a `#[cfg(test)]` schedule helper
- Create: `docs/seed-coverage.md`, generated

**Interfaces:**
- Produces: `coverage::covered(id: &str)`, which panics and lists every unfired rule of the seed account `id`.
- Produces: one `#[test] fn <id_with_underscores>()` per seed account, each `#[ignore = "seed not yet extended to 2026"]`.
- Produces: `#[test] fn report_is_current()`, also ignored until Task 7.
- Produces: `Service::stored_state(&self, id: &str) -> ApiResult<String>` (test only).
- Produces: `accounts::schedule_due(configuration: &Value, state: &str, schedule: &str, date: Date) -> EngineResult<bool>` (test only).

- [ ] **Step 1: Add the test-only accessors**

In `engine/src/service.rs`, inside `impl Service`, next to `async fn account`:

```rust
    /// The stored engine state of an account, for tests that inspect its schedules.
    #[cfg(test)]
    pub(crate) async fn stored_state(&self, id: &str) -> ApiResult<String> {
        Ok(self.account(id).await?.state)
    }
```

In `engine/src/accounts.rs`, after `view`:

```rust
/// Whether the schedule `name` is due on `date` for the stored account `state`.
#[cfg(test)]
pub(crate) fn schedule_due(
    configuration: &Value,
    state: &str,
    name: &str,
    date: Date,
) -> EngineResult<bool> {
    let (product, calendars) = configuration_parts(configuration)?;
    let runtime = build_runtime(product, &calendars)?;
    let stored: StoredAccount = serde_json::from_str(state)?;
    Ok(match stored.account {
        StoredMode::Live { snapshot, .. } => {
            let account = runtime.load_state(*snapshot)?;
            runtime.is_schedule_due(&account, name, date)?
        }
        StoredMode::Forecast { snapshot, .. } => {
            let account = runtime.reopen(*snapshot)?;
            runtime.is_schedule_due(&account, name, date)?
        }
    })
}
```

If the `?` conversions do not compile, map the errors the way `view` does. Check that `Date` is imported in `accounts.rs`.

- [ ] **Step 2: Write `engine/src/tests/coverage.rs`**

```rust
//! Every seeded demo account fires every rule of its Account Type between 2026-01-01
//! and 2026-12-31. A posting names only its transaction type, so rules are attributed:
//! - a trigger: a system posting of the trigger's generated type whose parent has the
//!   trigger type. Forecast postings carry no parent, so there the type alone decides.
//! - a scheduled transaction: a system posting of its type with no parent. When several
//!   rules share the type, the posting's date must be due on the rule's schedule.
//! - the instalment: a system posting of its type that no scheduled rule claims.
//! `UPDATE_COVERAGE=1` rewrites `docs/seed-coverage.md` from the result.

use crate::accounts::schedule_due;
use crate::repo::sqlite::SqliteStore;
use crate::seed::BUNDLES;
use crate::service::Service;
use futures::executor::block_on;
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Arc, OnceLock};
use transaction_rules::Date;

const FROM: &str = "2026-01-01";
const TO: &str = "2026-12-31";

struct Rule {
    kind: &'static str, // "transaction type" | "scheduled" | "trigger" | "instalment"
    name: String,
    generated: String,
    count: usize,
    /// A customer-only type on a forecast account: a forecast cannot post it.
    exempt: bool,
}

struct Coverage {
    id: String,
    label: String,
    mode: String,
    rules: Vec<Rule>,
}

fn service() -> &'static Service {
    static SERVICE: OnceLock<Service> = OnceLock::new();
    SERVICE.get_or_init(|| {
        let service = Service::new(Arc::new(SqliteStore::in_memory().unwrap()));
        block_on(service.ensure_seeded()).unwrap();
        service
    })
}

fn text(value: &Value) -> String {
    value.as_str().unwrap_or_default().to_owned()
}

/// The 2026 postings of a seed account: stored ones for live, a forecast preview otherwise.
fn ledger(id: &str, mode: &str) -> Vec<Value> {
    let service = service();
    let rows = if mode == "live" {
        let page = block_on(service.postings(id, 0, u64::MAX)).unwrap();
        page["items"].as_array().unwrap().clone()
    } else {
        let account = block_on(service.get_account(id)).unwrap();
        let revision = account["record"]["revision"].as_i64().unwrap();
        let preview = block_on(service.preview_action(
            id,
            revision,
            json!({ "kind": "forecast", "to": TO }),
        ))
        .unwrap();
        preview["snapshot"]["projection"]["postings"]
            .as_array()
            .unwrap()
            .clone()
    };
    rows.into_iter()
        .filter(|row| {
            let date = text(&row["valueDate"]);
            date.as_str() >= FROM && date.as_str() <= TO && text(&row["amount"]) != "0"
        })
        .collect()
}

fn measure(configuration: &Value, id: &str, label: &str) -> Coverage {
    let service = service();
    let account = block_on(service.get_account(id)).unwrap();
    let mode = text(&account["record"]["snapshot"]["mode"]);
    let state = block_on(service.stored_state(id)).unwrap();
    let rows = ledger(id, &mode);
    let by_sequence: BTreeMap<String, &Value> = rows
        .iter()
        .map(|row| (text(&row["sequence"]), row))
        .collect();
    let system = |row: &&Value| {
        row["systemGenerated"] == true && row["adjustment"] != true
    };

    // Types some rule posts. Any other type only a customer posts, which a forecast cannot do.
    let mut generated_types: Vec<String> = Vec::new();
    for rule in configuration["scheduled_transactions"].as_array().into_iter().flatten() {
        generated_types.push(text(&rule["transaction_type"]));
    }
    for rule in configuration["triggered_transactions"].as_array().into_iter().flatten() {
        generated_types.push(text(&rule["generated"]));
    }
    if let Some(instalment) = configuration["instalment"].as_object() {
        generated_types.push(text(&instalment["transaction_type"]));
    }
    let mut rules = Vec::new();
    for kind in configuration["transaction_types"].as_array().unwrap() {
        let name = text(&kind["name"]);
        let count = rows.iter().filter(|row| text(&row["type"]) == name).count();
        let exempt = mode != "live" && count == 0 && !generated_types.contains(&name);
        rules.push(Rule { kind: "transaction type", name: name.clone(), generated: name, count, exempt });
    }

    let scheduled = configuration["scheduled_transactions"].as_array().cloned().unwrap_or_default();
    for rule in &scheduled {
        let generated = text(&rule["transaction_type"]);
        let schedule = text(&rule["schedule"]);
        let shared = scheduled
            .iter()
            .filter(|other| text(&other["transaction_type"]) == generated)
            .count()
            > 1;
        let count = rows
            .iter()
            .filter(system)
            .filter(|row| text(&row["type"]) == generated && row["parent"].is_null())
            .filter(|row| {
                !shared || {
                    let date: Date = text(&row["valueDate"]).parse().unwrap();
                    schedule_due(configuration, &state, &schedule, date).unwrap()
                }
            })
            .count();
        rules.push(Rule { kind: "scheduled", name: text(&rule["name"]), generated, count, exempt: false });
    }

    for rule in configuration["triggered_transactions"].as_array().cloned().unwrap_or_default() {
        let generated = text(&rule["generated"]);
        let trigger = text(&rule["trigger"]);
        let count = rows
            .iter()
            .filter(system)
            .filter(|row| text(&row["type"]) == generated)
            .filter(|row| match row["parent"].as_str() {
                Some(parent) => by_sequence
                    .get(parent)
                    .is_some_and(|parent| text(&parent["type"]) == trigger),
                None => mode != "live",
            })
            .count();
        rules.push(Rule { kind: "trigger", name: text(&rule["name"]), generated, count, exempt: false });
    }

    if let Some(instalment) = configuration["instalment"].as_object() {
        let generated = text(&instalment["transaction_type"]);
        let claimed = scheduled.iter().any(|rule| text(&rule["transaction_type"]) == generated);
        let count = if claimed {
            0
        } else {
            rows.iter()
                .filter(system)
                .filter(|row| text(&row["type"]) == generated && row["parent"].is_null())
                .count()
        };
        rules.push(Rule { kind: "instalment", name: text(&instalment["schedule"]), generated, count, exempt: false });
    }

    Coverage { id: id.to_owned(), label: label.to_owned(), mode, rules }
}

fn all() -> Vec<Coverage> {
    let mut out = Vec::new();
    for bundle in BUNDLES {
        let configuration: Value = serde_json::from_str(bundle.configuration).unwrap();
        for seed in bundle.seeds().unwrap() {
            out.push(measure(&configuration, &seed.id, &seed.label));
        }
    }
    out
}

/// Panics, naming every rule of `id` that fires no posting in 2026.
pub(super) fn covered(id: &str) {
    for bundle in BUNDLES {
        let configuration: Value = serde_json::from_str(bundle.configuration).unwrap();
        for seed in bundle.seeds().unwrap() {
            if seed.id == id {
                let coverage = measure(&configuration, id, &seed.label);
                let missing: Vec<String> = coverage
                    .rules
                    .iter()
                    .filter(|rule| rule.count == 0 && !rule.exempt)
                    .map(|rule| format!("{} {} ({})", rule.kind, rule.name, rule.generated))
                    .collect();
                assert!(missing.is_empty(), "{id} fires no 2026 posting for: {}", missing.join(", "));
                return;
            }
        }
    }
    panic!("no seed account {id}");
}

fn report(coverages: &[Coverage]) -> String {
    let mut out = String::from(
        "# Seed rule coverage\n\nGenerated by `engine/src/tests/coverage.rs` \
         (`UPDATE_COVERAGE=1 cargo test coverage`). Postings dated 2026-01-01 to 2026-12-31 \
         per rule of each seeded account's Account Type. Forecast accounts are counted from a \
         forecast to 2026-12-31.\n",
    );
    for coverage in coverages {
        out += &format!("\n## {} (`{}`, {})\n\n| Rule | Name | Posts | 2026 postings |\n|---|---|---|---|\n", coverage.label, coverage.id, coverage.mode);
        for rule in &coverage.rules {
            let count = if rule.exempt { "n/a in a forecast".to_owned() } else { rule.count.to_string() };
            out += &format!("| {} | {} | {} | {} |\n", rule.kind, rule.name, rule.generated, count);
        }
    }
    out
}

#[test]
#[ignore = "seeds not yet extended to 2026"]
fn report_is_current() {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../docs/seed-coverage.md");
    let fresh = report(&all());
    if std::env::var_os("UPDATE_COVERAGE").is_some() {
        std::fs::write(&path, fresh).unwrap();
        return;
    }
    let stored = std::fs::read_to_string(&path).unwrap_or_default();
    assert_eq!(stored, fresh, "docs/seed-coverage.md is stale; rerun with UPDATE_COVERAGE=1");
}

macro_rules! seed_tests {
    ($($test:ident => $id:literal),+ $(,)?) => {
        $(
            #[test]
            #[ignore = "seed not yet extended to 2026"]
            fn $test() {
                covered($id);
            }
        )+
    };
}

seed_tests! {
    tiered_savings => "tiered-savings",
    tiered_savings_forecast => "tiered-savings-forecast",
    fixed_mortgage => "fixed-mortgage",
    calendar_mortgage => "calendar-mortgage",
    credit_card => "credit-card",
    credit_card_twin => "credit-card-twin",
    everyday_checking => "everyday-checking",
    certificate_of_deposit => "certificate-of-deposit",
    balloon_mortgage => "balloon-mortgage",
    goal_saver => "goal-saver",
    interest_only_mortgage => "interest-only-mortgage",
    tracker_mortgage => "tracker-mortgage",
    personal_loan => "personal-loan",
    equipment_lease => "equipment-lease",
    deferred_interest_financing => "deferred-interest-financing",
    deferred_interest_financing_carried => "deferred-interest-financing-carried",
    student_loan => "student-loan",
    overdraft => "overdraft",
    revolving_credit_facility => "revolving-credit-facility",
    invoice_factoring => "invoice-factoring",
    escrow => "escrow",
    treasury_bond => "treasury-bond",
    brokerage_margin => "brokerage-margin",
    treasury_sweep => "treasury-sweep",
}
```

Notes for the implementer:
- The tests for `tiered-savings-forecast` and `deferred-interest-financing-carried` panic with "no seed account" until Tasks 2 and 5 add those seeds. They are ignored until then.
- `Service` must be `Sync` for `OnceLock`. If it is not, drop the `OnceLock` and build a fresh service in `covered` and in `all()`.
- If `Date` does not implement `FromStr`, parse the date with `serde_json::from_value(row["valueDate"].clone())`.
- If the forecast preview's postings sit somewhere other than `snapshot.projection.postings`, print the preview once and fix the path.
- If the instalment key in a configuration is not `instalment` with `transaction_type` and `schedule`, read `engine/fixtures/mortgage.json` and adjust.

- [ ] **Step 3: Run the baseline report**

Run: `UPDATE_COVERAGE=1 cargo test -j 4 --manifest-path engine/Cargo.toml coverage::report_is_current -- --ignored --test-threads 4`

Expected: the run passes and writes `docs/seed-coverage.md`. Then run one seed test to see it fail:

Run: `cargo test -j 4 --manifest-path engine/Cargo.toml coverage::tiered_savings -- --ignored --test-threads 4`

Expected: FAIL with `tiered-savings fires no 2026 posting for: transaction type deposit (deposit), ...`, because the seed lives in 2027.

Sanity check: in the baseline report the fixed mortgage, which opens in 2025-01, shows `interestAccrued`, `interestCapitalized` and `redemption` postings in 2026, but no `advance`. If it does not, the attribution is wrong: fix it before you continue.

- [ ] **Step 4: Run the whole Rust suite** (`cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`). Expected: all pass, with the new tests ignored.

- [ ] **Step 5: Commit** the files with the message "Report which rules each seeded account fires in 2026".

---

### Tasks 2 to 6: the seed groups. The same procedure applies to each.

For each account in the group:

1. Remove the `#[ignore]` of its test in `coverage.rs`. Do this by moving its line into a second, un-ignored `seed_tests_live!` macro invocation: add a copy of the macro without the `#[ignore]` line, named `covered_tests!`. Run its test and see it fail.
2. Rewrite the seed JSON (`form.opened_on`, form values and `actions`) as the spec's scenario table describes. Read the Account Type's `*.json`: its schedule expressions, amount expressions, validations and constraints. Also read the opening recipe in `*.presentation.json`, so that every rule's condition is met at least once in 2026. Prefer a realistic story: monthly salary, a missed payment, and so on. Keep the actions servicing events only.
3. Run the account's coverage test until it passes. Then look at the regenerated report rows for the account (`UPDATE_COVERAGE=1 ... report_is_current -- --ignored`). Every count should be above 0, and the counts should be plausible.
4. Re-pin:
   - In `engine/src/tests/catalog/mod.rs`, update `SEEDED` and `SEEDED_INSTALMENTS`: new value, and the row's comment says why ("opened 2026-01-15, was 2025-01-15").
   - Update `opening_baseline.json`. Its keys are interest-only-mortgage, balloon-mortgage, equipment-lease, deferred-interest-financing, revolving-credit-facility, brokerage-margin and treasury-sweep. Write the new `figures()` output of the seeded account into the baseline. Also update the matching `opened_*` test in `opening.rs` so that its `fresh(...)` actions equal the seed's new actions.
   - Update `engine/src/tests/service.rs`, `regression.rs`, `router.rs`, `conformance.rs` and `credit_card.rs` wherever they assert on the seeded account. Find them with `grep -rn '"<id>"' engine/src/tests`.
5. Run the whole Rust suite.
6. Fix the e2e specs that act on the group's accounts (listed per task). Their actions must happen after 2026-12-31. Re-pin figures from what the app shows, and run each touched spec on Chromium with the local config.
7. Run `bun test src` and `bunx tsc --noEmit`.
8. Append one line per account to the spec's "Re-pinned figures" section. Commit with the message "Give <group> a 2026 history that fires every rule".

### Task 2: Deposit accounts (live), plus the tiered-savings forecast

Accounts: `tiered-savings`, the new `tiered-savings-forecast`, `everyday-checking`, `certificate-of-deposit`, `goal-saver` and `overdraft`.

The new `engine/fixtures/tiered-savings-forecast.seed.json` has id `tiered-savings-forecast`, label "Tiered savings · forecast", `product_revision` `tiered-savings-v2`, and form `{"mode":"forecast","opened_on":"2026-01-02",...}` with the same values as the live seed. Its last action is `{"kind":"forecast","to":"2026-12-31"}`. To add it:
- add it to the tiered-savings bundle's seed list in `engine/src/seed.rs`;
- in `src/demo-catalog.ts`, import it and add its id right after `savings.id`;
- bump the account counts in the Rust and e2e tests by 1: `grep -rn "accounts" e2e/smoke.spec.ts e2e/presentation.spec.ts engine/src/tests/service.rs`.

`withdrawal` shows "n/a in a forecast" in its report row. That is expected, and the user decided it on 2026-12-15.

Seed files:
- `engine/fixtures/tiered-savings.seed.json`
- `engine/fixtures/catalog/01-everyday-checking.seed.json`
- `engine/fixtures/catalog/03-certificate-of-deposit.seed.json`
- `engine/fixtures/catalog/04-goal-saver.seed.json`
- `engine/fixtures/catalog/13-overdraft.seed.json`

Rule notes:
- **Tiered savings:** post deposits and withdrawals in several months.
- **Everyday checking:**
  - Keep the standing-order overrides, re-dated into 2026, and the one-month fee waiver.
  - Post salary deposits and withdrawals.
  - `monthly_fee` must fire in the months that are not waived.
- **Certificate of deposit:**
  - Open on 2026-01-02 with maturity 2026-12-01.
  - Post an early withdrawal in spring, which fires `early_pen` and `penalty`.
  - Either drop the `date` action or extend maturity inside 2026; record which.
  - Both maturity payouts must post by 2026-12-31.
- **Goal saver:**
  - `promo-jan` override → re-date it to 2026-01.
  - Post monthly deposits and withdrawals in two or three months. Those fire `flag_wd` → `mark_withdrawal`; the other months pay `bonus_payout`.
  - `reset_flag` runs monthly.
- **Overdraft:** go overdrawn several times; deposits bring the balance back. `cap_od` runs monthly.

E2E specs that act on `tiered-savings`:
- `e2e/smoke.spec.ts`: business date 2027-01-04 → 2026-12-31; posts on 2027-01-02; "Run through" 2027-01-10.
- `e2e/workspace.spec.ts`
- `e2e/keyboard.spec.ts`
- `e2e/presentation.spec.ts`, lines 130 to 190: the value date and term rows.
- `e2e/terms.spec.ts`

Also `e2e/catalog.spec.ts` and `e2e/every-account-type.spec.ts`, if they assert seeded figures of these accounts.

Live posts must have a value date on or before the business date, or the app rejects them. Check how the app treats future value dates, and keep the e2e steps legal.

### Task 3: Credit card and twin (live)

Seed files:
- `engine/fixtures/credit-card.seed.json`
- `engine/fixtures/credit-card-twin.seed.json`

Read `engine/fixtures/credit-card.json`: the schedules `cycle_cut`, `due_date` and `daily`, and the conditions of `waive_purch` against `cap_purch`, of `late_fee`, and of the allocation order. Also read the design doc `docs/superpowers/specs/2026-12-14-revolving-credit-card-design.md`.

Both cards open on 2026-01-01, with credit limit 5000 and minimum-due floor 25. Over twelve cycles:
- purchases every month;
- at least one cash advance (`cash_fee` → `cash_adv_fee`) and one balance transfer;
- one cycle paid in full by its due date (`waive_purch`) and others part-paid (`cap_purch`, `cap_cash`, `cap_bt`);
- one missed due date (`late_fee`);
- payments large enough that `alloc_1_int` to `alloc_5_bt` each post at least once.

The twin follows the same spending but pays differently: a different missed month, and it never pays in full in one cycle while the card does. Both cards end at 2026-12-31.

E2E: `e2e/credit-card.spec.ts` (all dates 2027-02-xx and 2027-03-01, the figures USD 35.00 and USD 3.16, the waiver dates and the comparison rows). Move every step after 2026-12-31: run day ends into 2027-01/02, waive from the card's business date, and pay. Re-pin the figures from the app.

`engine/src/tests/credit_card.rs`: re-pin anything that reads the seeded cards.

### Task 4: Mortgages (forecast)

Accounts: `fixed-mortgage`, `calendar-mortgage`, `balloon-mortgage`, `interest-only-mortgage` and `tracker-mortgage`.

Seed files:
- `engine/fixtures/mortgage.seed.json`
- `engine/fixtures/calendar-mortgage.seed.json`
- `engine/fixtures/catalog/08-balloon-mortgage.seed.json`
- `engine/fixtures/catalog/07-interest-only-mortgage.seed.json`
- `engine/fixtures/catalog/06-tracker-mortgage.seed.json`

Changes:
- **Fixed and calendar mortgages:** open on 2026-01-15.
- **Balloon:** open on 2026-01-30 and keep maturity 2030-06-30.
- **Interest-only:** open on 2026-01-15. Add `{"kind":"date","name":"io_end","from":"2026-01-15","value":"2026-07-15"}`. The account then pays interest only for six months and amortises from 2026-08. Check that the date action re-solves the instalment (see `accounts.rs`, `AccountAction::Date`).
- **Tracker:** open on 2026-01-30 and move the margin change to 2026-07-31.

E2E:
- `e2e/smoke.spec.ts`, lines 85 to 110: the fixed mortgage's instalment 2025-02-15 becomes 2026-02-15.
- `e2e/presentation.spec.ts` line 213 (`2025-03-15`).
- Any `SEEDED_INSTALMENTS` row of these accounts.

### Task 5: Loans (forecast), including the new carried deferred-interest account

Accounts: `personal-loan`, `equipment-lease`, `deferred-interest-financing`, the new `deferred-interest-financing-carried`, and `student-loan`.

Seed files:
- `engine/fixtures/catalog/09-personal-loan.seed.json`
- `engine/fixtures/catalog/10-equipment-lease.seed.json`
- `engine/fixtures/catalog/11-deferred-interest-financing.seed.json`
- New: `engine/fixtures/catalog/11-deferred-interest-financing-carried.seed.json`
- `engine/fixtures/catalog/12-student-loan.seed.json`

Also:
- `engine/src/seed.rs`: add the new seed to bundle 11's list.
- `src/demo-catalog.ts`: import the new seed and add its id right after `deferredInterestFinancing.id`.
- Count assertions in Rust and e2e: there is one more account (Task 2 already added one). `grep -rn "of 22\|22 accounts\|accounts.len()" engine/src/tests e2e src`.

Scenarios:
- **Personal loan:** open on 2026-01-15 with maturity 2027-01-15. The payment holiday override runs 2026-04-15 to 2026-06-15. The first solve is from 2026-01-15.
- **Equipment lease:** open on 2026-01-02 with maturity 2029-01-02.
- **Deferred interest, paid:** open on 2026-01-02, promotion end 2026-07-06, maturity 2027-01-04. Six promotional instalments of 200 pay off 1200, so `waive_def` fires.
- **Deferred interest, carried:** the same opening, but `promo_instalments` (or its amount) leaves principal above 0 on promotion end. Then `cap_def` fires, and `post_promo_cap` fires monthly after it. The label is "Deferred-interest financing · carried". The shared-type attribution in the coverage test is what proves `cap_def` against `post_promo_cap`.
- **Student loan:** open on 2026-01-02 with repayment start 2026-04-01. The `date` action moves repayment start to 2026-07-01 from 2026-03-01, then re-solves. Maturity is 2029-09-04 or later. `grace_cap` fires before repayment and `repay_cap` after.

### Task 6: Commercial accounts (live)

Accounts: `revolving-credit-facility`, `invoice-factoring`, `escrow`, `treasury-bond`, `brokerage-margin` and `treasury-sweep`.

Seed files: `engine/fixtures/catalog/15-…`, `16-…`, `17-…`, `18-…`, `19-…` and `20-….seed.json`.

Scenarios:
- **Revolving credit facility:** draws and repayments; four quarterly bills by year end.
- **Invoice factoring:** open on 2026-02-02 with settlement in mid-February 2026, then advance to 2026-12-31.
- **Escrow:** open on 2026-05-01 with release 2026-05-29, then advance to year end.
- **Treasury bond:**
  - Open on 2026-01-15 with maturity 2026-07-15.
  - A `date` action extends maturity to 2026-12-15.
  - The coupon falls on 2026-07-15 and `reset_coupon` on the same date.
  - It redeems on 2026-12-15.
  - Check how `coupon_dates` (start + 6 months, every 6, ending at maturity) lands.
- **Brokerage:** `deposit_cash`, `margin_borrow`, `margin_repay` and the custody-units change; monthly settlements.
- **Treasury sweep:** cash in and cash out around the target, so that both `sweep_excess` and `pull_shortfall` fire.

E2E: these accounts are read only by `e2e/catalog.spec.ts` and `e2e/every-account-type.spec.ts`. Check them.

### Task 7: Turn the report and all tests on, and measure seeding

- [ ] Remove the remaining `#[ignore]` lines: every seed test and `report_is_current`. Delete the ignored macro if it is now unused.
- [ ] Run `UPDATE_COVERAGE=1 cargo test -j 4 --manifest-path engine/Cargo.toml coverage -- --test-threads 4`, then again without the variable. Expected: PASS.
- [ ] Measure native seeding with `cargo test --release -j 4 --manifest-path engine/Cargo.toml coverage::report_is_current -- --nocapture`. Add a temporary `Instant` around `ensure_seeded` and print the elapsed time. Record it in the spec's Startup cost section, then remove the print.
- [ ] Commit with the message "Require every seeded account to fire every rule in 2026".

### Task 8: The Chromium ledger test

**Files:**
- Create: `e2e/seed-coverage.spec.ts`

Read `e2e/credit-card.spec.ts` (its `ledgerRow` helper and how it opens a card) and `src/components/configured-accounts.tsx` (`PostingTable`, the "Triggered postings" disclosure and filtering). Labels come from the presentation JSON: check where the ledger takes a type's label, which may be `transaction_types[name].label` in `*.presentation.json`.

```ts
import { expect, test } from '@playwright/test';
import card from '../engine/fixtures/credit-card.presentation.json';
import checking from '../engine/fixtures/catalog/01-everyday-checking.presentation.json';

// Every transaction type of these two sample accounts has a posting in their 2026
// history (engine/src/tests/coverage.rs proves it for all accounts). Here the ledger
// the user sees shows a row for each type, by its presentation label.
const cases = [
  { id: 'credit-card', presentation: card },
  { id: 'everyday-checking', presentation: checking },
];

for (const { id, presentation } of cases) {
  test(`${id} shows a posting of every transaction type`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'one engine is enough for a seed check');
    await page.goto(`#/accounts/${id}`);
    const labels = labelsOf(presentation);
    for (const label of labels) {
      await expect(ledgerRows(page, label).first(), label).toBeAttached();
    }
  });
}
```

Fill in `labelsOf` (from the presentation's per-type labels) and `ledgerRows`, reusing the pattern of `e2e/credit-card.spec.ts`. Open the "Triggered postings" disclosures, or page through the ledger, as the UI needs, so that triggered rows (fees and allocations) and every page are visible. If the ledger pages, use its filter by type rather than paging. Run with the local config on Chromium. Expected: PASS. Then break it on purpose: temporarily delete the late-fee-causing step from the card seed and see it fail. Restore the step, and commit with the message "Check two sample ledgers show every transaction type".

### Task 9: Verify and ship (controller)

- `cargo test` (capped), `bun test src`, `bunx tsc --noEmit` and the full Chromium suite on the local config.
- `git fetch && git rebase origin/main`. Re-run the Rust tests after the rebase, because calendars may shift figures. Push with `git push origin HEAD:main`, never force.
- Watch `gh run list --branch main` for Pages and the browsers workflow.
- On https://freesidenomad.github.io/transaction-rules-demo/, run "Reset to demo data" on `#/workspace`, open the credit card and the checking account, and check their 2026 ledgers. Then close the tab.
