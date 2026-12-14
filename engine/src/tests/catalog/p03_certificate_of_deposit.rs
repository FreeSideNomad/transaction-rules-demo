//! Catalog product #3: Term Deposit / Certificate of Deposit with early withdrawal penalty and rollover.

use super::{check_fixture, d, runtime};
use rust_decimal_macros::dec;
use transaction_rules::*;

fn catalog() -> (AccountType, Vec<Calendar>) {
    let mut us = Calendar::new("US", false);
    us.add("MLK Day", d(2027, 1, 18)); // Monday holiday; Jan 16 is Saturday, Jan 17 is Sunday

    let mut p = AccountType::new("term_deposit_cd");
    for pos in ["principal", "accrued", "payouts", "penalties"] {
        p.add_position_type(pos);
    }
    p.add_date_type("maturity");
    p.add_rate_type("cd_rate").add_tier(d(2027, 1, 1), dec!(10_000_000), dec!(0.0365));
    p.add_rate_type("early_penalty").add_tier(d(2027, 1, 1), dec!(10_000_000), dec!(0.02));

    p.add_transaction_type("fund", false).credit("principal");
    p.add_transaction_type("early_withdrawal", false).debit("principal")
        .validate("value_date < account.maturity", "use_maturity_payout")
        .validate("transaction.amount <= account.principal", "exceeds_principal");
    p.add_transaction_type("penalty", false).debit("principal").credit("penalties");
    p.add_transaction_type("accrual", true).credit("accrued");
    p.add_transaction_type("maturity_principal", false).credit("payouts").debit("principal");
    p.add_transaction_type("maturity_interest", false).credit("payouts").debit("accrued");

    p.add_schedule_type(ScheduleType::new("daily", Frequency::Daily, EndType::NoEnd, "1", "account.start_date"));
    p.add_schedule_type(
        ScheduleType::new("maturity_sched", Frequency::Daily, EndType::EndDate, "1", "account.maturity")
            .with_end_date("account.maturity")
            .with_adjustment(BusinessDayAdjustment::NextWorkingDay)
            .with_calendar("US"),
    );

    p.add_scheduled_transaction(
        "accrual", "daily", Timing::StartOfDay, "accrual",
        "account.principal * accountType.cd_rate.get_rate(value_date, account.principal) / 365",
    );
    p.add_scheduled_transaction(
        "maturity_principal", "maturity_sched", Timing::EndOfDay, "maturity_principal",
        "account.principal",
    );
    p.add_scheduled_transaction(
        "maturity_interest", "maturity_sched", Timing::EndOfDay, "maturity_interest",
        "round(account.accrued, 2)",
    );
    p.add_trigger_transaction(
        "early_pen", "early_withdrawal", "penalty",
        "accountType.early_penalty.get_fee(value_date, 0, transaction.amount)",
    );
    (p, vec![us])
}

#[test]
fn fixture_matches_the_catalog() {
    let (product, calendars) = catalog();
    check_fixture("03-certificate-of-deposit.json", product, calendars);
}

#[test]
fn the_catalog_scenario_holds_on_the_bundled_fixture() -> Result<(), transaction_rules::Error> {
    let rt = runtime("03-certificate-of-deposit.json");
    let mut acc = rt.open_live(
        OpenParams::new(d(2027, 1, 1)).with_date("maturity", d(2027, 1, 11)),
    )?;
    rt.post(&mut acc, &ExternalTransaction {
        transaction_type: "fund".into(), amount: dec!(10_000), value_date: d(2027, 1, 1),
    })?;
    rt.advance(&mut acc, d(2027, 1, 6))?;
    // Take 1,000 early on Jan 6 -> 2% penalty (20) reduces principal from 9,000 to 8,980.
    assert_eq!(rt.post(&mut acc, &ExternalTransaction {
        transaction_type: "early_withdrawal".into(), amount: dec!(1000), value_date: d(2027, 1, 6),
    })?, PostOutcome::Posted);
    assert_eq!(rt.position(&acc, "penalties")?, dec!(20));
    assert_eq!(rt.position(&acc, "principal")?, dec!(8980));
    rt.take_postings(&mut acc)?;

    // Rollover maturity from Jan 11 to Saturday Jan 16 -> skips weekend + Mon MLK Day, settling Tue Jan 19 EOD.
    rt.apply_changes(&mut acc, &[AccountChange::Date {
        name: "maturity".into(), from: d(2027, 1, 6), value: d(2027, 1, 16),
    }], &[])?;
    assert!(!rt.is_schedule_due(&acc, "maturity_sched", d(2027, 1, 16))?);
    assert!(!rt.is_schedule_due(&acc, "maturity_sched", d(2027, 1, 18))?);
    assert!(rt.is_schedule_due(&acc, "maturity_sched", d(2027, 1, 19))?);

    rt.advance(&mut acc, d(2027, 1, 12))?;
    assert_eq!(rt.position(&acc, "payouts")?, dec!(0)); // not paid on old maturity Jan 11

    rt.advance(&mut acc, d(2027, 1, 20))?;
    // Jan 2..6 (5d @ 10k = 5.00) + Jan 7..19 (13d @ 8980 = 11.674) = 16.67 rounded + 8980 principal -> 8996.67.
    assert_eq!(rt.position(&acc, "payouts")?, dec!(8996.67));
    assert_eq!(rt.position(&acc, "principal")?, dec!(0));
    Ok(())
}
