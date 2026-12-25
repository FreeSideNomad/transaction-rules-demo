//! Catalog product #6: Adjustable-Rate / Tracker Mortgage.

use super::{check_fixture, d, runtime};
use rust_decimal_macros::dec;
use transaction_rules::*;

fn catalog() -> (AccountType, Vec<Calendar>) {
    let gb = crate::holidays::calendar("gb-england-wales", "GB", false); // only registered; the opening passes it with_calendars(["GB"])

    // The catalog reads examples/products/mortgage.json from the crate; the same file is bundled as fixtures/mortgage.json.
    let json = include_str!("../../../fixtures/mortgage.json");
    let mut product: AccountType = serde_json::from_str(json).unwrap();
    product.name = "arm_mortgage".into();
    product.add_property_type("margin");
    let red = product.schedule_types.iter_mut().find(|s| s.name == "redemption").unwrap();
    red.frequency = Frequency::Monthly;
    red.day_of_month_expression = Some("31".into());
    red.business_day_adjustment = BusinessDayCalculation::NextBusinessDayThisMonthOrPrevious;
    product.scheduled_transactions.iter_mut().find(|s| s.name == "interestAccrued").unwrap().amount_expression =
        "account.principal * (accountType.interest.get_rate(value_date, account.principal) + account.margin) / 365".into();
    (product, vec![gb])
}

#[test]
fn fixture_matches_the_catalog() {
    let (product, calendars) = catalog();
    check_fixture("06-tracker-mortgage.json", product, calendars);
}

#[test]
fn the_catalog_scenario_holds_on_the_bundled_fixture() -> Result<(), transaction_rules::Error> {
    let rt = runtime("06-tracker-mortgage.json");
    let mut acc = rt.open(
        OpenParams::new(d(2025, 1, 31))
            .with_property("advance", dec!(400_000))
            .with_property("payment", dec!(0))
            .with_property("margin", PropertyValue::dated([(d(2025, 1, 31), dec!(0))]))
            .with_date("end_date", d(2055, 1, 31))
            .with_calendars(["GB"]),
    )?;
    let initial = rt.calculate_payment(&mut acc, false)?.payment;
    // Sat May 31, 2025 -> Fri May 30; Spring Bank Holiday Mon May 31, 2027 -> Fri May 28; Sun Jan 31, 2055 -> Fri Jan 29:
    assert!(rt.is_schedule_due(&acc, "redemption", d(2025, 5, 30))?);
    assert!(rt.is_schedule_due(&acc, "redemption", d(2027, 5, 28))?);
    assert_eq!(rt.instalments(&acc).last().unwrap().0, d(2055, 1, 29));

    // Rate reset on 2028-01-31 adds +1.00% margin; earlier 35 payments stay at `initial`.
    let applied = rt.apply_changes(&mut acc, &[AccountChange::Property {
        name: "margin".into(), from: d(2028, 1, 31), value: dec!(0.01),
    }], &[])?;
    let reset_payment = applied.solved.unwrap().payment;
    assert!(reset_payment > initial);
    let slots = rt.instalments(&acc);
    assert_eq!(slots[0].1, initial);
    assert_eq!(slots[34].1, initial);
    assert_eq!(slots[35].1, reset_payment);
    rt.forecast(&mut acc, d(2055, 1, 31))?;
    assert!(rt.position(&acc, "principal")? <= dec!(0));
    Ok(())
}

#[test]
fn a_dated_margin_change_re_solves_a_forecast_account_from_its_date() {
    use crate::service::Service;
    use futures::executor::block_on;
    use serde_json::json;
    use std::sync::Arc;

    let service = Service::new(Arc::new(crate::tests::seeded_store()));
    block_on(service.ensure_seeded()).unwrap();
    let before = block_on(service.get_account("tracker-mortgage")).unwrap()["record"]["snapshot"]
        ["instalments"]
        .clone();
    let preview = block_on(service.preview_action(
        "tracker-mortgage",
        1,
        json!({ "kind": "property", "name": "margin", "from": "2030-01-31", "value": "0.02" }),
    ))
    .unwrap();
    let after = &preview["snapshot"]["instalments"];
    assert!(preview["snapshot"]["projection"]["payment"].is_string());
    let at = |rows: &serde_json::Value, date: &str| {
        rows.as_array().unwrap().iter().find(|row| row["date"] == date).unwrap()["amount"].clone()
    };
    // The seeded tracker opens on 2026-01-30, so its first instalment falls on 2026-02-27.
    assert_eq!(at(&before, "2026-02-27"), at(after, "2026-02-27"));
    assert_eq!(at(&before, "2029-12-31"), at(after, "2029-12-31"));
    assert_ne!(at(&before, "2030-01-31"), at(after, "2030-01-31"));
}
