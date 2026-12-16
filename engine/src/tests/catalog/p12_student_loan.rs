//! Catalog product #12: Student Loan with Grace Period & Capitalised In-School Interest.

use super::{check_fixture, d, runtime};
use rust_decimal_macros::dec;
use transaction_rules::*;

fn catalog() -> (AccountType, Vec<Calendar>) {
    // The catalog makes "US" the runtime default; the adapter derives defaults from `is_default`.
    let us = crate::holidays::calendar("us-federal-reserve", "US", true);

    let mut p = AccountType::new("student_loan");
    for pos in ["principal", "accrued", "capitalised"] {
        p.add_position_type(pos);
    }
    p.add_property_type("advance");
    p.add_date_type("repayment_start");
    p.add_date_type("maturity");
    p.add_rate_type("interest").add_tier(d(2020, 1, 1), rust_decimal::Decimal::MAX, dec!(0.05475)); // 0.015%/day

    p.add_transaction_type("disburse", false).credit("principal");
    p.add_transaction_type("accrual", true).credit("accrued");
    p.add_transaction_type("cap", false).credit("principal").credit("capitalised").debit("accrued");
    p.add_transaction_type("repay", false).debit("principal");

    p.add_schedule_type(ScheduleType::new("init", Frequency::Daily, EndType::EndDate, "1", "account.start_date")
        .with_end_date("account.start_date"));
    p.add_schedule_type(ScheduleType::new("daily", Frequency::Daily, EndType::NoEnd, "1", "account.start_date"));
    p.add_schedule_type(ScheduleType::new("grace_cap", Frequency::Daily, EndType::EndDate, "1", "account.repayment_start")
        .with_end_date("account.repayment_start")
        .with_adjustment(BusinessDayCalculation::NextBusinessDay));
    p.add_schedule_type(ScheduleType::new("repay", Frequency::Monthly, EndType::EndDate, "1", "account.repayment_start + months(1)")
        .with_end_date("account.maturity")
        .with_adjustment(BusinessDayCalculation::NextBusinessDay));

    p.add_scheduled_transaction("disburse", "init", Timing::StartOfDay, "disburse", "account.advance");
    p.add_scheduled_transaction("accrual", "daily", Timing::EndOfDay, "accrual",
        "account.principal * accountType.interest.get_rate(value_date, account.principal) / 365");
    p.add_scheduled_transaction("grace_cap", "grace_cap", Timing::StartOfDay, "cap", "account.accrued");
    p.add_scheduled_transaction("repay_cap", "repay", Timing::EndOfDay, "cap", "account.accrued");
    p.add_instalment_type(InstalmentType {
        timing: Timing::StartOfDay,
        schedule: "repay".into(),
        transaction_type: "repay".into(),
        solve_for_zero_position: "principal".into(),
        solve_for_date: "maturity".into(),
    });

    (p, vec![us])
}

#[test]
fn fixture_matches_the_catalog() {
    let (product, calendars) = catalog();
    check_fixture("12-student-loan.json", product, calendars);
}

#[test]
fn the_catalog_scenario_holds_on_the_bundled_fixture() -> Result<(), transaction_rules::Error> {
    let rt = runtime("12-student-loan.json");
    let mut acc = rt.open(
        OpenParams::new(d(2025, 9, 1))
            .with_property("advance", dec!(20_000))
            .with_date("repayment_start", d(2026, 3, 1)) // Sun -> grace_cap shifts to Mon Mar 2
            .with_date("maturity", d(2029, 9, 1)),       // Sat + Labor Day -> Tue Sep 4
    )?;
    assert!(rt.is_schedule_due(&acc, "grace_cap", d(2026, 3, 2))?);
    let initial = rt.calculate_payment(&mut acc, true)?;
    let cutoff = rt.payment_cutoff(&acc)?.unwrap();
    assert_eq!(cutoff, d(2029, 9, 4)); // Sat Sep 1 + Sun + Mon Labor Day -> Tue

    // Extend grace period by 3 months (effective 2025-12-01) -> grace_cap and repay schedules shift together.
    let ext = rt.apply_changes(&mut acc, &[AccountChange::Date {
        name: "repayment_start".into(), from: d(2025, 12, 1), value: d(2026, 6, 1),
    }], &[])?;
    let extended = ext.solved.unwrap();
    assert!(extended.payment > initial.payment); // more grace interest capitalised, fewer repayment months
    assert_eq!(rt.instalments(&acc)[0].0, d(2026, 7, 1)); // Wed; no holiday moves the first repayment
    rt.calculate_payment_from(&mut acc, d(2025, 12, 1), true)?;
    rt.forecast(&mut acc, cutoff)?;
    assert_eq!(rt.position(&acc, "principal")?, dec!(0));
    Ok(())
}
