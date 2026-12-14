//! Catalog product #17: Interest-Bearing Escrow / Trust Account with Joint Holiday Calendar.

use super::{check_fixture, d, fixture};
use rust_decimal_macros::dec;
use std::sync::Arc;
use transaction_rules::*;

fn catalog() -> (AccountType, Vec<Calendar>) {

    let mut us = Calendar::new("US", false);
    us.add("Memorial Day", d(2027, 5, 31)); // Monday holiday; May 29 is Saturday, May 30 is Sunday
    let mut ca = Calendar::new("CA", false);
    ca.add("Victoria Day", d(2027, 5, 24)); // Canadian Monday holiday

    let mut p = AccountType::new("escrow_trust");
    for pos in ["escrow_balance", "accrued", "disbursed", "custody_fees"] {
        p.add_position_type(pos);
    }
    p.add_date_type("release_date");
    p.add_rate_type("escrow_yield").add_tier(d(2027, 1, 1), dec!(100_000_000), dec!(0.0365));

    p.add_transaction_type("deposit", false).credit("escrow_balance");
    p.add_transaction_type("accrual", true).credit("accrued");
    p.add_transaction_type("capitalise", false).credit("escrow_balance").debit("accrued").frozen();
    p.add_transaction_type("custody_fee", false).debit("escrow_balance").credit("custody_fees").frozen();
    p.add_transaction_type("release", false).debit("escrow_balance").credit("disbursed");

    p.add_schedule_type(ScheduleType::new("daily", Frequency::Daily, EndType::NoEnd, "1", "account.start_date"));
    p.add_schedule_type(ScheduleType::new("month_end", Frequency::MonthEnd, EndType::NoEnd, "1", "account.start_date"));
    p.add_schedule_type(
        ScheduleType::new("release", Frequency::Daily, EndType::EndDate, "1", "account.release_date")
            .with_end_date("account.release_date")
            .with_adjustment(BusinessDayAdjustment::NextWorkingDay)
            .with_calendars(["US", "CA"]),
    );

    p.add_scheduled_transaction(
        "accrual", "daily", Timing::EndOfDay, "accrual",
        "account.escrow_balance * accountType.escrow_yield.get_rate(value_date, account.escrow_balance) / 365",
    );
    p.add_scheduled_transaction("capitalise", "month_end", Timing::EndOfDay, "capitalise", "account.accrued");
    p.add_scheduled_transaction("custody_fee", "month_end", Timing::EndOfDay, "custody_fee", "25");
    p.add_scheduled_transaction("release", "release", Timing::StartOfDay, "release", "account.escrow_balance");

    (p, vec![us, ca])
}

#[test]
fn fixture_matches_the_catalog() {
    let (product, calendars) = catalog();
    check_fixture("17-escrow.json", product, calendars);
}

#[test]
fn the_catalog_scenario_holds_on_the_bundled_fixture() -> Result<(), transaction_rules::Error> {
    // The catalog's `joint_cal` formula namespace is registered by the catalog's test only; it is
    // not part of the product. Build the runtime from the fixture's calendars plus that namespace.
    let (p, calendars) = crate::accounts::configuration_parts(&fixture("17-escrow.json")).unwrap();
    let (us, ca) = (calendars[0].clone(), calendars[1].clone());
    let joint_calc = Arc::new(CalendarIndex::from_calculators(vec![Arc::new(us.clone()), Arc::new(ca.clone())]).unwrap());
    let rt = AccountTypeRuntime::builder(p)
        .calendar(us)
        .calendar(ca)
        .namespace(calendar_namespace("joint_cal", joint_calc))
        .build()?;

    // Target release is Saturday 2027-05-29 -> weekend + US Memorial Day pushes disbursement to Tuesday 2027-06-01 (StartOfDay).
    let mut acc = rt.open_live(OpenParams::new(d(2027, 5, 1)).with_date("release_date", d(2027, 5, 29)))?;
    assert_eq!(
        rt.evaluate(&acc, "joint_cal.next_business_day(date(2027, 5, 22))", d(2027, 5, 1))?,
        Value::Date(d(2027, 5, 25)) // Sat May 22 + Sun May 23 + Canadian Victoria Day May 24 -> Tue May 25
    );
    assert!(!rt.is_schedule_due(&acc, "release", d(2027, 5, 29))?);
    assert!(!rt.is_schedule_due(&acc, "release", d(2027, 5, 31))?);
    assert!(rt.is_schedule_due(&acc, "release", d(2027, 6, 1))?);

    rt.post(&mut acc, &ExternalTransaction {
        transaction_type: "deposit".into(), amount: dec!(100_000), value_date: d(2027, 5, 1),
    })?;
    rt.advance(&mut acc, d(2027, 5, 31))?;
    assert_eq!(rt.position(&acc, "escrow_balance")?, dec!(100_000));

    // Advancing to 2027-06-01 runs May 31 EOD (+310 interest, -25 fee) and June 1 StartOfDay release (100,285).
    rt.advance(&mut acc, d(2027, 6, 1))?;
    assert_eq!(rt.position(&acc, "custody_fees")?, dec!(25));
    assert_eq!(rt.position(&acc, "escrow_balance")?, dec!(0));
    assert_eq!(rt.position(&acc, "disbursed")?, dec!(100_285));
    Ok(())
}
