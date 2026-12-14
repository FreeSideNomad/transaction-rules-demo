//! Catalog product #11: Deferred-Interest Promotional Retail Financing.

use super::{check_fixture, d, runtime};
use rust_decimal_macros::dec;
use transaction_rules::*;

fn catalog() -> (AccountType, Vec<Calendar>) {
    // The catalog's default_calendar("US"): the adapter derives defaults from `is_default`.
    let mut us = Calendar::new("US", true);
    us.add("Independence Day (Observed)", d(2027, 7, 5)); // Sun Jul 4 + Mon Jul 5 -> Tue Jul 6
    us.add("New Year's Day", d(2028, 1, 1)); // Sat Jan 1 + Sun Jan 2 -> Mon Jan 3

    let mut p = AccountType::new("deferred_interest_promo");
    for pos in ["principal", "deferred_interest", "interest_charged", "interest_waived"] {
        p.add_position_type(pos);
    }
    p.add_property_type("purchase_amount");
    p.add_date_type("promo_end");
    p.add_date_type("maturity");
    p.add_rate_type("promo_apr").add_tier(d(2027, 1, 1), rust_decimal::Decimal::MAX, dec!(0.219)); // 0.06%/day

    p.add_transaction_type("purchase", false).credit("principal");
    p.add_transaction_type("accrual", true).credit("deferred_interest");
    p.add_transaction_type("cap_deferred", false)
        .credit("principal").credit("interest_charged").debit("deferred_interest");
    p.add_transaction_type("waive_deferred", false)
        .credit("interest_waived").debit("deferred_interest");
    p.add_transaction_type("repay", false).debit("principal");

    p.add_schedule_type(ScheduleType::new("init", Frequency::Daily, EndType::EndDate, "1", "account.start_date")
        .with_end_date("account.start_date"));
    p.add_schedule_type(ScheduleType::new("daily", Frequency::Daily, EndType::NoEnd, "1", "account.start_date"));
    p.add_schedule_type(ScheduleType::new("promo_check", Frequency::Daily, EndType::EndDate, "1", "account.promo_end")
        .with_end_date("account.promo_end")
        .with_adjustment(BusinessDayAdjustment::NextWorkingDay));
    p.add_schedule_type(ScheduleType::new("monthly", Frequency::Monthly, EndType::EndDate, "1", "account.start_date + months(1)")
        .with_end_date("account.maturity")
        .with_adjustment(BusinessDayAdjustment::NextWorkingDay));

    p.add_scheduled_transaction("purchase", "init", Timing::StartOfDay, "purchase", "account.purchase_amount");
    p.add_scheduled_transaction("accrual", "daily", Timing::EndOfDay, "accrual",
        "max(0, account.principal) * accountType.promo_apr.get_rate(value_date, account.principal) / 365");
    p.add_scheduled_transaction("cap_def", "promo_check", Timing::EndOfDay, "cap_deferred",
        "account.principal > 0 ? account.deferred_interest : 0");
    p.add_scheduled_transaction("waive_def", "promo_check", Timing::EndOfDay, "waive_deferred",
        "account.principal <= 0 ? account.deferred_interest : 0");
    p.add_scheduled_transaction("post_promo_cap", "monthly", Timing::EndOfDay, "cap_deferred",
        "value_date > account.promo_end ? account.deferred_interest : 0");
    p.add_instalment_type(InstalmentType {
        timing: Timing::StartOfDay,
        schedule: "monthly".into(),
        transaction_type: "repay".into(),
        solve_for_zero_position: "principal".into(),
        solve_for_date: "maturity".into(),
    });
    (p, vec![us])
}

#[test]
fn fixture_matches_the_catalog() {
    let (product, calendars) = catalog();
    check_fixture("11-deferred-interest-financing.json", product, calendars);
}

#[test]
fn the_catalog_scenario_holds_on_the_bundled_fixture() -> Result<(), transaction_rules::Error> {
    let rt = runtime("11-deferred-interest-financing.json");
    let promo_dates = [d(2027, 2, 1), d(2027, 3, 1), d(2027, 4, 1), d(2027, 5, 3), d(2027, 6, 1), d(2027, 7, 1)];

    // Scenario A: Paid in full across first 6 months; promo_end Sun Jul 4 shifts past Jul 5 observed holiday to Tue Jul 6 -> waived!
    let mut acc_waived = rt.open(
        OpenParams::new(d(2027, 1, 1))
            .with_property("purchase_amount", dec!(1200))
            .with_date("promo_end", d(2027, 7, 4))
            .with_date("maturity", d(2028, 1, 1)),
    )?;
    assert!(rt.is_schedule_due(&acc_waived, "promo_check", d(2027, 7, 6))?);
    for dt in promo_dates {
        rt.fix_instalment(&mut acc_waived, dt, dec!(200))?;
    }
    rt.forecast(&mut acc_waived, d(2027, 7, 7))?;
    assert_eq!(rt.position(&acc_waived, "principal")?, dec!(0));
    assert_eq!(rt.position(&acc_waived, "interest_charged")?, dec!(0));
    assert!(rt.position(&acc_waived, "interest_waived")? > dec!(70));

    // Scenario B: $100/mo promo payments leave $600 on Jul 6 promo_check -> capitalises, then solve from Mon Aug 2 (Sun Aug 1)!
    let mut acc_cap = rt.open(
        OpenParams::new(d(2027, 1, 1))
            .with_property("purchase_amount", dec!(1200))
            .with_date("promo_end", d(2027, 7, 4))
            .with_date("maturity", d(2028, 1, 1)),
    )?;
    for dt in promo_dates {
        rt.fix_instalment(&mut acc_cap, dt, dec!(100))?;
    }
    let solved = rt.calculate_payment_from(&mut acc_cap, d(2027, 8, 2), true)?;
    assert!(solved.payment > dec!(120)); // repays remaining $600 + capitalised deferred interest + post-promo interest
    let cutoff = rt.payment_cutoff(&acc_cap)?.unwrap();
    assert_eq!(cutoff, d(2028, 1, 3)); // Sat New Year's Day 2028-01-01 -> Mon 2028-01-03
    rt.forecast(&mut acc_cap, cutoff)?;
    assert_eq!(rt.position(&acc_cap, "principal")?, dec!(0));
    assert!(rt.position(&acc_cap, "interest_charged")? > dec!(100));
    Ok(())
}
