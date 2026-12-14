//! Catalog product #4: Bonus / Goal Saver with Conditional Bonus Interest.
//! The `per_account` customer namespace and `CustomerTier` are runtime, not product, so
//! `catalog()` leaves them out; the adapter registers the equivalent namespace.

use super::{check_fixture, d, runtime};
use crate::accounts::attach_customer_tier;
use rust_decimal_macros::dec;
use transaction_rules::*;

fn catalog() -> (AccountType, Vec<Calendar>) {
    let mut ca = Calendar::new("CA", false);
    ca.add("National Day for Truth and Reconciliation", d(2027, 9, 30)); // Thursday month-end statutory holiday

    let mut p = AccountType::new("goal_saver");
    for pos in ["balance", "accrued", "withdrew_this_month"] {
        p.add_position_type(pos);
    }
    p.add_rate_type("base_rate").add_tier(d(2027, 1, 1), dec!(1_000_000), dec!(0.01825));
    p.add_rate_type("bonus_rate").add_tier(d(2027, 1, 1), dec!(1_000_000), dec!(0.01825));

    p.add_transaction_type("deposit", false).credit("balance");
    p.add_transaction_type("withdrawal", false).debit("balance");
    p.add_transaction_type("mark_withdrawal", true).set("withdrew_this_month").internal();
    p.add_transaction_type("reset_flag", true).set("withdrew_this_month").internal();
    p.add_transaction_type("accrual", true).credit("accrued");
    p.add_transaction_type("capitalise", false).credit("balance").debit("accrued").frozen();
    p.add_transaction_type("bonus_payout", false).credit("balance").frozen();

    p.add_schedule_type(ScheduleType::new("daily", Frequency::Daily, EndType::NoEnd, "1", "account.start_date"));
    p.add_schedule_type(
        ScheduleType::new("month_end", Frequency::MonthEnd, EndType::NoEnd, "1", "account.start_date")
            .with_adjustment(BusinessDayAdjustment::PreviousWorkingDay)
            .with_calendar("CA"),
    );

    p.add_trigger_transaction("flag_wd", "withdrawal", "mark_withdrawal", "1");
    p.add_scheduled_transaction(
        "base_accrual", "daily", Timing::EndOfDay, "accrual",
        "account.balance * (accountType.base_rate.get_rate(value_date, account.balance) + customer.loyalty_boost) / 365",
    );
    p.add_scheduled_transaction(
        "bonus_payout", "month_end", Timing::EndOfDay, "bonus_payout",
        "account.withdrew_this_month == 0 ? round(account.balance * accountType.bonus_rate.get_rate(value_date, account.balance) / 12, 2) : 0",
    );
    p.add_scheduled_transaction("capitalise", "month_end", Timing::EndOfDay, "capitalise", "account.accrued");
    p.add_scheduled_transaction("reset_flag", "month_end", Timing::EndOfDay, "reset_flag", "0");
    (p, vec![ca])
}

#[test]
fn fixture_matches_the_catalog() {
    let (product, calendars) = catalog();
    check_fixture("04-goal-saver.json", product, calendars);
}

#[test]
fn the_catalog_scenario_holds_on_the_bundled_fixture() -> Result<(), transaction_rules::Error> {
    let rt = runtime("04-goal-saver.json");

    let mut acc = rt.open_live(OpenParams::new(d(2027, 1, 1)))?;
    attach_customer_tier(&mut acc, dec!(0.00365));
    // Sun Jan 31 -> Fri Jan 29; Thu Sep 30 (Canadian statutory holiday) -> Wed Sep 29:
    assert!(rt.is_schedule_due(&acc, "month_end", d(2027, 1, 29))?);
    assert!(!rt.is_schedule_due(&acc, "month_end", d(2027, 1, 31))?);
    assert!(rt.is_schedule_due(&acc, "month_end", d(2027, 9, 29))?);
    assert!(!rt.is_schedule_due(&acc, "month_end", d(2027, 9, 30))?);

    rt.post(&mut acc, &ExternalTransaction {
        transaction_type: "deposit".into(), amount: dec!(10_000), value_date: d(2027, 1, 1),
    })?;
    rt.take_postings(&mut acc)?;

    // Promo boost on base_rate for January: 3.65% -> total daily rate (3.65% + 0.365%) = 1.10/day.
    let promo = AccountRule {
        id: "promo-jan".into(),
        effective_from: d(2027, 1, 1),
        effective_to: Some(d(2027, 2, 1)),
        recorded_on: d(2027, 1, 1),
        action: RuleAction::Replace(RuleBody::Rate {
            name: "base_rate".into(),
            tiers: vec![RateTier { from: dec!(0), to: dec!(1_000_000), rate: dec!(0.0365) }],
        }),
    };
    rt.apply_changes(&mut acc, &[AccountChange::Attach(promo)], &[])?;
    rt.advance(&mut acc, d(2027, 2, 1))?;
    // Fri Jan 29 EOD: 29 days * 1.10 = 31.90 base+loyalty + 10000 * 0.01825 / 12 (= 15.21) bonus = 47.11;
    // Jan 30..31 (2 days * 10047.11 * 0.00011 = 2.2103642) stays in `accrued` for February's payout.
    assert_eq!(rt.position(&acc, "balance")?, dec!(10047.11));
    assert_eq!(rt.position(&acc, "accrued")?, dec!(2.2103642));
    assert_eq!(rt.position(&acc, "withdrew_this_month")?, dec!(0));
    Ok(())
}
