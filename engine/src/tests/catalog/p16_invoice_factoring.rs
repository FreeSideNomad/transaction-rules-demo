//! Catalog product #16: Trade Finance / Invoice Factoring Advance.

use super::{check_fixture, d, runtime};
use rust_decimal_macros::dec;
use transaction_rules::*;

fn catalog() -> (AccountType, Vec<Calendar>) {
    // Both calendars are only registered in the catalog (false): the schedule names them.
    let mut us = Calendar::new("US", false);
    us.add("Presidents' Day", d(2027, 2, 15)); // Mon holiday
    let il = Calendar::new("IL", false).with_weekends(WeekendMask::FRIDAY_SATURDAY); // Sun..Thu workweek

    let mut p = AccountType::new("invoice_factoring");
    for pos in ["advance", "reserve", "reserve_released", "commission_earned", "discount_accrued"] {
        p.add_position_type(pos);
    }
    p.add_property_type("advance_rate");
    p.add_property_type("commission_rate");
    p.add_date_type("settlement_date");
    p.add_rate_type("discount_rate").add_tier(d(2027, 1, 1), dec!(10_000_000), dec!(0.073)); // 0.02%/day

    p.add_transaction_type("fund_invoice", false).credit("advance");
    p.add_transaction_type("hold_reserve", false).credit("reserve");
    p.add_transaction_type("commission", false).debit("reserve").credit("commission_earned");
    p.add_transaction_type("discount_accrual", true).credit("discount_accrued");
    p.add_transaction_type("settle_invoice", false).debit("advance");
    p.add_transaction_type("release_reserve", false).debit("reserve").credit("reserve_released");

    p.add_schedule_type(ScheduleType::new("daily", Frequency::Daily, EndType::NoEnd, "1", "account.start_date"));
    p.add_schedule_type(
        ScheduleType::new("settlement", Frequency::Daily, EndType::EndDate, "1", "account.settlement_date")
            .with_end_date("account.settlement_date")
            .with_adjustment(BusinessDayAdjustment::NextWorkingDay)
            .with_calendars(["US", "IL"]),
    );
    p.add_scheduled_transaction(
        "discount", "daily", Timing::EndOfDay, "discount_accrual",
        "max(0, account.advance) * accountType.discount_rate.get_rate(value_date, account.advance) / 365",
    );
    p.add_scheduled_transaction("release", "settlement", Timing::StartOfDay, "release_reserve", "account.reserve");
    p.add_trigger_transaction(
        "reserve_trig", "fund_invoice", "hold_reserve",
        "transaction.amount * (1 - account.advance_rate) / account.advance_rate",
    );
    p.add_trigger_transaction(
        "comm_trig", "fund_invoice", "commission",
        "(transaction.amount / account.advance_rate) * account.commission_rate",
    );
    (p, vec![us, il])
}

#[test]
fn fixture_matches_the_catalog() {
    let (product, calendars) = catalog();
    check_fixture("16-invoice-factoring.json", product, calendars);
}

#[test]
fn the_catalog_scenario_holds_on_the_bundled_fixture() -> Result<(), transaction_rules::Error> {
    let rt = runtime("16-invoice-factoring.json");
    // Nominal settlement_date is Fri Feb 12 (IL weekend) -> skips Fri IL weekend, Sat, Sun US weekend, and Mon US Presidents' Day -> Tue Feb 16!
    let mut acc = rt.open_live(
        OpenParams::new(d(2027, 2, 1))
            .with_property("advance_rate", dec!(0.80))
            .with_property("commission_rate", dec!(0.015))
            .with_date("settlement_date", d(2027, 2, 12)),
    )?;
    for closed in [d(2027, 2, 12), d(2027, 2, 13), d(2027, 2, 14), d(2027, 2, 15)] {
        assert!(!rt.is_schedule_due(&acc, "settlement", closed)?);
    }
    assert!(rt.is_schedule_due(&acc, "settlement", d(2027, 2, 16))?);

    // Advance 80,000 on a 100,000 invoice -> reserve = 20,000, commission = 1,500 (from reserve -> 18,500 net reserve).
    rt.post(&mut acc, &ExternalTransaction {
        transaction_type: "fund_invoice".into(), amount: dec!(80_000), value_date: d(2027, 2, 1),
    })?;
    assert_eq!(rt.position(&acc, "advance")?, dec!(80_000));
    assert_eq!(rt.position(&acc, "commission_earned")?, dec!(1500));
    assert_eq!(rt.position(&acc, "reserve")?, dec!(18_500));

    rt.advance(&mut acc, d(2027, 2, 11))?; // 10 days * 80,000 * 0.0002 = 160 discount fee
    assert_eq!(rt.position(&acc, "discount_accrued")?, dec!(160));
    rt.post(&mut acc, &ExternalTransaction {
        transaction_type: "settle_invoice".into(), amount: dec!(80_000), value_date: d(2027, 2, 11),
    })?;
    assert_eq!(rt.position(&acc, "advance")?, dec!(0));

    // Advancing to Tue Feb 16 StartOfDay releases the 18,500 net reserve on the first Mon-Thu joint US+IL business day!
    rt.advance(&mut acc, d(2027, 2, 16))?;
    assert_eq!(rt.position(&acc, "reserve")?, dec!(0));
    assert_eq!(rt.position(&acc, "reserve_released")?, dec!(18_500));
    Ok(())
}
