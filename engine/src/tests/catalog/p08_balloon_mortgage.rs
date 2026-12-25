//! Catalog product #8: Balloon / Residual-Value Commercial Mortgage.

use super::{check_fixture, d, runtime};
use rust_decimal_macros::dec;
use transaction_rules::*;

fn catalog() -> (AccountType, Vec<Calendar>) {
    // US and GB are only registered; the account passes them through `with_calendars`.
    let us = crate::holidays::calendar("us-federal-reserve", "US", false);
    let gb = crate::holidays::calendar("gb-england-wales", "GB", false);

    // The catalog reads examples/products/mortgage.json from the engine crate; the demo's
    // bundled mortgage fixture is the same file.
    let json = include_str!("../../../fixtures/mortgage.json");
    let mut p: AccountType = serde_json::from_str(json).unwrap();
    p.name = "commercial_balloon".into();
    let red = p.schedule_types.iter_mut().find(|s| s.name == "redemption").unwrap();
    red.frequency = Frequency::Monthly;
    red.day_of_month_expression = Some("31".into());
    red.business_day_adjustment = BusinessDayCalculation::NextBusinessDayThisMonthOrPrevious;
    (p, vec![us, gb])
}

#[test]
fn fixture_matches_the_catalog() {
    let (product, calendars) = catalog();
    check_fixture("08-balloon-mortgage.json", product, calendars);
}

#[test]
fn the_catalog_scenario_holds_on_the_bundled_fixture() -> Result<(), transaction_rules::Error> {
    let rt = runtime("08-balloon-mortgage.json");
    let mut acc = rt.open(
        OpenParams::new(d(2025, 1, 31))
            .with_property("advance", dec!(500_000))
            .with_property("payment", dec!(0))
            .with_date("end_date", d(2030, 6, 30)) // Sunday -> Modified Following pulls back to Fri 2030-06-28
            .with_calendars(["US", "GB"]),
    )?;

    // Fix the adjusted maturity balloon at 150,000 on Fri 2030-06-28; solve the 64 prior monthly instalments around it.
    rt.fix_instalment(&mut acc, d(2030, 6, 28), dec!(150_000))?;
    let solved = rt.calculate_payment(&mut acc, true)?;
    assert_eq!(solved.last_payment, dec!(150_000));
    assert!(solved.payment < dec!(8000));
    rt.forecast(&mut acc, d(2030, 6, 30))?;
    assert_eq!(rt.position(&acc, "principal")?, dec!(0));
    Ok(())
}
