//! Catalog product #10: Auto / Equipment Finance Lease with Residual Buyout.

use super::{check_fixture, d, runtime};
use rust_decimal_macros::dec;
use transaction_rules::*;

fn catalog() -> (AccountType, Vec<Calendar>) {
    // DE is only registered: the monthly schedule names it with_calendar("DE").
    let mut de = Calendar::new("DE", false);
    for yr in [2027, 2028, 2029, 2030] {
        de.add("Neujahr", d(yr, 1, 1));
    }
    de.add("Tag der Arbeit", d(2027, 5, 1));

    let mut p = AccountType::new("equipment_lease");
    for pos in ["lease_receivable", "accrued", "fees_billed"] {
        p.add_position_type(pos);
    }
    p.add_property_type("capex");
    p.add_property_type("down_payment");
    p.add_property_type("monthly_admin_fee");
    p.add_date_type("maturity");
    p.add_rate_type("lease_rate").add_tier(d(2020, 1, 1), rust_decimal::Decimal::MAX, dec!(0.06));

    p.add_transaction_type("fund_lease", false).credit("lease_receivable");
    p.add_transaction_type("accrual", true).credit("accrued");
    p.add_transaction_type("cap", false).credit("lease_receivable").debit("accrued");
    p.add_transaction_type("admin_fee", false).credit("lease_receivable").credit("fees_billed");
    p.add_transaction_type("rental", false).debit("lease_receivable");

    p.add_schedule_type(ScheduleType::new("init", Frequency::Daily, EndType::EndDate, "1", "account.start_date")
        .with_end_date("account.start_date"));
    p.add_schedule_type(ScheduleType::new("daily", Frequency::Daily, EndType::NoEnd, "1", "account.start_date"));
    p.add_schedule_type(
        ScheduleType::new("monthly", Frequency::Monthly, EndType::EndDate, "1", "account.start_date + months(1)")
            .with_end_date("account.maturity")
            .with_adjustment(BusinessDayAdjustment::NextWorkingDayThisMonthOrPrevious)
            .with_calendar("DE"),
    );

    p.add_scheduled_transaction("fund", "init", Timing::StartOfDay, "fund_lease", "account.capex - account.down_payment");
    p.add_scheduled_transaction("accrual", "daily", Timing::EndOfDay, "accrual",
        "account.lease_receivable * accountType.lease_rate.get_rate(value_date, account.lease_receivable) / 365");
    p.add_scheduled_transaction("cap", "monthly", Timing::EndOfDay, "cap", "account.accrued");
    p.add_scheduled_transaction("admin_fee", "monthly", Timing::StartOfDay, "admin_fee", "account.monthly_admin_fee");
    p.add_instalment_type(InstalmentType {
        timing: Timing::StartOfDay,
        schedule: "monthly".into(),
        transaction_type: "rental".into(),
        solve_for_zero_position: "lease_receivable".into(),
        solve_for_date: "maturity".into(),
    });

    (p, vec![de])
}

#[test]
fn fixture_matches_the_catalog() {
    let (product, calendars) = catalog();
    check_fixture("10-equipment-lease.json", product, calendars);
}

#[test]
fn the_catalog_scenario_holds_on_the_bundled_fixture() -> Result<(), transaction_rules::Error> {
    let rt = runtime("10-equipment-lease.json");
    let mut acc = rt.open(
        OpenParams::new(d(2027, 1, 1))
            .with_property("capex", dec!(50_000))
            .with_property("down_payment", dec!(5_000))
            .with_property("monthly_admin_fee", dec!(15))
            .with_date("maturity", d(2030, 1, 1)), // Tue Neujahr -> shifts to Wed 2030-01-02
    )?;
    // Sat Tag der Arbeit 2027-05-01 -> Mon May 3; Tue Neujahr 2030-01-01 -> Wed Jan 2:
    assert!(rt.is_schedule_due(&acc, "monthly", d(2027, 5, 3))?);
    let cutoff = rt.payment_cutoff(&acc)?.unwrap();
    assert_eq!(cutoff, d(2030, 1, 2));

    // Fix 15,000 residual buyout on adjusted maturity Wed 2030-01-02; solve 35 monthly lease rentals.
    rt.fix_instalment(&mut acc, d(2030, 1, 2), dec!(15_000))?;
    let solved = rt.calculate_payment(&mut acc, true)?;
    assert_eq!(solved.last_payment, dec!(15_000));
    assert!(solved.payment > dec!(1000) && solved.payment < dec!(1150));

    rt.forecast(&mut acc, cutoff)?;
    assert_eq!(rt.position(&acc, "lease_receivable")?, dec!(0));
    assert_eq!(rt.position(&acc, "fees_billed")?, dec!(540)); // 36 StartOfDay fees (Feb 2027..Jan 2030 inclusive)
    Ok(())
}
