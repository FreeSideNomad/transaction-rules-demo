//! Catalog product #20: Treasury Target-Balance Sweeping Account.

use super::{check_fixture, d, runtime};
use rust_decimal_macros::dec;
use transaction_rules::*;

fn catalog() -> (AccountType, Vec<Calendar>) {
    // The catalog's default_calendars(["US", "DE"]): the adapter derives defaults from is_default.
    // Fri 2027-01-01 is New Year's Day (US) and Neujahr (DE): both calendars close that day.
    let us = crate::holidays::calendar("us-federal-reserve", "US", true);
    let de = crate::holidays::calendar("de-national", "DE", true);

    let mut p = AccountType::new("treasury_zba_sweep");
    for pos in ["operating", "sweep_reserve", "accrued"] {
        p.add_position_type(pos);
    }
    p.add_property_type("target_balance");
    p.add_rate_type("reserve_yield").add_tier(d(2026, 1, 1), dec!(100_000_000), dec!(0.0365));

    p.add_transaction_type("cash_in", false).credit("operating");
    p.add_transaction_type("cash_out", false).debit("operating");
    p.add_transaction_type("sweep_out", false).debit("operating").credit("sweep_reserve");
    p.add_transaction_type("sweep_in", false).debit("sweep_reserve").credit("operating");
    p.add_transaction_type("accrual", true).credit("accrued");

    p.add_schedule_type(ScheduleType::new("daily", Frequency::Daily, EndType::NoEnd, "1", "account.start_date"));
    p.add_schedule_type(
        ScheduleType::new("business_day", Frequency::Daily, EndType::NoEnd, "1", "account.start_date")
            .with_adjustment(BusinessDayCalculation::NextBusinessDay),
    );
    p.add_scheduled_transaction(
        "sweep_excess", "business_day", Timing::EndOfDay, "sweep_out",
        "max(0, account.operating - account.target_balance)",
    );
    p.add_scheduled_transaction(
        "pull_shortfall", "business_day", Timing::EndOfDay, "sweep_in",
        "min(account.sweep_reserve, max(0, account.target_balance - account.operating))",
    );
    p.add_scheduled_transaction(
        "accrual", "daily", Timing::EndOfDay, "accrual",
        "account.sweep_reserve * accountType.reserve_yield.get_rate(value_date, account.sweep_reserve) / 365",
    );
    (p, vec![us, de])
}

#[test]
fn fixture_matches_the_catalog() {
    let (product, calendars) = catalog();
    check_fixture("20-treasury-sweep.json", product, calendars);
}

#[test]
fn the_catalog_scenario_holds_on_the_bundled_fixture() -> Result<(), transaction_rules::Error> {
    let rt = runtime("20-treasury-sweep.json");
    let bonus_tbl = AccountRule {
        id: "bonus-tbl".into(),
        effective_from: d(2027, 1, 1),
        effective_to: None,
        recorded_on: d(2027, 1, 1),
        action: RuleAction::Add(RuleBody::Rate {
            name: "sweep_bonus".into(),
            tiers: vec![RateTier { from: dec!(0), to: dec!(100_000_000), rate: dec!(0.0365) }],
        }),
    };
    let bonus_tx = AccountRule {
        id: "bonus-accr".into(),
        effective_from: d(2027, 1, 1),
        effective_to: None,
        recorded_on: d(2027, 1, 1),
        action: RuleAction::Add(RuleBody::ScheduledTransaction(ScheduledTransaction {
            name: "bonus_accrual".into(),
            schedule: "daily".into(),
            timing: Timing::EndOfDay,
            transaction_type: "accrual".into(),
            amount_expression: "account.sweep_reserve * accountRate.sweep_bonus.get_rate(value_date, account.sweep_reserve) / 365".into(),
        })),
    };
    let mut acc = rt.open_live(
        OpenParams::new(d(2027, 1, 1))
            .with_property("target_balance", dec!(10_000))
            .with_rule(bonus_tbl)
            .with_rule(bonus_tx),
    )?;

    rt.post(&mut acc, &ExternalTransaction {
        transaction_type: "cash_in".into(), amount: dec!(60_000), value_date: d(2027, 1, 1), detail: None,
    })?;
    // Fri Jan 1 (New Year's Day) + Sat Jan 2 + Sun Jan 3: no sweep occurs until Mon Jan 4 EOD!
    rt.advance(&mut acc, d(2027, 1, 4))?;
    assert_eq!(rt.position(&acc, "operating")?, dec!(60_000));
    assert_eq!(rt.position(&acc, "sweep_reserve")?, dec!(0));

    rt.advance(&mut acc, d(2027, 1, 5))?;
    // EOD Mon Jan 4: 50,000 swept to reserve (operating = 10,000); reserve earns 3.65% + 3.65% = 7.30% -> 10.00.
    assert_eq!(rt.position(&acc, "operating")?, dec!(10_000));
    assert_eq!(rt.position(&acc, "sweep_reserve")?, dec!(50_000));
    assert_eq!(rt.position(&acc, "accrued")?, dec!(10));

    // Tue Jan 5 wire out of 8,000 drops operating to 2,000 -> EOD pulls 8,000 back from sweep_reserve.
    rt.post(&mut acc, &ExternalTransaction {
        transaction_type: "cash_out".into(), amount: dec!(8_000), value_date: d(2027, 1, 5), detail: None,
    })?;
    rt.advance(&mut acc, d(2027, 1, 6))?;
    assert_eq!(rt.position(&acc, "operating")?, dec!(10_000));
    assert_eq!(rt.position(&acc, "sweep_reserve")?, dec!(42_000));
    Ok(())
}
