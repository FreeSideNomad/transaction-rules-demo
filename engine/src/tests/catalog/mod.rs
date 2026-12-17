//! Catalog products from transaction-rules 0.4.0 PRODUCTS.md. Each module keeps the
//! catalog's builder code (`catalog()`), checks the bundled fixture equals it, and replays
//! the catalog's doc-test assertions on a runtime built from the bundled fixture.

#![allow(dead_code)] // the product modules of later tasks use the helpers

use crate::accounts::{build_runtime, configuration_parts};
use crate::service::Service;
use futures::executor::block_on;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Arc;
mod opening;
mod p01_everyday_checking;
mod p03_certificate_of_deposit;
mod p08_balloon_mortgage;
mod p04_goal_saver;
mod p07_interest_only_mortgage;
mod p06_tracker_mortgage;
mod p09_personal_loan;
mod p10_equipment_lease;
mod p11_deferred_interest_financing;
mod p12_student_loan;
mod p13_overdraft;
mod p15_revolving_credit_facility;
mod p16_invoice_factoring;
mod p17_escrow;
mod p18_treasury_bond;
mod p19_brokerage_margin;
mod p20_treasury_sweep;

use transaction_rules::{AccountType, AccountTypeRuntime, Calendar, Date};

fn path(file: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("fixtures/catalog")
        .join(file)
}

pub(super) fn fixture(file: &str) -> Value {
    serde_json::from_str(&std::fs::read_to_string(path(file)).unwrap()).unwrap()
}

pub(super) fn d(y: i16, m: i8, day: i8) -> Date {
    Date::new(y, m, day).unwrap()
}

/// The bundled configuration equals the catalog's builder output. With
/// UPDATE_CATALOG=1 the fixture is rewritten from the builder instead.
pub(super) fn check_fixture(file: &str, product: AccountType, calendars: Vec<Calendar>) {
    let mut expected = serde_json::to_value(&product).unwrap();
    if !calendars.is_empty() {
        expected["calendars"] = serde_json::to_value(&calendars).unwrap();
    }
    if std::env::var_os("UPDATE_CATALOG").is_some() {
        // Keep demo-only keys the builder does not know about.
        if let Ok(text) = std::fs::read_to_string(path(file)) {
            let old: Value = serde_json::from_str(&text).unwrap();
            if let Some(minimums) = old.get("replay_minimums") {
                expected["replay_minimums"] = minimums.clone();
            }
        }
        std::fs::write(
            path(file),
            serde_json::to_string_pretty(&expected).unwrap() + "\n",
        )
        .unwrap();
        return;
    }
    let mut actual = fixture(file);
    actual.as_object_mut().unwrap().remove("replay_minimums");
    assert_eq!(
        actual, expected,
        "{file} differs from the catalog builder; rerun with UPDATE_CATALOG=1"
    );
}

/// A runtime built from the bundled fixture through the adapter.
pub(super) fn runtime(file: &str) -> AccountTypeRuntime {
    let (product, calendars) = configuration_parts(&fixture(file)).unwrap();
    build_runtime(product, &calendars).unwrap()
}

/// (seed account id, position, amount after the seed scenario). One row per catalog bundle.
const SEEDED: &[(&str, &str, &str)] = &[
    // opened 2026-01-01 with a year of salary, rent and fees (was 2027-01-01, USD 1.28)
    ("everyday-checking", "balance", "13865.62"),
    // opened 2026-01-02, maturity 2026-12-01 (was 2027-01-01 to 2027-01-11, 8996.67): 1,000 out in April, then eleven months of interest
    ("certificate-of-deposit", "payouts", "9289.54"),
    // regression: live since 0.4.0, business date 2026-12-31, eleven payments of 2761.79 (fixed-mortgage) and 2761.97 (calendar-mortgage) posted
    ("fixed-mortgage", "principal", "493568.32"),
    ("calendar-mortgage", "principal", "493568.65"),
    // live since 0.4.0, business date 2026-12-31 (was 0, a forecast opening value): eleven payments of 8206.18 posted
    ("balloon-mortgage", "principal", "432211.55"),
    // opened 2026-01-02 with monthly deposits and three withdrawal months (was 2027-01-01, USD 10,047.11)
    ("goal-saver", "balance", "14399.54"),
    // live since 0.4.0, business date 2026-12-31 (was 0, a forecast opening value): six interest-only months, then five repayments of 3311.79
    ("interest-only-mortgage", "principal", "289642.21"),
    // live since 0.4.0, business date 2026-12-31 (was 0, a forecast opening value): margin 0.01 from 2026-07-31 re-solves 2211.95 to 2463.01
    ("tracker-mortgage", "principal", "395099.30"),
    // live since 0.4.0, business date 2026-12-31 (was 0, a forecast opening value): repayments suppressed 2026-04-15 to 2026-06-15, re-solved to 1134.56
    ("personal-loan", "principal", "1125.89"),
    // live since 0.4.0, business date 2026-12-31 (was 0, a forecast opening value): eleven rentals of 1027.06 posted
    ("equipment-lease", "lease_receivable", "36123.96"),
    // live since 0.4.0, business date 2026-12-31 (was 0, a forecast opening value): paid off in the promotion, 76.08 waived
    ("deferred-interest-financing", "interest_charged", "0"),
    // live since 0.4.0, business date 2026-12-31: the carried twin has eight instalments posted (three of 200, five of 78.91) and 78.91 principal left for the last
    ("deferred-interest-financing-carried", "principal", "78.91"),
    // live since 0.4.0, business date 2026-12-31 (was 0, a forecast opening value): repayment start moved to 2026-07-01, five payments of 590.06
    ("student-loan", "principal", "18041.37"),
    // opened 2026-01-02, five overdrawn months, still overdrawn at year end (was 2027-01-01, USD -1,016.66)
    ("overdraft", "balance", "-879.42"),
    // opened 2026-01-02 (was 2027-01-01, 2500.00): 100,000 drawn 2026-03-02, 150,000 repaid 2026-06-01, four quarterly bills (the p15 builder's quarterly_bill now starts 2026-02-28, was 2027-02-28)
    ("revolving-credit-facility", "billed_interest", "14644.00"),
    // opened 2026-02-02, settlement Thu 2026-02-12 (was 2027-02-01 and 2027-02-12): the same figure, a year of discount accrual after it
    ("invoice-factoring", "reserve_released", "18500.00"),
    // opened 2026-05-01, release Fri 2026-05-29 (was 2027-05-01; the 2027 release slid to Tue 2027-06-01, after the month-end capitalisation that added 285.00)
    ("escrow", "disbursed", "100000"),
    // opened 2026-01-15, maturity moved to 2026-12-15 (was 2027-01-15, moved to 2028-07-15): coupon 2026-07-15, redeemed 2026-12-15
    ("treasury-bond", "redemption_paid", "100000"),
    // opened 2026-01-02 with a year of monthly settlements (was 2027-02-01 to 2027-03-02, 370); custody units 20 from 2026-02-11, 20,000 of the margin loan repaid 2026-06-15
    ("brokerage-margin", "settled_custody_fee", "4813.87"),
    // opened 2026-01-02 (was 2027-01-01, 42000): swept 50,000, pulled 8,000 back, swept 15,000, pulled 12,000 back
    ("treasury-sweep", "sweep_reserve", "45000"),
];

#[test]
fn every_bundle_seeds_its_expected_outcome() {
    let service = Service::new(Arc::new(crate::tests::seeded_store()));
    block_on(service.ensure_seeded()).unwrap();
    for (id, position, amount) in SEEDED {
        let account = block_on(service.get_account(id)).unwrap();
        let positions = account["record"]["snapshot"]["positions"]
            .as_array()
            .unwrap();
        let found = positions
            .iter()
            .find(|item| item["name"] == *position)
            .unwrap_or_else(|| panic!("{id} has no position {position}"));
        assert_eq!(found["amount"], *amount, "{id} {position}");
    }
}

/// (seed account id, date, instalment) per instalment bundle, from the account view's
/// `instalments`. Every bundle has its first instalment, which is what the Accounts list shows.
/// Rows marked "catalog" are figures PRODUCTS.md fixes as inputs (the catalog asserts them).
/// Rows marked "regression" are the engine's own solve for the seeded scenario, pinned here
/// because the catalog asserts only inequalities for them.
const SEEDED_INSTALMENTS: &[(&str, &str, &str)] = &[
    // regression: first instalments of the live mortgages, equal to the forecast solve of the
    // same form (`fixed-mortgage-forecast`; opening.rs checks the calendar mortgage's)
    ("fixed-mortgage", "2026-02-15", "2761.79"),
    ("calendar-mortgage", "2026-02-17", "2761.97"),
    // regression: the first unposted instalment at business date 2026-12-31
    ("fixed-mortgage", "2027-01-15", "2761.79"),
    ("calendar-mortgage", "2027-01-15", "2761.97"),
    // regression: first solved payment of the tracker mortgage (opened 2026-01-30, was 2025-01-31; was 2025-02-28 at 2209.02; 2211.97 before the holiday calendars, which pull month-end payments back a day). Month-end GB bank holidays over the 30-year term (Summer Bank Holiday Mon 2026-08-31, Good Friday 2029-03-30, ...) pull payments back a day
    ("tracker-mortgage", "2026-02-27", "2211.95"),
    // regression: first repayment after the interest-only phase (opened 2026-01-15 with io_months 6, was 2025-01-15 with 1 year; was 2026-02-17 at 3454.94; 3311.76 before the holiday calendars). Ontario's Family Day and Good Friday move repayments a day later
    ("interest-only-mortgage", "2026-08-17", "3311.79"),
    // regression: first balloon mortgage payment (opened 2026-01-30, was 2025-01-31; was 2025-02-28 at 6944.60; 8206.28 before the holiday calendars). GB bank holidays on month ends over the term pull payments back a day
    ("balloon-mortgage", "2026-02-27", "8206.18"),
    // catalog: the balloon fixed as the final instalment on the adjusted maturity
    ("balloon-mortgage", "2030-06-28", "150000"),
    // regression: first personal loan payment (opened 2026-01-15, was 2027-01-15; was 2027-02-16 at 900.93); Presidents' Day (Mon 2026-02-16) moves it to Tue
    ("personal-loan", "2026-02-17", "900.91"),
    // regression: first lease payment; DE's Tag der Arbeit (2028-05-01, 2029-05-01) and Ostermontag (2029-04-02) move payments a day later
    // opened 2026-01-02, was 2027-01-01 (2027-02-01 at 1027.14); maturity 2029-01-02, was 2030-01-01
    ("equipment-lease", "2026-02-02", "1027.06"),
    // catalog: the lease's fixed instalment
    ("equipment-lease", "2029-01-02", "15000"),
    // catalog: deferred-interest financing fixes 200 per instalment
    // opened 2026-01-02, was 2027-01-01: the first and the fourth promotional instalment
    ("deferred-interest-financing", "2026-02-02", "200"),
    ("deferred-interest-financing", "2026-05-04", "200"),
    // the carried twin fixes only three promotional instalments, so the solved instalment after them is 78.91
    ("deferred-interest-financing-carried", "2026-04-02", "200"),
    ("deferred-interest-financing-carried", "2026-05-04", "78.91"),
    // regression: the first unposted instalment of the carried twin at business date 2026-12-31
    ("deferred-interest-financing-carried", "2027-01-04", "78.91"),
    // regression: first student loan payment (repayment start moved to 2026-07-01 from 2026-04-01, opened 2026-01-02, was 2025-09-01 with start 2026-06-01; was 2026-07-01 at 583.99); maturity 2029-09-04. Sat 2026-08-01 moves it to Mon 2026-08-03; New Year's Day 2027 and 2029 move later payments
    ("student-loan", "2026-08-03", "590.06"),
];

#[test]
fn every_instalment_bundle_seeds_its_catalog_instalments() {
    let service = Service::new(Arc::new(crate::tests::seeded_store()));
    block_on(service.ensure_seeded()).unwrap();
    for (id, date, amount) in SEEDED_INSTALMENTS {
        let account = block_on(service.get_account(id)).unwrap();
        let instalments = account["record"]["snapshot"]["instalments"]
            .as_array()
            .unwrap();
        let found = instalments
            .iter()
            .find(|item| item["date"] == *date)
            .unwrap_or_else(|| panic!("{id} has no instalment on {date}"));
        assert_eq!(found["amount"], *amount, "{id} {date}");
    }
}

#[test]
fn every_instalment_seed_is_live_at_year_end() {
    let service = Service::new(Arc::new(crate::tests::seeded_store()));
    block_on(service.ensure_seeded()).unwrap();
    for id in ["fixed-mortgage", "calendar-mortgage", "tracker-mortgage", "interest-only-mortgage", "balloon-mortgage",
        "personal-loan", "equipment-lease", "deferred-interest-financing", "deferred-interest-financing-carried", "student-loan"] {
        let snapshot = &block_on(service.get_account(id)).unwrap()["record"]["snapshot"];
        assert_eq!((snapshot["mode"].as_str(), snapshot["businessDate"].as_str()), (Some("live"), Some("2026-12-31")), "{id}");
    }
}

/// (seed account id, the summary instalment's label, date and amount): what the Accounts list and
/// the account overview lead with. The UI shows the first unposted instalment with a non-zero
/// amount (`nextInstalment` in src/lib/instalments.ts) under the presentation's
/// `overview.summary_instalment` label. A forecast account has nothing posted, so it leads with
/// its first instalment.
const LEADING_INSTALMENTS: &[(&str, &str, &str, &str)] = &[
    ("fixed-mortgage", "Monthly payment", "2027-01-15", "2761.79"),
    ("fixed-mortgage-forecast", "Monthly payment", "2026-02-15", "2761.79"),
    ("calendar-mortgage", "Monthly payment", "2027-01-15", "2761.97"),
    // the 2026-12-31 slot posted when the year-end day opened
    ("tracker-mortgage", "Monthly payment", "2027-01-29", "2463.01"),
    ("interest-only-mortgage", "Repayment after interest-only", "2027-01-15", "3311.79"),
    ("balloon-mortgage", "Monthly payment", "2027-01-29", "8206.18"),
    ("personal-loan", "Monthly payment", "2027-01-15", "1134.49"),
    ("equipment-lease", "Lease payment", "2027-01-04", "1027.06"),
    ("student-loan", "Next payment", "2027-01-04", "590.06"),
];

fn is_zero(amount: &Value) -> bool {
    amount.as_str().unwrap().parse::<f64>().unwrap() == 0.0
}

#[test]
fn every_instalment_account_leads_with_its_next_payment() {
    let service = Service::new(Arc::new(crate::tests::seeded_store()));
    block_on(service.ensure_seeded()).unwrap();
    for (id, label, date, amount) in LEADING_INSTALMENTS {
        let snapshot = block_on(service.get_account(id)).unwrap()["record"]["snapshot"].clone();
        let next = snapshot["instalments"]
            .as_array()
            .unwrap()
            .iter()
            .find(|item| item["posted"] != true && !is_zero(&item["amount"]))
            .unwrap_or_else(|| panic!("{id} has no next instalment"));
        assert_eq!((next["date"].as_str(), next["amount"].as_str()), (Some(*date), Some(*amount)), "{id}");
        let revision = snapshot["productRevision"].as_str().unwrap();
        let presentation = &block_on(service.get_type(revision)).unwrap()["presentation"];
        assert_eq!(presentation["overview"]["summary_instalment"]["label"], *label, "{id}");
    }
}

#[test]
fn a_paid_off_loan_has_no_next_payment_so_it_leads_with_its_position() {
    let service = Service::new(Arc::new(crate::tests::seeded_store()));
    block_on(service.ensure_seeded()).unwrap();
    let snapshot = block_on(service.get_account("deferred-interest-financing")).unwrap()["record"]["snapshot"].clone();
    let open = snapshot["instalments"].as_array().unwrap().iter().filter(|item| item["posted"] != true && !is_zero(&item["amount"])).count();
    assert_eq!(open, 0);
}

#[test]
fn every_seeded_figure_is_featured_on_its_overview() {
    let service = Service::new(Arc::new(crate::tests::seeded_store()));
    block_on(service.ensure_seeded()).unwrap();
    for (id, position, _) in SEEDED {
        let snapshot = block_on(service.get_account(id)).unwrap()["record"]["snapshot"].clone();
        let revision = snapshot["productRevision"].as_str().unwrap();
        let presentation = &block_on(service.get_type(revision)).unwrap()["presentation"];
        let featured = presentation["overview"]["featured_positions"].as_array().unwrap();
        assert!(featured.iter().any(|name| name == position), "{id}: overview does not feature {position}");
    }
}
