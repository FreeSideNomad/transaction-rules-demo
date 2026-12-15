use super::rules::{add_days, nth, ymd};
use jiff::civil::Weekday::{Monday, Sunday};
use transaction_rules::Date;

fn h(date: Date, name: &str) -> (Date, String) { (date, name.to_owned()) }

/// Equinox day of the month for 1980-2099 (`base` is the March or September constant).
fn equinox(year: i16, base: f64) -> i8 {
    let n = f64::from(year - 1980);
    ((base + 0.242194 * n).floor() - (n / 4.0).floor()) as i8
}

// Source: https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html
pub(super) fn japan(y: i16) -> Vec<(Date, String)> {
    let mut national = vec![
        h(ymd(y, 1, 1), "New Year's Day"),
        h(nth(y, 1, 2, Monday), "Coming of Age Day"),
        h(ymd(y, 2, 11), "National Foundation Day"),
        h(ymd(y, 2, 23), "Emperor's Birthday"),
        h(ymd(y, 3, equinox(y, 20.8431)), "Vernal Equinox Day"),
        h(ymd(y, 4, 29), "Showa Day"),
        h(ymd(y, 5, 3), "Constitution Memorial Day"),
        h(ymd(y, 5, 4), "Greenery Day"),
        h(ymd(y, 5, 5), "Children's Day"),
        h(nth(y, 7, 3, Monday), "Marine Day"),
        h(ymd(y, 8, 11), "Mountain Day"),
        h(nth(y, 9, 3, Monday), "Respect for the Aged Day"),
        h(ymd(y, 9, equinox(y, 23.2488)), "Autumnal Equinox Day"),
        h(nth(y, 10, 2, Monday), "Sports Day"),
        h(ymd(y, 11, 3), "Culture Day"),
        h(ymd(y, 11, 23), "Labour Thanksgiving Day"),
    ];
    let originals: Vec<Date> = national.iter().map(|(d, _)| *d).collect();
    let mut taken = originals.clone();
    // Substitute holidays: a Sunday holiday moves to the next day that is not a holiday.
    for date in originals.iter().filter(|d| d.weekday() == Sunday) {
        let mut day = add_days(*date, 1);
        while taken.contains(&day) { day = add_days(day, 1); }
        taken.push(day);
        national.push(h(day, "Substitute holiday"));
    }
    // Citizens' holiday: a weekday between two national holidays.
    for date in &originals {
        let between = add_days(*date, 1);
        if originals.contains(&add_days(*date, 2)) && !taken.contains(&between) && between.weekday() != Sunday {
            taken.push(between);
            national.push(h(between, "Citizens' holiday"));
        }
    }
    // Bank holidays (Banking Act Enforcement Order, Art. 5).
    for (month, day) in [(1, 2), (1, 3), (12, 31)] {
        national.push(h(ymd(y, month, day), "Bank holiday"));
    }
    national
}

#[cfg(test)]
mod tests {
    use super::super::{set, DEFAULT_THROUGH};
    fn dates(year: i16) -> Vec<String> {
        set("jp-national").unwrap().holidays(DEFAULT_THROUGH).into_iter()
            .filter(|h| h.value.year() == year).map(|h| h.value.to_string()).collect()
    }
    #[test]
    fn japan_2026() {
        assert_eq!(dates(2026), [
            "2026-01-01", "2026-01-02", "2026-01-03", "2026-01-12", "2026-02-11", "2026-02-23",
            "2026-03-20", "2026-04-29", "2026-05-03", "2026-05-04", "2026-05-05", "2026-05-06",
            "2026-07-20", "2026-08-11", "2026-09-21", "2026-09-22", "2026-09-23", "2026-10-12",
            "2026-11-03", "2026-11-23", "2026-12-31",
        ]); // 2026-05-06: Constitution Day (Sun May 3) substitute; 2026-09-22: citizens' holiday
    }
    #[test]
    fn equinoxes() {
        let d = dates(2027);
        assert!(d.contains(&"2027-03-21".to_string()) && d.contains(&"2027-09-23".to_string()));
        assert!(d.contains(&"2027-05-03".to_string())); // pinned by the brokerage margin product
        let d = dates(2025);
        assert!(d.contains(&"2025-03-20".to_string()) && d.contains(&"2025-09-23".to_string()));
    }
    #[test]
    fn substitutes_match_published_2025_and_2027() {
        let d = dates(2025);
        for x in ["2025-02-24", "2025-05-06", "2025-11-24", "2025-07-21", "2025-09-15", "2025-10-13"] { assert!(d.contains(&x.to_string()), "{x}"); }
        let d = dates(2027);
        for x in ["2027-03-22", "2027-01-11", "2027-07-19", "2027-09-20", "2027-10-11"] { assert!(d.contains(&x.to_string()), "{x}"); }
        assert!(!d.contains(&"2027-09-22".to_string()));
    }
}
