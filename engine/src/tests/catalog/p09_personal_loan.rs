//! Catalog product #9: Personal Instalment Loan with Origination Fee & Payment Holiday.

use super::{check_fixture, d, runtime};
use rust_decimal_macros::dec;
use transaction_rules::*;

fn catalog() -> (AccountType, Vec<Calendar>) {
    // The catalog makes "US" a runtime default (`default_calendar("US")`); the adapter derives
    // defaults from `is_default`.
    let mut us = Calendar::new("US", true);
    us.add("MLK Day", d(2028, 1, 17)); // Mon holiday; Sat Jan 15, 2028 maturity -> Tue Jan 18

    let mut p = AccountType::new("personal_loan");
    for pos in ["principal", "accrued", "origination_fees"] {
        p.add_position_type(pos);
    }
    p.add_property_type("advance");
    p.add_property_type("fee_rate");
    p.add_date_type("maturity");
    p.add_rate_type("interest")
        .add_tier(d(2020, 1, 1), rust_decimal::Decimal::MAX, dec!(0.09));

    p.add_transaction_type("disburse", false).credit("principal");
    p.add_transaction_type("origination_fee", false)
        .credit("principal")
        .credit("origination_fees");
    p.add_transaction_type("accrual", true).credit("accrued");
    p.add_transaction_type("cap", false)
        .credit("principal")
        .debit("accrued");
    p.add_transaction_type("repay", false).debit("principal");

    p.add_schedule_type(
        ScheduleType::new("init", Frequency::Daily, EndType::EndDate, "1", "account.start_date")
            .with_end_date("account.start_date"),
    );
    p.add_schedule_type(ScheduleType::new(
        "daily",
        Frequency::Daily,
        EndType::NoEnd,
        "1",
        "account.start_date",
    ));
    p.add_schedule_type(
        ScheduleType::new(
            "repay",
            Frequency::Monthly,
            EndType::EndDate,
            "1",
            "account.start_date + months(1)",
        )
        .with_end_date("account.maturity")
        .with_adjustment(BusinessDayAdjustment::NextWorkingDay),
    );

    p.add_scheduled_transaction("disburse", "init", Timing::StartOfDay, "disburse", "account.advance");
    p.add_scheduled_transaction(
        "accrual",
        "daily",
        Timing::EndOfDay,
        "accrual",
        "account.principal * accountType.interest.get_rate(value_date, account.principal) / 365",
    );
    p.add_scheduled_transaction("cap", "repay", Timing::EndOfDay, "cap", "account.accrued");
    p.add_trigger_transaction(
        "orig_fee",
        "disburse",
        "origination_fee",
        "transaction.amount * account.fee_rate",
    );
    p.add_instalment_type(InstalmentType {
        timing: Timing::EndOfDay,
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
    check_fixture("09-personal-loan.json", product, calendars);
}

#[test]
fn the_catalog_scenario_holds_on_the_bundled_fixture() -> Result<(), transaction_rules::Error> {
    let rt = runtime("09-personal-loan.json");
    let mut acc = rt.open(
        OpenParams::new(d(2027, 1, 15))
            .with_property("advance", dec!(10_000))
            .with_property("fee_rate", dec!(0.03))
            .with_date("maturity", d(2028, 1, 15)), // Saturday -> shifts past Sun + Mon MLK Day to Tue Jan 18
    )?;
    let base = rt.calculate_payment(&mut acc, true)?;
    assert_eq!(base.balance, dec!(0));
    let cutoff = rt.payment_cutoff(&acc)?.unwrap();
    assert_eq!(cutoff, d(2028, 1, 18));

    // Grant a 2-month payment holiday (Apr & May 2027) -> remaining 10 slots re-solve higher.
    let holiday = AccountRule {
        id: "hol-2m".into(),
        effective_from: d(2027, 4, 15),
        effective_to: Some(d(2027, 6, 15)),
        recorded_on: d(2027, 3, 20),
        action: RuleAction::Suppress { kind: RuleKind::Schedule, name: "repay".into() },
    };
    let after = rt.apply_changes(&mut acc, &[AccountChange::Attach(holiday)], &[])?.solved.unwrap();
    assert!(after.payment > base.payment);
    assert_eq!(rt.instalments(&acc).len(), 10);
    // apply_changes re-solves with adjust_last_payment = false; call calculate_payment_from(..., true) for exact zero:
    let exact = rt.calculate_payment_from(&mut acc, d(2027, 4, 15), true)?;
    assert_eq!(exact.balance, dec!(0));
    // Public forecast stops at start of `to`; advance 1 day past adjusted EOD cutoff (Tue Jan 18) to observe closing 0:
    rt.forecast(&mut acc, cutoff.tomorrow().unwrap())?;
    assert_eq!(rt.position(&acc, "principal")?, dec!(0));
    assert_eq!(rt.position(&acc, "origination_fees")?, dec!(300.00));
    Ok(())
}
