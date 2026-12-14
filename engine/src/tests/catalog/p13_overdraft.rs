//! Catalog product #13: Overdraft Facility with Credit Limit Constraint & Tiered Usage Fee.

use super::{check_fixture, d, runtime};
use rust_decimal_macros::dec;
use transaction_rules::*;

fn catalog() -> (AccountType, Vec<Calendar>) {
    let mut gb = Calendar::new("GB", false);
    gb.add("Spring Bank Holiday", d(2027, 5, 31)); // Mon month-end UK bank holiday

    let mut p = AccountType::new("overdraft_facility");
    for pos in ["balance", "debit_interest", "fees"] {
        p.add_position_type(pos);
    }
    p.add_property_type("overdraft_limit");
    p.add_rate_type("overdraft_apr").add_tier(d(2027, 1, 1), dec!(1_000_000), dec!(0.146));
    let ufee = p.add_rate_type("usage_fee");
    ufee.add_tier(d(2027, 1, 1), dec!(500), dec!(0));
    ufee.add_tier(d(2027, 1, 1), dec!(50_000), dec!(0.01));

    p.add_transaction_type("deposit", false).credit("balance");
    p.add_transaction_type("withdrawal", false).debit("balance");
    p.add_transaction_type("od_interest", true).credit("debit_interest");
    p.add_transaction_type("cap_od_interest", false).debit("balance").debit("debit_interest").frozen();
    p.add_transaction_type("draw_fee", false).debit("balance").credit("fees");
    p.add_constraint("within_limit", "account.balance >= -account.overdraft_limit", "overdraft_limit_exceeded");

    p.add_schedule_type(ScheduleType::new("daily", Frequency::Daily, EndType::NoEnd, "1", "account.start_date"));
    p.add_schedule_type(
        ScheduleType::new("month_end", Frequency::MonthEnd, EndType::NoEnd, "1", "account.start_date")
            .with_adjustment(BusinessDayAdjustment::PreviousWorkingDay)
            .with_calendar("GB"),
    );
    p.add_scheduled_transaction(
        "od_accrual", "daily", Timing::EndOfDay, "od_interest",
        "max(0, -account.balance) * accountType.overdraft_apr.get_rate(value_date, max(0, -account.balance)) / 365",
    );
    p.add_scheduled_transaction("cap_od", "month_end", Timing::EndOfDay, "cap_od_interest", "account.debit_interest");
    p.add_trigger_transaction(
        "usage_fee_trig", "withdrawal", "draw_fee",
        "accountType.usage_fee.get_fee(value_date, 0, transaction.amount)",
    );
    (p, vec![gb])
}

#[test]
fn fixture_matches_the_catalog() {
    let (product, calendars) = catalog();
    check_fixture("13-overdraft.json", product, calendars);
}

#[test]
fn the_catalog_scenario_holds_on_the_bundled_fixture() -> Result<(), transaction_rules::Error> {
    let rt = runtime("13-overdraft.json");
    let mut acc = rt.open_live(
        OpenParams::new(d(2027, 1, 1))
            .with_property("overdraft_limit", PropertyValue::dated([(d(2027, 1, 1), dec!(1000))])),
    )?;
    assert!(rt.is_schedule_due(&acc, "month_end", d(2027, 1, 29))?); // Sun Jan 31 -> Fri Jan 29
    assert!(rt.is_schedule_due(&acc, "month_end", d(2027, 5, 28))?); // Spring Bank Holiday May 31 -> Fri May 28

    // Withdrawing 1000 triggers a $5 draw fee (1% above $500), which pushes balance to -1005 -> rejected!
    assert!(matches!(
        rt.post(&mut acc, &ExternalTransaction {
            transaction_type: "withdrawal".into(), amount: dec!(1000), value_date: d(2027, 1, 1),
        })?,
        PostOutcome::Rejected { ref reason, .. } if reason == "overdraft_limit_exceeded"
    ));

    // Temporary limit increase to 2,000 allows the withdrawal + $5 fee (balance -1005).
    rt.apply_changes(&mut acc, &[AccountChange::Property {
        name: "overdraft_limit".into(), from: d(2027, 1, 1), value: dec!(2000),
    }], &[])?;
    assert_eq!(rt.post(&mut acc, &ExternalTransaction {
        transaction_type: "withdrawal".into(), amount: dec!(1000), value_date: d(2027, 1, 1),
    })?, PostOutcome::Posted);
    assert_eq!(rt.position(&acc, "balance")?, dec!(-1005));
    assert_eq!(rt.position(&acc, "fees")?, dec!(5));
    rt.advance(&mut acc, d(2027, 1, 11))?; // 10 days * 1005 * 0.146 / 365 = 4.02
    assert_eq!(rt.position(&acc, "debit_interest")?, dec!(4.02));
    rt.advance(&mut acc, d(2027, 1, 30))?; // Fri Jan 29 EOD settles 29d * 0.402 = 11.658 -> 11.66
    assert_eq!(rt.position(&acc, "balance")?, dec!(-1016.66));
    Ok(())
}
