//! Catalog product #1: Everyday Interest-Bearing Checking Account.

use super::{check_fixture, d, runtime};
use rust_decimal_macros::dec;
use transaction_rules::*;

fn catalog() -> (AccountType, Vec<Calendar>) {
    let mut us = Calendar::new("US", true); // the catalog's default_calendar("US"): the adapter reads is_default
    us.add("Memorial Day", d(2027, 5, 31)); // Monday month-end holiday

    let mut p = AccountType::new("everyday_checking");
    p.add_position_type("balance");
    p.add_position_type("accrued");
    let rate = p.add_rate_type("credit_interest");
    rate.add_tier(d(2027, 1, 1), dec!(5_000), dec!(0.0073));
    rate.add_tier(d(2027, 1, 1), dec!(1_000_000), dec!(0.0146));

    p.add_transaction_type("deposit", false).credit("balance")
        .validate("transaction.amount > 0", "positive_amount");
    p.add_transaction_type("withdrawal", false).debit("balance");
    p.add_transaction_type("accrual", true).credit("accrued");
    p.add_transaction_type("capitalise", false).credit("balance").debit("accrued").frozen();
    p.add_transaction_type("monthly_fee", false).debit("balance").frozen();
    p.add_transaction_type("standing_order_out", false).debit("balance");
    p.add_constraint("covered", "account.balance >= 0", "insufficient_funds");

    p.add_schedule_type(ScheduleType::new("daily", Frequency::Daily, EndType::NoEnd, "1", "account.start_date"));
    p.add_schedule_type(
        ScheduleType::new("month_end", Frequency::MonthEnd, EndType::NoEnd, "1", "account.start_date")
            .with_adjustment(BusinessDayAdjustment::PreviousWorkingDay),
    );
    p.add_scheduled_transaction(
        "accrual", "daily", Timing::EndOfDay, "accrual",
        "round(accountType.credit_interest.get_fee(value_date, 0, max(0, account.balance)) / 365, 10)",
    );
    p.add_scheduled_transaction("capitalise", "month_end", Timing::EndOfDay, "capitalise", "account.accrued");
    p.add_scheduled_transaction("monthly_fee", "month_end", Timing::EndOfDay, "monthly_fee", "5");
    (p, vec![us])
}

#[test]
fn fixture_matches_the_catalog() {
    let (product, calendars) = catalog();
    check_fixture("01-everyday-checking.json", product, calendars);
}

#[test]
fn the_catalog_scenario_holds_on_the_bundled_fixture() -> Result<(), transaction_rules::Error> {
    let rt = runtime("01-everyday-checking.json");
    let mut acc = rt.open_live(OpenParams::new(d(2027, 1, 1)))?;
    // Sun Jan 31 -> Fri Jan 29; Sun Feb 28 -> Fri Feb 26; Mon Memorial Day May 31 -> Fri May 28:
    assert!(!rt.is_schedule_due(&acc, "month_end", d(2027, 1, 31))?);
    assert!(rt.is_schedule_due(&acc, "month_end", d(2027, 1, 29))?);
    assert!(rt.is_schedule_due(&acc, "month_end", d(2027, 2, 26))?);
    assert!(!rt.is_schedule_due(&acc, "month_end", d(2027, 5, 31))?);
    assert!(rt.is_schedule_due(&acc, "month_end", d(2027, 5, 28))?);

    assert_eq!(rt.post(&mut acc, &ExternalTransaction {
        transaction_type: "deposit".into(), amount: dec!(10_000), value_date: d(2027, 1, 1),
    })?, PostOutcome::Posted);
    assert_eq!(rt.take_postings(&mut acc)?.len(), 1);

    // Attach a capped standing order (15th of each month) and waive the February fee.
    let so_sched = AccountRule {
        id: "so-sched".into(),
        effective_from: d(2027, 1, 15),
        effective_to: None,
        recorded_on: d(2027, 1, 1),
        action: RuleAction::Add(RuleBody::Schedule {
            definition: ScheduleType::new("rent", Frequency::Monthly, EndType::NoEnd, "1", "date(2027, 1, 15)"),
            evaluated: None,
        }),
    };
    let so_tx = AccountRule {
        id: "so-tx".into(),
        effective_from: d(2027, 1, 15),
        effective_to: None,
        recorded_on: d(2027, 1, 1),
        action: RuleAction::Add(RuleBody::ScheduledTransaction(ScheduledTransaction {
            name: "rent".into(),
            schedule: "account:rent".into(),
            timing: Timing::StartOfDay,
            transaction_type: "standing_order_out".into(),
            amount_expression: "min(6000, max(0, account.balance))".into(),
        })),
    };
    let feb_waiver = AccountRule {
        id: "waive-feb".into(),
        effective_from: d(2027, 2, 1),
        effective_to: Some(d(2027, 3, 1)),
        recorded_on: d(2027, 1, 1),
        action: RuleAction::Suppress { kind: RuleKind::ScheduledTransaction, name: "monthly_fee".into() },
    };
    rt.apply_changes(&mut acc, &[
        AccountChange::Attach(so_sched),
        AccountChange::Attach(so_tx),
        AccountChange::Attach(feb_waiver),
    ], &[])?;

    rt.advance(&mut acc, d(2027, 3, 1))?;
    // Jan 1..14 (14d @ 10k = 4.20) + Jan 15..29 (15d @ 4k = 1.20) -> Jan 29 cap +5.40, fee -5 -> 4000.40.
    // Jan 30..31 (2d @ 4000.40 = 0.160016) + Feb 1..14 (14d @ 4000.40 = 1.120112) -> Feb 15 SO drains 4000.40 -> Feb 26 cap +1.28.
    assert_eq!(rt.position(&acc, "balance")?, dec!(1.28));
    Ok(())
}
