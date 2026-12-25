//! Catalog product #15: Revolving Credit Facility (RCF) with Undrawn Commitment Fee.

use super::{check_fixture, d, runtime};
use rust_decimal_macros::dec;
use transaction_rules::*;

fn catalog() -> (AccountType, Vec<Calendar>) {
    let us = crate::holidays::calendar("us-federal-reserve", "US", false);
    let gb = crate::holidays::calendar("gb-england-wales", "GB", false);

    let mut p = AccountType::new("corporate_rcf");
    for pos in ["drawn", "accrued_interest", "accrued_commitment", "billed_interest", "billed_commitment"] {
        p.add_position_type(pos);
    }
    p.add_property_type("facility_limit");
    p.add_rate_type("drawn_rate").add_tier(d(2026, 1, 1), dec!(100_000_000), dec!(0.073));
    p.add_rate_type("commitment_rate").add_tier(d(2026, 1, 1), dec!(100_000_000), dec!(0.0073));

    p.add_transaction_type("draw", false).credit("drawn");
    p.add_transaction_type("repay", false).debit("drawn");
    p.add_transaction_type("accrue_int", true).credit("accrued_interest");
    p.add_transaction_type("accrue_comm", true).credit("accrued_commitment");
    p.add_transaction_type("bill_int", false).credit("billed_interest").debit("accrued_interest").frozen();
    p.add_transaction_type("bill_comm", false).credit("billed_commitment").debit("accrued_commitment").frozen();
    p.add_constraint("within_limit", "account.drawn >= 0 && account.drawn <= account.facility_limit", "facility_breach");

    p.add_schedule_type(ScheduleType::new("daily", Frequency::Daily, EndType::NoEnd, "1", "account.start_date"));
    p.add_schedule_type(
        ScheduleType::new("quarterly_bill", Frequency::Monthly, EndType::NoEnd, "3", "date(2026, 2, 28)").with_day_of_month("31")
            .with_adjustment(BusinessDayCalculation::NextBusinessDayThisMonthOrPrevious),
    );
    p.add_scheduled_transaction(
        "drawn_int", "daily", Timing::EndOfDay, "accrue_int",
        "account.drawn * accountType.drawn_rate.get_rate(value_date, account.drawn) / 365",
    );
    p.add_scheduled_transaction(
        "undrawn_comm", "daily", Timing::EndOfDay, "accrue_comm",
        "max(0, account.facility_limit - account.drawn) * accountType.commitment_rate.get_rate(value_date, account.facility_limit) / 365",
    );
    p.add_scheduled_transaction("bill_int", "quarterly_bill", Timing::StartOfDay, "bill_int", "account.accrued_interest");
    p.add_scheduled_transaction("bill_comm", "quarterly_bill", Timing::StartOfDay, "bill_comm", "account.accrued_commitment");
    (p, vec![us, gb])
}

#[test]
fn fixture_matches_the_catalog() {
    let (product, calendars) = catalog();
    check_fixture("15-revolving-credit-facility.json", product, calendars);
}

#[test]
fn the_catalog_scenario_holds_on_the_bundled_fixture() -> Result<(), transaction_rules::Error> {
    let rt = runtime("15-revolving-credit-facility.json");
    let mut acc = rt.open_live(
        OpenParams::new(d(2027, 1, 1))
            .with_property("facility_limit", dec!(1_000_000))
            .with_calendars(["US", "GB"]),
    )?;
    // Sun Feb 28 -> Fri Feb 26; Mon May 31 (US Memorial Day + GB Spring Bank Holiday) -> Fri May 28:
    assert!(rt.is_schedule_due(&acc, "quarterly_bill", d(2027, 2, 26))?);
    assert!(!rt.is_schedule_due(&acc, "quarterly_bill", d(2027, 2, 28))?);
    assert!(rt.is_schedule_due(&acc, "quarterly_bill", d(2027, 5, 28))?);
    assert!(!rt.is_schedule_due(&acc, "quarterly_bill", d(2027, 5, 31))?);

    rt.post(&mut acc, &ExternalTransaction {
        transaction_type: "draw".into(), amount: dec!(400_000), value_date: d(2027, 1, 1), detail: None,
    })?;
    rt.take_postings(&mut acc)?;

    // Negotiated drawn rate override (3.65%) + account-local utilization surcharge table via accountRate.
    let neg_drawn = AccountRule {
        id: "neg-drawn".into(),
        effective_from: d(2027, 1, 2),
        effective_to: None,
        recorded_on: d(2027, 1, 1),
        action: RuleAction::Replace(RuleBody::Rate {
            name: "drawn_rate".into(),
            tiers: vec![RateTier { from: dec!(0), to: dec!(100_000_000), rate: dec!(0.0365) }],
        }),
    };
    let util_tbl = AccountRule {
        id: "util-tbl".into(),
        effective_from: d(2027, 1, 2),
        effective_to: None,
        recorded_on: d(2027, 1, 1),
        action: RuleAction::Add(RuleBody::Rate {
            name: "util_fee".into(),
            tiers: vec![RateTier { from: dec!(0), to: dec!(100_000_000), rate: dec!(0.00365) }],
        }),
    };
    let util_tx = AccountRule {
        id: "util-tx".into(),
        effective_from: d(2027, 1, 2),
        effective_to: None,
        recorded_on: d(2027, 1, 1),
        action: RuleAction::Add(RuleBody::ScheduledTransaction(ScheduledTransaction {
            name: "util_surcharge".into(),
            schedule: "daily".into(),
            timing: Timing::EndOfDay,
            transaction_type: "accrue_int".into(),
            amount_expression: "account.drawn * accountRate.util_fee.get_rate(value_date, account.drawn) / 365".into(),
        })),
    };
    rt.apply_changes(&mut acc, &[
        AccountChange::Attach(neg_drawn),
        AccountChange::Attach(util_tbl),
        AccountChange::Attach(util_tx),
    ], &[])?;

    rt.advance(&mut acc, d(2027, 1, 3))?;
    // Jan 1: 400k * 7.3%/365 = 80; Jan 2: 400k * (3.65%+0.365%)/365 = 44 -> 124 interest;
    // Undrawn 600k * 0.73%/365 = 12/day * 2 days = 24 commitment fee.
    assert_eq!(rt.position(&acc, "accrued_interest")?, dec!(124));
    assert_eq!(rt.position(&acc, "accrued_commitment")?, dec!(24));

    // Advance across adjusted Q1 billing (Fri Feb 26 StartOfDay -> 56 days Jan 1..Feb 25): bills commitment (56*12 = 672) + interest (80 + 55*44 = 2500).
    rt.advance(&mut acc, d(2027, 3, 1))?;
    assert_eq!(rt.position(&acc, "billed_interest")?, dec!(2500));
    assert_eq!(rt.position(&acc, "billed_commitment")?, dec!(672));
    Ok(())
}
