//! Holiday sets: rules that produce the engine's dated holiday lists. See
//! docs/superpowers/specs/2026-12-14-calendar-holidays-design.md.
pub(crate) mod rules;
mod hebrew;
mod japan;
mod western;

use std::collections::BTreeMap;
use transaction_rules::{Calendar, Date, HolidayDate, WeekendMask};

pub const FIRST_YEAR: i16 = 2025;
pub const DEFAULT_THROUGH: i16 = 2066;
pub const LAST_YEAR: i16 = 2099;

pub struct HolidaySet {
    pub id: &'static str,
    pub label: &'static str,
    /// The engine's weekend mask (bit 0 Monday); `None` is Saturday and Sunday.
    pub weekends: Option<u8>,
    year: fn(i16) -> Vec<(Date, String)>,
}

const SETS: &[HolidaySet] = &[
    HolidaySet { id: "us-federal-reserve", label: "United States — Federal Reserve", weekends: None, year: western::us_federal_reserve },
    HolidaySet { id: "target2", label: "Euro area — TARGET2", weekends: None, year: western::target2 },
    HolidaySet { id: "de-national", label: "Germany — national", weekends: None, year: western::germany },
    HolidaySet { id: "gb-england-wales", label: "United Kingdom — England and Wales", weekends: None, year: western::england_wales },
    HolidaySet { id: "gb-northern-ireland", label: "United Kingdom — Northern Ireland", weekends: None, year: western::northern_ireland },
    HolidaySet { id: "ca-ontario", label: "Canada — Ontario banks", weekends: None, year: western::ontario },
    HolidaySet { id: "jp-national", label: "Japan — national and bank holidays", weekends: None, year: japan::japan },
    HolidaySet { id: "il-bank-of-israel", label: "Israel — Bank of Israel", weekends: Some(48), year: hebrew::israel },
];

pub fn sets() -> &'static [HolidaySet] { SETS }

pub fn set(id: &str) -> Option<&'static HolidaySet> { SETS.iter().find(|s| s.id == id) }

impl HolidaySet {
    /// One entry per date from FIRST_YEAR through `through`, sorted; shared dates join their names.
    pub fn holidays(&self, through: i16) -> Vec<HolidayDate> {
        let mut by_date: BTreeMap<Date, Vec<String>> = BTreeMap::new();
        for year in FIRST_YEAR..=through {
            for (date, name) in (self.year)(year) {
                if date.year() < FIRST_YEAR || date.year() > through { continue; }
                let names = by_date.entry(date).or_default();
                if !names.contains(&name) { names.push(name); }
            }
        }
        by_date.into_iter().map(|(value, names)| HolidayDate { description: names.join(" / "), value }).collect()
    }
}

pub fn calendar(id: &str, name: &str, is_default: bool) -> Calendar {
    let set = set(id).unwrap_or_else(|| panic!("unknown holiday set {id}"));
    let mut calendar = Calendar::new(name, is_default);
    if let Some(bits) = set.weekends {
        calendar = calendar.with_weekends(WeekendMask::from_bits(bits).expect("a valid mask"));
    }
    for holiday in set.holidays(DEFAULT_THROUGH) {
        calendar.add(&holiday.description, holiday.value);
    }
    calendar
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_set_is_sorted_unique_and_reaches_2066() {
        for s in sets() {
            let h = s.holidays(DEFAULT_THROUGH);
            assert!(h.windows(2).all(|w| w[0].value < w[1].value), "{} not strictly sorted", s.id);
            assert_eq!(h.first().unwrap().value.year(), FIRST_YEAR, "{}", s.id);
            assert_eq!(h.last().unwrap().value.year(), DEFAULT_THROUGH, "{}", s.id);
            assert_eq!(s.holidays(LAST_YEAR).last().unwrap().value.year(), LAST_YEAR, "{}", s.id);
        }
    }

    #[test]
    fn calendar_keeps_name_default_and_weekends() {
        let c = calendar("us-federal-reserve", "US", true);
        assert_eq!(c.name, "US");
        assert!(c.is_default);
        assert_eq!(c.holidays().len(), set("us-federal-reserve").unwrap().holidays(DEFAULT_THROUGH).len());
    }

    #[test]
    fn unknown_set_is_none() {
        assert!(set("nope").is_none());
    }
}
