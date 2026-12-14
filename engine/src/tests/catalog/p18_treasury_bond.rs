//! Catalog product #18: Fixed-Coupon Treasury Bond with Modified Following coupons and maturity rollover.

use super::{check_fixture, d, runtime};
use rust_decimal_macros::dec;
use transaction_rules::*;

fn catalog() -> (AccountType, Vec<Calendar>) {
    let mut us = Calendar::new("US", false);
    us.add("MLK Day", d(2028, 1, 17)); // Monday holiday; Jan 15, 2028 is Saturday
    let mut ca = Calendar::new("CA", false);
    ca.add("Canada Day", d(2027, 7, 1));

    let mut p = AccountType::new("treasury_bond");
    for pos in ["face_value", "accrued_coupon", "coupons_paid", "redemption_paid"] {
        p.add_position_type(pos);
    }
    p.add_property_type("par");
    p.add_property_type("coupon_rate");
    p.add_date_type("maturity");

    p.add_transaction_type("issue", false).credit("face_value");
    p.add_transaction_type("accrual", true).credit("accrued_coupon");
    p.add_transaction_type("coupon_payout", false).credit("coupons_paid");
    p.add_transaction_type("reset_coupon", true).set("accrued_coupon").internal();
    p.add_transaction_type("redeem", false).debit("face_value").credit("redemption_paid");

    p.add_schedule_type(ScheduleType::new("issue", Frequency::Daily, EndType::EndDate, "1", "account.start_date")
        .with_end_date("account.start_date"));
    p.add_schedule_type(ScheduleType::new("daily", Frequency::Daily, EndType::NoEnd, "1", "account.start_date"));
    p.add_schedule_type(
        ScheduleType::new("coupon_dates", Frequency::Monthly, EndType::EndDate, "6", "account.start_date + months(6)")
            .with_end_date("account.maturity")
            .with_adjustment(BusinessDayAdjustment::NextWorkingDayThisMonthOrPrevious),
    );
    p.add_schedule_type(
        ScheduleType::new("maturity", Frequency::Daily, EndType::EndDate, "1", "account.maturity")
            .with_end_date("account.maturity")
            .with_adjustment(BusinessDayAdjustment::NextWorkingDay),
    );

    p.add_scheduled_transaction("issue", "issue", Timing::StartOfDay, "issue", "account.par");
    p.add_scheduled_transaction(
        "accrual", "daily", Timing::StartOfDay, "accrual",
        "account.face_value * account.coupon_rate / 365",
    );
    p.add_scheduled_transaction(
        "coupon", "coupon_dates", Timing::EndOfDay, "coupon_payout",
        "round(account.face_value * account.coupon_rate / 2, 2)",
    );
    p.add_scheduled_transaction("reset_coupon", "coupon_dates", Timing::EndOfDay, "reset_coupon", "0");
    p.add_scheduled_transaction("redeem", "maturity", Timing::EndOfDay, "redeem", "account.face_value");
    (p, vec![us, ca])
}

#[test]
fn fixture_matches_the_catalog() {
    let (product, calendars) = catalog();
    check_fixture("18-treasury-bond.json", product, calendars);
}

#[test]
fn the_catalog_scenario_holds_on_the_bundled_fixture() -> Result<(), transaction_rules::Error> {
    let rt = runtime("18-treasury-bond.json");
    let mut acc = rt.open_live(
        OpenParams::new(d(2027, 1, 15))
            .with_property("par", dec!(100_000))
            .with_property("coupon_rate", dec!(0.05))
            .with_date("maturity", d(2028, 1, 15))
            .with_calendars(["US", "CA"]),
    )?;
    // Secondary-market dirty price after 11 StartOfDay accruals (Jan 15..=25: 11 * 100k * 5% / 365):
    rt.advance(&mut acc, d(2027, 1, 25))?;
    let dirty = rt.evaluate(&acc, "round(account.face_value + account.accrued_coupon, 2)", d(2027, 1, 25))?;
    assert_eq!(dirty, Value::Num(dec!(100150.68)));
    rt.take_postings(&mut acc)?;

    // Rollover / extend bond maturity by 6 months to Sat 2028-07-15 via AccountChange::Date:
    rt.apply_changes(&mut acc, &[AccountChange::Date {
        name: "maturity".into(), from: d(2027, 1, 25), value: d(2028, 7, 15),
    }], &[])?;

    // Coupon 1 pays Thu 2027-07-15; nominal coupon 2 (Sat 2028-01-15) skips Mon MLK Day and pays Tue 2028-01-18.
    assert!(!rt.is_schedule_due(&acc, "coupon_dates", d(2028, 1, 17))?);
    assert!(rt.is_schedule_due(&acc, "coupon_dates", d(2028, 1, 18))?);
    rt.advance(&mut acc, d(2028, 1, 18))?;
    assert_eq!(rt.position(&acc, "coupons_paid")?, dec!(2500.00));
    rt.advance(&mut acc, d(2028, 1, 19))?;
    assert_eq!(rt.position(&acc, "coupons_paid")?, dec!(5000.00));
    assert_eq!(rt.position(&acc, "face_value")?, dec!(100_000));

    // Nominal maturity Sat 2028-07-15 shifts to Mon 2028-07-17 EOD: third coupon + full par redemption -> face_value 0.
    assert!(rt.is_schedule_due(&acc, "maturity", d(2028, 7, 17))?);
    rt.advance(&mut acc, d(2028, 7, 18))?;
    assert_eq!(rt.position(&acc, "coupons_paid")?, dec!(7500.00));
    assert_eq!(rt.position(&acc, "redemption_paid")?, dec!(100_000.00));
    assert_eq!(rt.position(&acc, "face_value")?, dec!(0));
    Ok(())
}
