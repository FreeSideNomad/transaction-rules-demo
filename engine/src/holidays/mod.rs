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

    // --- Published dates: what official sources list, checked against the rules. ---
    use super::rules::nth;
    use jiff::civil::Weekday;
    use std::collections::BTreeSet;

    type Dates = BTreeSet<String>;

    fn published() -> serde_json::Value {
        serde_json::from_str(include_str!("published.json")).expect("published.json parses")
    }

    fn is_weekend(date: Date, weekends: Option<u8>) -> bool {
        let mask = weekends.unwrap_or(0b110_0000);
        mask & (1 << date.weekday().to_monday_zero_offset()) != 0
    }

    /// The source's dates for `year`, weekend days dropped.
    fn published_weekdays(entry: &str, year: i16, weekends: Option<u8>) -> Dates {
        published()[entry]["years"][year.to_string()]
            .as_array()
            .unwrap_or_else(|| panic!("{entry} has no {year}"))
            .iter()
            .map(|d| d.as_str().unwrap().to_owned())
            .filter(|d| !is_weekend(d.parse().unwrap(), weekends))
            .collect()
    }

    fn published_years(entry: &str) -> Vec<i16> {
        published()[entry]["years"].as_object().unwrap().keys().map(|k| k.parse().unwrap()).collect()
    }

    /// The set's weekday closures in `year`.
    fn set_weekdays(id: &str, year: i16) -> Dates {
        let s = set(id).unwrap();
        s.holidays(DEFAULT_THROUGH).iter()
            .filter(|h| h.value.year() == year && !is_weekend(h.value, s.weekends))
            .map(|h| h.value.to_string())
            .collect()
    }

    fn check(entry: &str, id: &str, extra: impl Fn(i16) -> Dates) {
        let weekends = set(id).unwrap().weekends;
        for year in published_years(entry) {
            let mut expected = published_weekdays(entry, year, weekends);
            expected.extend(extra(year));
            assert_eq!(set_weekdays(id, year), expected, "{id} {year} against {entry}");
        }
    }

    #[test]
    fn published_dates_match() {
        let none = |_| Dates::new();
        check("us-federal-reserve", "us-federal-reserve", none);
        check("gb-england-wales", "gb-england-wales", none);
        check("gb-northern-ireland", "gb-northern-ireland", none);
        check("il-bank-of-israel", "il-bank-of-israel", none);
        // Payments Canada closures plus Ontario's Family Day.
        check("ca-payments-canada", "ca-ontario", |y| [nth(y, 2, 3, Weekday::Monday).to_string()].into());
        // Japanese banks also close Dec 31, Jan 2 and Jan 3 (Banking Act Enforcement Order Art. 5).
        check("jp-national", "jp-national", |y| {
            [(1, 2), (1, 3), (12, 31)].iter()
                .map(|&(m, d)| rules::ymd(y, m, d))
                .filter(|d| !is_weekend(*d, None))
                .map(|d| d.to_string())
                .collect()
        });
    }

    #[test]
    fn opm_dates_are_fed_closures_or_fridays_before_saturday_holidays() {
        let fed = set("us-federal-reserve").unwrap().holidays(DEFAULT_THROUGH);
        let fed_dates: Dates = fed.iter().map(|h| h.value.to_string()).collect();
        for year in published_years("us-opm") {
            let opm = published_weekdays("us-opm", year, None);
            for d in &opm {
                let date: Date = d.parse().unwrap();
                let saturday_next = date.weekday() == Weekday::Friday
                    && fed_dates.contains(&date.tomorrow().unwrap().to_string());
                assert!(fed_dates.contains(d) || saturday_next, "OPM {d} is neither a Fed closure nor the Friday before a Saturday holiday");
            }
            for d in set_weekdays("us-federal-reserve", year) {
                assert!(opm.contains(&d), "Fed closure {d} missing from OPM {year}");
            }
        }
    }
}
