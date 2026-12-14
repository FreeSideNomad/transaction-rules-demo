//! Catalog product #19: Brokerage Margin Account with Tiered Margin Interest & Custody Fee.
//! The catalog registers US and JP only for the joint settlement schedule (no runtime
//! defaults), so both keep `false`.

use super::{check_fixture, d, runtime};
use rust_decimal_macros::dec;
use transaction_rules::*;

fn catalog() -> (AccountType, Vec<Calendar>) {
    let mut us = Calendar::new("US", false);
    us.add("Memorial Day", d(2027, 5, 31)); // Mon US holiday
    let mut jp = Calendar::new("JP", false);
    jp.add("Constitution Memorial Day", d(2027, 5, 3));

    let mut p = AccountType::new("brokerage_margin");
    p.max_back_value_days = 31;
    for pos in [
        "cash", "margin_loan", "accrued_margin_interest", "accrued_custody_fee",
        "settled_margin_interest", "settled_custody_fee",
    ] {
        p.add_position_type(pos);
    }
    p.add_property_type("custody_units"); // e.g., $10k AUM blocks
    p.add_rate_type("margin_rate").add_tier(d(2027, 1, 1), dec!(10_000_000), dec!(0.073)); // 0.02%/day
    let custody = p.add_rate_type("custody_fee");
    custody.add_tier(d(2027, 1, 1), dec!(10), dec!(28));
    custody.add_tier(d(2027, 1, 1), dec!(1000), dec!(14));

    p.add_transaction_type("deposit_cash", false).credit("cash");
    p.add_transaction_type("margin_borrow", false).credit("margin_loan").credit("cash");
    p.add_transaction_type("margin_repay", false).debit("margin_loan").debit("cash");
    p.add_transaction_type("margin_accrual", true).credit("accrued_margin_interest");
    p.add_transaction_type("custody_accrual", true).credit("accrued_custody_fee");
    p.add_transaction_type("settle_margin", false).credit("settled_margin_interest").debit("accrued_margin_interest").frozen();
    p.add_transaction_type("settle_custody", false).credit("settled_custody_fee").debit("accrued_custody_fee").frozen();

    p.add_schedule_type(ScheduleType::new("daily", Frequency::Daily, EndType::NoEnd, "1", "account.start_date"));
    p.add_schedule_type(
        ScheduleType::new("monthly_settle", Frequency::MonthEnd, EndType::NoEnd, "1", "account.start_date")
            .with_adjustment(BusinessDayAdjustment::ClosestWorkingDay)
            .with_calendars(["US", "JP"]),
    );
    p.add_scheduled_transaction(
        "margin_int", "daily", Timing::EndOfDay, "margin_accrual",
        "max(0, account.margin_loan) * accountType.margin_rate.get_rate(value_date, account.margin_loan) / 365",
    );
    p.add_scheduled_transaction(
        "custody_fee", "daily", Timing::EndOfDay, "custody_accrual",
        "accountType.custody_fee.get_daily_fee(account.custody_units, value_date)",
    );
    p.add_scheduled_transaction("settle_margin", "monthly_settle", Timing::StartOfDay, "settle_margin", "account.accrued_margin_interest");
    p.add_scheduled_transaction("settle_custody", "monthly_settle", Timing::StartOfDay, "settle_custody", "account.accrued_custody_fee");
    (p, vec![us, jp])
}

#[test]
fn fixture_matches_the_catalog() {
    let (product, calendars) = catalog();
    check_fixture("19-brokerage-margin.json", product, calendars);
}

#[test]
fn the_catalog_scenario_holds_on_the_bundled_fixture() -> Result<(), transaction_rules::Error> {
    let rt = runtime("19-brokerage-margin.json");
    // Attach a negotiated account-local margin rebate table via RuleAction::Add Rate (`accountRate`).
    let rebate_tbl = AccountRule {
        id: "vip-rebate-tbl".into(),
        effective_from: d(2027, 2, 1),
        effective_to: None,
        recorded_on: d(2027, 2, 1),
        action: RuleAction::Add(RuleBody::Rate {
            name: "vip_rebate".into(),
            tiers: vec![RateTier { from: dec!(0), to: dec!(10_000_000), rate: dec!(-0.0365) }],
        }),
    };
    let rebate_tx = AccountRule {
        id: "vip-rebate-tx".into(),
        effective_from: d(2027, 2, 1),
        effective_to: None,
        recorded_on: d(2027, 2, 1),
        action: RuleAction::Add(RuleBody::ScheduledTransaction(ScheduledTransaction {
            name: "vip_margin_rebate".into(),
            schedule: "daily".into(),
            timing: Timing::EndOfDay,
            transaction_type: "margin_accrual".into(),
            amount_expression: "max(0, account.margin_loan) * accountRate.vip_rebate.get_rate(value_date, account.margin_loan) / 365".into(),
        })),
    };

    let mut acc = rt.open_live(
        OpenParams::new(d(2027, 2, 1))
            .with_property("custody_units", PropertyValue::dated([(d(2027, 2, 1), dec!(10))]))
            .with_rule(rebate_tbl)
            .with_rule(rebate_tx),
    )?;
    // ClosestWorkingDay on ["US", "JP"]: Sun Feb 28 -> Mon Mar 1; Mon Memorial Day May 31 -> Tue Jun 1; Sat Jul 31 -> Fri Jul 30:
    assert!(!rt.is_schedule_due(&acc, "monthly_settle", d(2027, 2, 28))?);
    assert!(rt.is_schedule_due(&acc, "monthly_settle", d(2027, 3, 1))?);
    assert!(rt.is_schedule_due(&acc, "monthly_settle", d(2027, 6, 1))?);
    assert!(rt.is_schedule_due(&acc, "monthly_settle", d(2027, 7, 30))?);

    rt.post(&mut acc, &ExternalTransaction {
        transaction_type: "margin_borrow".into(), amount: dec!(50_000), value_date: d(2027, 2, 1),
    })?;
    // Feb 2027 has 28 days: 10 custody units * $28 = $280/mo = $10/day; net margin 50k * (7.3%-3.65%)/365 = $5/day.
    rt.advance(&mut acc, d(2027, 2, 15))?; // 14 days
    let stored = rt.take_postings(&mut acc)?;
    assert_eq!(rt.position(&acc, "accrued_margin_interest")?, dec!(70));
    assert_eq!(rt.position(&acc, "accrued_custody_fee")?, dec!(140));

    // Back-dated AUM increase to 20 custody units from Feb 11 (20 units = 10*28 + 10*14 = $420/mo = $15/day).
    let history: Vec<_> = stored.into_iter().filter(|t| t.value_date >= d(2027, 2, 11)).collect();
    rt.apply_changes(&mut acc, &[AccountChange::Property {
        name: "custody_units".into(), from: d(2027, 2, 11), value: dec!(20),
    }], &history)?;
    let adj = rt.take_postings(&mut acc)?;
    assert_eq!(adj.len(), 4); // +$5/day custody adjustment for Feb 11..14 = +$20
    assert_eq!(rt.position(&acc, "accrued_custody_fee")?, dec!(160));

    // Advancing to Tue Mar 2 settles February's accruals on ClosestWorkingDay Mon Mar 1 StartOfDay:
    rt.advance(&mut acc, d(2027, 3, 2))?;
    assert_eq!(rt.position(&acc, "settled_custody_fee")?, dec!(370)); // 10d * $10 + 18d * $15
    assert_eq!(rt.position(&acc, "settled_margin_interest")?, dec!(140)); // 28d * $5/day
    Ok(())
}
