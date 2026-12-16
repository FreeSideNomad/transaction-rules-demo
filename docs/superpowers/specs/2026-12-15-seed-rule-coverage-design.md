# Seeded accounts that exercise every rule: design

Date: 2026-12-15. Status: shipped 2026-12-15 (coverage test, `docs/seed-coverage.md` and the Chromium ledger check are on main).

> **Superseded in part (2026-12-15).** The user rejected the premise of the "Live and forecast accounts per type" section: accounts with instalments can be live. transaction-rules 0.4.0 supports them. [The live instalment plan](../plans/2026-12-15-live-instalment-accounts.md), Task 8, turns the ten instalment seeds live at business date 2026-12-31, keeps one forecast twin per type that needs it (`tiered-savings-forecast`, `fixed-mortgage-forecast`), and regenerates `docs/seed-coverage.md`.
>
> Nothing else here changes. The coverage rules (2026 window, attribution, the internal and sibling exemptions) carry over unchanged, and "n/a in a forecast" now applies only to the two forecast twins. When Task 8 lands, it rewrites the per-account table below to show the new modes.

## Goal

Every sample (seeded demo) account gets a one-year history from 2026-01-01 to 2026-12-31. The history fires every rule of its Account Type at least once inside that year, so that someone who opens the account sees each rule at work. A test proves it. The rules are:

- every transaction type, with at least one posting;
- every scheduled transaction;
- every triggered transaction;
- the instalment rule, where the type has one.

## What exists today

- `engine/src/seed.rs` `BUNDLES`: 21 bundles that seed 22 accounts. Each seed opens a `form` through the type's opening recipe, then runs servicing `actions`.
- Most seeds cover a few weeks in 2027. The three mortgages and the student loan open in 2025.
- Forecast accounts do not persist a ledger. A `forecast` action is a projection, and the stored view keeps only positions and instalments. A forecast seed's `forecast` action therefore only checks that the scenario runs.
- An engine `Transaction` does not name the rule that produced it. It carries the transaction type, `system_generated` and `parent`, which is the triggering posting, on live accounts.
- Pinned figures:
  - `engine/src/tests/catalog/mod.rs` `SEEDED` and `SEEDED_INSTALMENTS`;
  - `engine/src/tests/catalog/opening_baseline.json` with `opening.rs`;
  - the service tests in `engine/src/tests/service.rs`;
  - the e2e specs that act on seeded accounts: smoke, workspace, keyboard, presentation, terms, credit-card, currency-display and studio.
- The PRODUCTS.md replays in `p*.rs` build their own runtimes from the fixtures and do not read seeds. Moving seeds does not change them.

## Approaches considered

1. **Move every scenario into 2026 (chosen).** Each seed opens in early 2026 and runs to 2026-12-31: live accounts advance there, and forecast accounts are checked by forecasting there. This is the only way that rules firing on the opening date can fire inside the year. Those rules are the mortgage `advance`, the loan `disburse`, the bond `issue`, the lease `fund` and the recipe opening transactions. The cost is re-pinning seeded figures and the e2e steps that act on seeded accounts.
2. **Keep today's accounts and add a 2026 account per type.** This keeps every pin but doubles the Accounts list to about 43 rows, half of them near-duplicates. The task asks for the *sample account itself* to show the rules, so this was rejected.
3. **Extend the current 2027 scenarios over 2027.** This does not meet the 2026 window and was rejected.

**Second seed accounts are added only where one account cannot fire every rule.** That is the case for deferred-interest financing (#11). `cap_def` posts when principal is above zero on `promo_end`, and `waive_def` posts when it is zero or below. Both run on the single `promo_check` date. A new seed `deferred-interest-financing-carried` on the same revision leaves a balance at promotion end. It fires `cap_def` and then `post_promo_cap` monthly. The existing seed keeps the paid-off path, which fires `waive_def`.

The interest-only mortgage (#7) recipe takes whole years (`io_years` ≥ 1), so an account opened in 2026 would not amortise until 2027. The seed opens on 2026-01-15 and uses a `date` action that moves `io_end` to 2026-07-15. That is a borrower agreeing a shorter interest-only period, and the instalment re-solves. Then `io_payout`, `cap` and `redemption` all fire in 2026. No second account is needed.

## Live and forecast accounts per type (user decision, 2026-12-15; updated for 0.4.0)

The user asked for every Account Type to have a live sample account, plus a forecast one where the type supports forecasting.

- **Every type has a live seed** with a 2026 history, ending at business date 2026-12-31. transaction-rules 0.4.0 supports live accounts for products with an instalment, so the nine instalment types (the fixed, calendar, tracker, interest-only and balloon mortgages, the personal loan, the equipment lease, deferred-interest financing and the student loan) open live like the others.
- **The forecast twins** are `tiered-savings-forecast` ("Tiered savings · forecast") and `fixed-mortgage-forecast` ("Fixed Mortgage · forecast"), each on the same revision as its live sibling. They keep the forecast screens in the demo.

A forecast cannot post customer (external) transactions; the seed actions have no way to do it. In a forecast account, a transaction type that no rule generates and that is not the recipe's opening transaction is therefore reported as "n/a in a forecast", not as a failure. Today that applies only to `withdrawal` on `tiered-savings-forecast`; `fixed-mortgage-forecast` fires every rule of its type in its forecast.

## Coverage report: definition and test

A new Rust test module, `engine/src/tests/coverage.rs`, is driven only by `BUNDLES` and the engine's own ledger:

1. **Seed the workspace.** Seed an in-memory workspace with `Service::ensure_seeded`.
2. **Read each seed account's rules.** Take the Account Type's configuration and list:
   - transaction types;
   - scheduled transactions, as (name, transaction type, schedule);
   - triggered transactions, as (name, trigger type, generated type);
   - the instalment, as (transaction type, schedule), if any.
3. **Get the account's 2026 ledger.**
   - Live: every posting, from `Service::postings`.
   - Forecast: the projection's postings from `Service::preview_action` with `{"kind":"forecast","to":"2026-12-31"}`. The preview is not applied.
   - Keep postings with `valueDate` from 2026-01-01 to 2026-12-31 and a non-zero amount.
4. **Attribute each posting to rules.**
   - **Transaction type:** the posting's `type`.
   - **Triggered transaction:** a system-generated posting whose type is a trigger rule's generated type. On live accounts the parent posting's type must also equal the rule's trigger type. Forecast postings carry no parent, so the generated type alone decides. No two trigger rules in the catalog share a generated type.
   - **Scheduled transaction:** a system-generated posting whose type is the rule's transaction type and that has no parent. When several scheduled rules generate the same type, the rule's schedule decides: the posting's value date must be one of that schedule's due dates. Due dates come from `AccountTypeRuntime::is_schedule_due` on the stored account. Today this happens in #11 (`cap_def` and `post_promo_cap`) and #12 (`grace_cap` and `repay_cap`).
   - **Instalment rule:** a system-generated posting of the instalment's transaction type, with no parent and not claimed by a scheduled rule of that type.
5. **Check and report.**
   - The test fails, naming the account and each rule, when any rule has zero attributed postings.
   - It also builds a markdown coverage report: one table per seed account with rule kind, name, generated type and the 2026 posting count.
   - The report is checked into `docs/seed-coverage.md`. The test compares it, and `UPDATE_COVERAGE=1` rewrites it, as `UPDATE_CATALOG` does for fixtures. The report therefore cannot drift from the seeds.

Account-level rules added by overrides, such as the checking account's `rent` standing order, are listed in the report as "account rule" rows. They are not required.

A first commit adds the test against today's seeds, marked `#[ignore]` with the reason "seeds not yet extended". That records the red baseline. The commit that completes the last seed removes the `#[ignore]`.

## Scenario per account

All live accounts end at business date 2026-12-31. All forecast accounts are checked through 2026-12-31. Calendars blocks are not touched.

| Seed account | Mode | 2026 scenario (what makes the rarer rules fire) |
|---|---|---|
| tiered-savings | live | Open on 2026-01-02. Deposits and withdrawals across the year cross the rate tiers. Daily interest. |
| tiered-savings-forecast *(new)* | forecast | Open on 2026-01-02 with the same deposit. Daily interest through the year. `withdrawal` is n/a in a forecast. |
| fixed-mortgage | live | Open on 2026-01-15. Advances to 2026-12-31: the advance and eleven solved instalments post. |
| fixed-mortgage-forecast *(new)* | forecast | Open on 2026-01-15 with the fixed mortgage's form; no actions. Checked by a forecast through 2026-12-31. |
| calendar-mortgage | live | Open on 2026-01-15 on the branch calendar. Advances to 2026-12-31: the advance and eleven instalments post on rolled dates. |
| credit-card | live | Open on 2026-01-01. Twelve cycles: purchases every month, a cash advance (`cash_fee`), a balance transfer, at least one cycle paid in full (`waive_purch`) and others part-paid (`cap_purch`, `cap_cash`, `cap_bt`). Payments big enough to reach every allocation bucket (`alloc_1`…`alloc_5`) and one missed due date (`late_fee`). |
| credit-card-twin | live | The same opening. It follows the card's spending but makes different payment choices: it misses a different due date and never pays in full in one cycle. The comparison page then has differences to show. |
| everyday-checking | live | Open on 2026-01-01. Salary deposits, withdrawals and monthly `rent` standing order. The monthly fee is waived for one month by the existing suppression override. |
| certificate-of-deposit | live | Open on 2026-01-02 with maturity 2026-12-01. An early withdrawal in the spring fires `early_pen`. Maturity extended by a `date` action as today. |
| balloon-mortgage | live | Open on 2026-01-30. The balloon on maturity stays as the recipe sets it. Advances to 2026-12-31. |
| goal-saver | live | Open on 2026-01-02. Monthly deposits. A withdrawal in some months fires `flag_wd` and forfeits that month's bonus; the other months earn `bonus_payout`. |
| interest-only-mortgage | live | Open on 2026-01-15 with six interest-only months (to 2026-07-15), then repayments. Advances to 2026-12-31. |
| tracker-mortgage | live | Open on 2026-01-30. Advances to 2026-07-31, where the margin `property` change to 0.01 re-solves the future instalments. Advances to 2026-12-31. |
| personal-loan | live | Open on 2026-01-15 with maturity 2027-01-15; the recipe solves. Advances to 2026-04-01, then the payment holiday override suppresses repayments from 2026-04-15 to 2026-06-15 and re-solves. Advances to 2026-12-31. |
| equipment-lease | live | Open on 2026-01-02 with maturity 2029-01-02. Advances to 2026-12-31. |
| deferred-interest-financing | live | Open on 2026-01-02. Promotion end 2026-07-06 and maturity 2027-01-04. Paid off within the promotion, so `waive_def` fires. Advances to 2026-12-31. |
| deferred-interest-financing-carried *(new)* | live | The same opening, with fewer promotional instalments, so a balance remains on promotion end. `cap_def` fires, then `post_promo_cap` monthly. Advances to 2026-12-31. |
| student-loan | live | Open on 2026-01-02 with repayment start 2026-04-01; the recipe solves. Advances to 2026-03-01, moves repayment start to 2026-07-01 by a `date` action and re-solves from 2026-03-01. Advances to 2026-12-31. `grace_cap` fires before repayment and `repay_cap` after. |
| overdraft | live | Open on 2026-01-02. Withdrawals into the overdraft on several months, each firing `usage_fee_trig`. Deposits bring it back. Monthly `cap_od`. |
| revolving-credit-facility | live | Open on 2026-01-02. Draws and repayments; four quarterly bills. |
| invoice-factoring | live | Open on 2026-02-02 with settlement in mid-February, which fires `reserve_trig`, `comm_trig`, discount accrual and release. Then it advances to year end. |
| escrow | live | Open on 2026-05-01 with release on 2026-05-29, as today but in 2026. Then it advances to year end. |
| treasury-bond | live | Open on 2026-01-15. Maturity extended by a `date` action to 2026-12-15. Coupon on 2026-07-15. Redeems on 2026-12-15. |
| brokerage-margin | live | Open on 2026-01-02. Cash deposit, margin borrow and a repayment; the custody units change. Monthly settlements. |
| treasury-sweep | live | Open on 2026-01-02. Cash in and out around the target, so both `sweep_excess` and `pull_shortfall` fire. |

The table is the intent. The implementer may change amounts or dates when a product's expressions need it. The coverage test is the arbiter. Every change in opening date or scenario is listed per account in this spec's "Re-pinned figures" section, which is filled in during implementation.

## Pinned figures

- `SEEDED`, `SEEDED_INSTALMENTS` and `opening_baseline.json` are re-pinned from the new seeds. Each changed row keeps or gains a one-line reason comment ("moved into 2026", for example). Each account's reason is also recorded below.
- The PRODUCTS.md replays (`p*.rs`) must not change. If one does, that is a bug.
- E2E specs that act on seeded accounts move their dates after 2026-12-31: posts on 2027-01-04 and day ends to 2027-01-xx. Their figures are re-pinned from what the app shows, and each re-pin is listed in the plan's task.
- Count assertions change by the two extra accounts.

## Chromium test

`e2e/seed-coverage.spec.ts`, Chromium only like the other ledger checks, opens two sample accounts:

- **credit-card:** the ledger, including the "Triggered postings" disclosure, shows a row for each transaction type's presentation label. Rows include "Late fee", "Cash advance fee", and each payment allocation.
- **everyday-checking:** the ledger shows each transaction type, the standing order included.

The expected labels come from the presentation JSON at test time, not from a hand-written list, so a new type fails the test until the seed covers it.

## Startup cost

Seeding now runs a year of day ends for 15 live accounts in the browser on first load. The plan measures first-load seeding time in Chromium before and after the change.

The budget is 3 s more than today on the CI runner. If seeding goes over it, the fix is in the seeding path: advancing in one step rather than one action per month. Fewer histories is not the fix.

## Returning browsers

`ensure_seeded` seeds only bundles that are absent, so a browser that has already seeded keeps its 2027 accounts. "Reset to demo data" on `#/workspace` loads the new histories. Replacing untouched seed accounts automatically is out of scope and is offered as a follow-up.

## Done

- The coverage test passes for every seed account, unignored.
- `docs/seed-coverage.md` is current.
- All Rust tests, `bun test src`, `bunx tsc --noEmit` and the Chromium suite pass.
- The change is on `main`, and the Pages and browsers workflows are green.
- The live site, after "Reset to demo data", shows the new histories.

## Re-pinned figures

Filled in during implementation, one line per changed pin with its reason.

### Rate tables and internal types (Task 2, controller decision)

- **Rate tables start 2026-01-01.** Every product rate table's first effective date moves from 2027-01-01 to 2026-01-01, with the same tiers and rates. Reason: a rate looked up before its first tier fails ("no rate tiers"), so no account could open or accrue in 2026, in the seeds or in the UI. Catalog: the `add_tier(d(2027, 1, 1), ...)` lines of the `p*.rs` builders and the regenerated `catalog/*.json` (diff: only the tier dates). Non-catalog: `tiered-savings-v2.json`, `credit-card.json` (`mortgage.json` and `calendar-mortgage.json` had no 2027 tier). Replay figures did not move. Seeds carry no rate overrides.
- **Internal types.** The engine never stores postings of an internal type. `coverage.rs` reports their rules (goal saver `mark_withdrawal`, `reset_flag`, `flag_wd`; credit card `waive_purch_int`, `snapshot_stmt`, `reset_cycle_pmt`; treasury bond `reset_coupon`) as "n/a: internal, never stored" and does not require a count.

### Deposit accounts (Task 2)

- `tiered-savings`: opened 2026-01-02 (was 2027-01-01), deposits on 2026-03-02 and 2026-09-01, withdrawals on 2026-06-15 and 2026-11-10, run to 2026-12-31. Business date 2027-01-04 becomes 2026-12-31. Balance 10,500. Reason: a year of history.
- `tiered-savings-forecast` (new): opened 2026-01-02 in forecast mode. A forecast opening has no initial deposit field, so a monthly 1,000 `deposit` scheduled transaction (account override) supplies the balance. `withdrawal` shows "n/a in a forecast" by design.
- `everyday-checking`: opened 2026-01-01 (was 2027-01-01). Balance 13,865.62 (was 1.28). Reason: salary of 7,000 on the 2nd of each month, four 300 withdrawals, rent override from 2026-01-15, February fee waiver re-dated to 2026-02.
- `certificate-of-deposit`: opened 2026-01-02 with maturity 2026-12-01 (was 2027-01-01, 2027-01-11). Early withdrawal of 1,000 on 2026-04-15. The `date` action is dropped: maturity stays 2026-12-01 and both payouts post on 2026-12-01. Payouts 9,289.54 (was 8,996.67). Reason: eleven months of interest instead of ten days.
- `goal-saver`: opened 2026-01-02 (was 2027-01-01). Balance 14,399.54 (was 10,047.11). `promo-jan` re-dated to 2026-01-02 to 2026-02-01. Monthly 500 deposits from February, withdrawals in March, July and October (no bonus those months).
- `overdraft`: opened 2026-01-02 (was 2027-01-01). Balance -879.42 (was -1,016.66). Five overdrawn months, limit raised to 2,000 on the opening date, year ends overdrawn.

### Credit cards (Task 3)

- `credit-card`: opened 2026-01-01 as before (was 2027-01-01), business date 2026-12-31 (was 2027-02-10). Purchases 842.46 (was 1,000.00), statement balance 792.46 (was 1,000), fees 0 (was 10), cash advances 0 (was 200), balance transfers 0 (was 1,000). Reason: a year of eleven purchases, a cash advance and a balance transfer in February, nine payments. The February and July payments cover the prior statement, so no purchase interest is billed for those two cycles (the waiver). Late fees on 2026-03-16 and 2026-09-15.
- `credit-card-twin`: same spending, nine different payments, never a cycle paid in full after January. Purchases 1,236.01, balance transfers 43.37, statement balance 1,229.38. Late fees on 2026-05-15 and 2026-11-16. The two cards no longer share one state, so the service tests that assumed identical cards compare their differences instead (`the_seeded_cards_compare_with_their_payment_differences`).
- Late-fee waiver tests (`service.rs`, `conformance.rs`, `credit-card.spec.ts`): the override now runs 2026-12-31 to 2027-02-01 and both cards advance to 2027-01-18 (e2e: 2027-02-01); the twin's January late fee (2027-01-15, USD 35.00) is the difference.
- `terms.spec.ts`: credit-limit timeline row now shows 2026-; `currency-display.spec.ts`: Purchases tile USD 842.46.

### Mortgages (Task 4, forecast-only)

- `fixed-mortgage`: opened 2026-01-15 (was 2025-01-15), term 30 years so maturity 2056-01-15 (was 2055). First instalment 2026-02-15 (was 2025-02-15), payment 2,761.79 (was 2,761.69; 2028, 2032 etc. leap days differ). Reason: a year of history in 2026.
- `calendar-mortgage`: opened 2026-01-15 (was 2025-01-15). First instalment 2026-02-17 (was 2025-02-18): the 15th is a Sunday and Presidents' Day / Ontario Family Day (Mon 2026-02-16) makes the calendar roll on to Tuesday. Maturity 2056-01-15 (was 2055).
- `balloon-mortgage`: opened 2026-01-30 (was 2025-01-31), maturity 2030-06-30 unchanged. First payment 2026-02-27, 8,206.28 (was 2025-02-28, 6,944.66: four and a half years instead of five and a half). Final balloon 150,000 unchanged. `opening_baseline.json` and `opened_balloon_mortgage_matches_the_baseline` re-pinned.
- `tracker-mortgage`: opened 2026-01-30 (was 2025-01-31), margin change moved to 2026-07-31 (was 2028-01-31), forecast to 2056-01-30. First payment 2026-02-27, 2,211.97 (was 2025-02-28, 2,209.05).
- `interest-only-mortgage`: user decision: the opening recipe's `io_years` (whole years) becomes `io_months` ("Interest-only term", months, default 12, 1 to 120) in `07-interest-only-mortgage.presentation.json` only. `io_end`, the `io-phase` suppression end (io_end + 1 day, as in p07) and the solve start all derive from it in months, so they agree. Seed: opened 2026-01-15 (was 2025-01-15), `io_months` 6, no `date` action, forecast to 2036-01-15. `io_end` 2026-07-15; 6 `io_payout` (Feb to Jul), `cap` and `redemption` from August. First instalment 2026-08-17, 3,311.76 (was 2026-02-17, 3,454.91). Baseline and `opened_interest_only_mortgage_matches_the_baseline` re-pinned (no actions but the forecast). Its coverage test is un-ignored.
- Service, router and conformance tests that act on the seeded fixed and calendar mortgages moved a year (solve from 2026-01-15, fixed instalment 2026-02-15, maturity 2056, date action to 2058).
- Mortgages under the holiday calendars (rebase onto main): month-end GB bank holidays (Summer Bank Holiday 2026-08-31, Good Friday 2029-03-30, ...) and Ontario's Family Day pull or push instalments a day, so the solved payments moved from the pre-calendar 2026 figures: tracker 2,211.97 to 2,211.95, balloon 8,206.28 to 8,206.18, interest-only 3,311.76 to 3,311.79 (first repayment 2026-08-17). The calendar mortgage's first instalment is 2026-02-17 (Presidents' Day / Family Day on Mon 2026-02-16). `opening_baseline.json` regenerated for the two mortgages from the seeded accounts.

### Loans (Task 5, forecast-only)

- `personal-loan`: opened 2026-01-15 (was 2027-01-15), maturity 2027-01-15 (was 2028-01-15), payment holiday 2026-04-15 to 2026-06-15 (was 2027). First instalment 2026-02-17, 900.91 (was 2027-02-16, 900.93): Presidents' Day (Mon 2026-02-16) moves it to Tuesday, and one year of term instead of two. Final instalment 2027-01-15 adjusted to 1,134.49.
- `equipment-lease`: opened 2026-01-02 (was 2027-01-01), maturity 2029-01-02 (was 2030-01-01). First rental 2026-02-02, 1,027.06 (was 2027-02-01, 1,027.14); residual 15,000 unchanged, now on 2029-01-02. `opening_baseline.json` and `opened_equipment_lease_matches_the_baseline` re-pinned.
- `deferred-interest-financing`: opened 2026-01-02 (was 2027-01-01), promotion end 2026-07-06 (was 2027-07-04), maturity 2027-01-04 (was 2028-01-01). Six instalments of 200 repay the 1,200, so `waive_def` fires. Its first and fourth fixed instalments are pinned on 2026-02-02 and 2026-05-04. `opening_baseline.json` and its `opened_*` test re-pinned.
- `deferred-interest-financing-carried` (new, same revision): the same opening with `promo_instalments` 3, so 600 of principal remains on promotion end. `cap_def` fires once and `post_promo_cap` five times. Instalments after the three fixed 200s are solved at 78.91. `waive_def` cannot fire here, and `cap_def` and `post_promo_cap` cannot fire on the paid-off seed: they share one `promo_check` date. The coverage test lists those rules as "n/a: fired by the sibling seed" per account (`SIBLING_COVERED`).
- `student-loan`: opened 2026-01-02 (was 2025-09-01), repayment start 2026-04-01 moved by the `date` action to 2026-07-01 from 2026-03-01 (was 2026-03-01 moved to 2026-06-01 from 2025-12-01), maturity 2029-09-04 (was 2029-09-01). First instalment 2026-08-03, 590.06 (was 2026-07-01, 583.99): the repayment start now falls on 2026-07-01 and the first monthly repayment on Sat 2026-08-01 moves to Monday. `grace_cap` fires once (2026-07-01) and `repay_cap` five times.

### Commercial accounts (Task 6, live)

- `invoice-factoring`: opened 2026-02-02 (was 2027-02-01), settlement Thu 2026-02-12 (was 2027-02-12), invoice settled on 2026-02-11, run to 2026-12-31. Reserve released 18,500.00 unchanged. Reason: 2026-02-12 is a joint US and Israel business day, so the release still posts on the settlement date; nine discount accruals fall after the release.
- `escrow`: opened 2026-05-01 (was 2027-05-01), release Fri 2026-05-29, run to 2026-12-31. Disbursed 100,000 (was 100,285.00). Reason: the 2027 release slid to Tue 2027-06-01 (Saturday plus Memorial Day), after the month-end capitalisation of 285.00. In 2026 the release is on a business day before month end, so the 2026-05-31 capitalisation lands after it.
- `treasury-bond`: opened 2026-01-15 with maturity 2026-07-15, moved by the `date` action to 2026-12-15 (was 2027-01-15, moved to 2028-07-15). Coupon 2026-07-15 (`coupon_dates` start + 6 months lands on the original maturity, so it fires once), redemption 2026-12-15. Redemption paid 100,000 unchanged. `reset_coupon` is internal.
- `brokerage-margin`: opened 2026-01-02 (was 2027-02-01). Actions: `deposit_cash` 20,000 and `margin_borrow` 50,000 on 2026-01-02, custody units 20 from 2026-02-11, `margin_repay` 20,000 on 2026-06-15, run to 2026-12-31. Settled custody fee 4,813.87 (was 370), margin loan 30,000 (was 50,000), settled margin interest 1,414.00 (was 140.00), cash 50,000 (unchanged). Reason: twelve monthly settlements instead of one. `opening_baseline.json` and `opened_brokerage_margin_matches_the_baseline` re-pinned.
- `treasury-sweep`: opened 2026-01-02 (was 2027-01-01), cash out 8,000 on 2026-01-05, cash in 15,000 on 2026-06-01, cash out 12,000 on 2026-09-01, run to 2026-12-31. Sweep reserve 45,000 (was 42,000), accrued 3,402.6000 (was 18.4000). Two `sweep_out` and two `sweep_in` postings. `opening_baseline.json` and `opened_treasury_sweep_matches_the_baseline` re-pinned.
- `revolving-credit-facility` (done after all): opened 2026-01-02 (was 2027-01-01), 100,000 drawn on 2026-03-02, 150,000 repaid on 2026-06-01, run to 2026-12-31. Billed interest 14,644.00 (was 2,500.00), billed commitment 3,984.00 (was 672.00), drawn 350,000 (was 400,000); four `bill_int` and four `bill_comm` postings. Builder change: the p15 catalog builder's `quarterly_bill` schedule started on the literal `date(2027, 2, 28)`, so no bill could post in 2026; it now starts on `date(2026, 2, 28)` (commit 197a55c, `15-revolving-credit-facility.json` regenerated; the replay's 2027 billing dates are unchanged). `opening_baseline.json` and `opened_revolving_credit_facility_matches_the_baseline` re-pinned.
