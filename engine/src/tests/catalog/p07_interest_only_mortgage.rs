//! Catalog product #7: Interest-Only-Then-Amortising Mortgage.

use super::{check_fixture, d, runtime};
use rust_decimal_macros::dec;
use transaction_rules::*;

fn catalog() -> (AccountType, Vec<Calendar>) {
    let mut ca = Calendar::new("CA", false); // registered only: the schedules name it with_calendar("CA")
    ca.add("Family Day", d(2025, 2, 17)); // Mon holiday; Sat Feb 15, 2025 -> Tue Feb 18
    ca.add("Family Day", d(2026, 2, 16)); // Mon holiday; Sun Feb 15, 2026 -> Tue Feb 17

    let mut p = AccountType::new("io_then_amort_mortgage");
    for pos in ["principal", "accrued", "io_paid", "interest_capitalized"] {
        p.add_position_type(pos);
    }
    p.add_property_type("advance");
    p.add_date_type("io_end");
    p.add_date_type("end_date");
    p.add_rate_type("interest").add_tier(d(2020, 1, 1), rust_decimal::Decimal::MAX, dec!(0.05));

    p.add_transaction_type("advance", false).credit("principal");
    p.add_transaction_type("accrual", true).credit("accrued");
    p.add_transaction_type("io_payout", false).debit("accrued").credit("io_paid");
    p.add_transaction_type("cap", false).credit("interest_capitalized").debit("accrued").credit("principal");
    p.add_transaction_type("redemption", false).debit("principal");

    p.add_schedule_type(ScheduleType::new("advance", Frequency::Daily, EndType::EndDate, "1", "account.start_date")
        .with_end_date("account.start_date"));
    p.add_schedule_type(ScheduleType::new("daily", Frequency::Daily, EndType::NoEnd, "1", "account.start_date"));
    p.add_schedule_type(ScheduleType::new("io_sched", Frequency::Monthly, EndType::EndDate, "1", "account.start_date + months(1)")
        .with_end_date("account.io_end")
        .with_adjustment(BusinessDayAdjustment::NextWorkingDay)
        .with_calendar("CA"));
    p.add_schedule_type(ScheduleType::new("amort_sched", Frequency::Monthly, EndType::EndDate, "1", "account.io_end + months(1)")
        .with_end_date("account.end_date")
        .with_adjustment(BusinessDayAdjustment::NextWorkingDay)
        .with_calendar("CA"));
    p.add_schedule_type(ScheduleType::new("redemption", Frequency::Monthly, EndType::EndDate, "1", "account.start_date + months(1)")
        .with_end_date("account.end_date")
        .with_adjustment(BusinessDayAdjustment::NextWorkingDay)
        .with_calendar("CA"));

    p.add_scheduled_transaction("advance", "advance", Timing::StartOfDay, "advance", "account.advance");
    p.add_scheduled_transaction("accrual", "daily", Timing::EndOfDay, "accrual",
        "account.principal * accountType.interest.get_rate(value_date, account.principal) / 365");
    p.add_scheduled_transaction("io_payout", "io_sched", Timing::EndOfDay, "io_payout", "account.accrued");
    p.add_scheduled_transaction("cap", "amort_sched", Timing::EndOfDay, "cap", "account.accrued");
    p.add_instalment_type(InstalmentType {
        timing: Timing::StartOfDay,
        schedule: "redemption".into(),
        transaction_type: "redemption".into(),
        solve_for_zero_position: "principal".into(),
        solve_for_date: "end_date".into(),
    });

    (p, vec![ca])
}

#[test]
fn fixture_matches_the_catalog() {
    let (product, calendars) = catalog();
    check_fixture("07-interest-only-mortgage.json", product, calendars);
}

#[test]
fn the_catalog_scenario_holds_on_the_bundled_fixture() -> Result<(), transaction_rules::Error> {
    let rt = runtime("07-interest-only-mortgage.json");
    let io_suppress = AccountRule {
        id: "io-phase".into(),
        effective_from: d(2025, 1, 15),
        effective_to: Some(d(2026, 1, 16)),
        recorded_on: d(2025, 1, 15),
        action: RuleAction::Suppress { kind: RuleKind::Schedule, name: "redemption".into() },
    };
    let mut acc = rt.open(
        OpenParams::new(d(2025, 1, 15))
            .with_property("advance", dec!(300_000))
            .with_date("io_end", d(2026, 1, 15))
            .with_date("end_date", d(2035, 1, 15))
            .with_rule(io_suppress),
    )?;

    // First IO billing shifts Sat Feb 15 + Family Day Feb 17 -> Tue Feb 18;
    // First amortising slot shifts Sun Feb 15, 2026 + Family Day Feb 16 -> Tue Feb 17:
    assert!(rt.is_schedule_due(&acc, "io_sched", d(2025, 2, 18))?);
    let solved = rt.calculate_payment_from(&mut acc, d(2026, 2, 17), true)?;
    assert_eq!(rt.instalments(&acc).len(), 108); // 9 years * 12 amortising slots
    assert_eq!(rt.instalments(&acc)[0].0, d(2026, 2, 17));
    assert!(solved.payment > dec!(3000));

    // At the end of the 1-year IO phase, principal is still untouched at 300,000:
    rt.forecast(&mut acc, d(2026, 1, 16))?;
    assert_eq!(rt.position(&acc, "principal")?, dec!(300_000));
    assert!(rt.position(&acc, "io_paid")? > dec!(14_000));

    // At final maturity, principal reaches exact zero:
    rt.forecast(&mut acc, d(2035, 1, 15))?;
    assert_eq!(rt.position(&acc, "principal")?, dec!(0));
    Ok(())
}
