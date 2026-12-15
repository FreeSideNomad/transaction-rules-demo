use super::rules::{add_days, easter, last, nth, observe_sundays, observe_weekends, ymd};
use jiff::civil::Weekday::{Monday, Thursday};
use transaction_rules::Date;

fn h(date: Date, name: &str) -> (Date, String) { (date, name.to_owned()) }

// Source: https://www.federalreserve.gov/aboutthefed/k8.htm (rules: 5 U.S.C. 6103, https://www.law.cornell.edu/uscode/text/5/6103)
pub(super) fn us_federal_reserve(y: i16) -> Vec<(Date, String)> {
    observe_sundays(vec![
        h(ymd(y, 1, 1), "New Year's Day"),
        h(nth(y, 1, 3, Monday), "Martin Luther King Jr. Day"),
        h(nth(y, 2, 3, Monday), "Washington's Birthday"),
        h(last(y, 5, Monday), "Memorial Day"),
        h(ymd(y, 6, 19), "Juneteenth National Independence Day"),
        h(ymd(y, 7, 4), "Independence Day"),
        h(nth(y, 9, 1, Monday), "Labor Day"),
        h(nth(y, 10, 2, Monday), "Columbus Day"),
        h(ymd(y, 11, 11), "Veterans Day"),
        h(nth(y, 11, 4, Thursday), "Thanksgiving Day"),
        h(ymd(y, 12, 25), "Christmas Day"),
    ])
}

// Source: https://www.ecb.europa.eu/press/pr/date/2000/html/pr001214_4.en.html
pub(super) fn target2(y: i16) -> Vec<(Date, String)> {
    let e = easter(y);
    vec![h(ymd(y, 1, 1), "New Year's Day"), h(add_days(e, -2), "Good Friday"), h(add_days(e, 1), "Easter Monday"),
         h(ymd(y, 5, 1), "Labour Day"), h(ymd(y, 12, 25), "Christmas Day"), h(ymd(y, 12, 26), "Boxing Day")]
}

// Source: https://www.gesetze-im-internet.de/einigvtr/art_2.html and https://www.bmi.bund.de/DE/themen/verfassung/staatliche-symbole/nationale-feiertage/nationale-feiertage-node.html
pub(super) fn germany(y: i16) -> Vec<(Date, String)> {
    let e = easter(y);
    vec![h(ymd(y, 1, 1), "Neujahr"), h(add_days(e, -2), "Karfreitag"), h(add_days(e, 1), "Ostermontag"),
         h(ymd(y, 5, 1), "Tag der Arbeit"), h(add_days(e, 39), "Christi Himmelfahrt"), h(add_days(e, 50), "Pfingstmontag"),
         h(ymd(y, 10, 3), "Tag der Deutschen Einheit"), h(ymd(y, 12, 25), "1. Weihnachtstag"), h(ymd(y, 12, 26), "2. Weihnachtstag")]
}

fn england_wales_actual(y: i16) -> Vec<(Date, String)> {
    let e = easter(y);
    vec![h(ymd(y, 1, 1), "New Year's Day"), h(add_days(e, -2), "Good Friday"), h(add_days(e, 1), "Easter Monday"),
         h(nth(y, 5, 1, Monday), "Early May bank holiday"), h(last(y, 5, Monday), "Spring bank holiday"),
         h(last(y, 8, Monday), "Summer bank holiday"), h(ymd(y, 12, 25), "Christmas Day"), h(ymd(y, 12, 26), "Boxing Day")]
}

// Source: https://www.gov.uk/bank-holidays
pub(super) fn england_wales(y: i16) -> Vec<(Date, String)> {
    observe_weekends(england_wales_actual(y), "substitute day")
}

// Source: https://www.gov.uk/bank-holidays
pub(super) fn northern_ireland(y: i16) -> Vec<(Date, String)> {
    let mut days = england_wales_actual(y);
    days.push(h(ymd(y, 3, 17), "St Patrick's Day"));
    days.push(h(ymd(y, 7, 12), "Battle of the Boyne"));
    observe_weekends(days, "substitute day")
}

// Source: https://www.payments.ca/system-closure-schedule (plus Ontario Family Day)
pub(super) fn ontario(y: i16) -> Vec<(Date, String)> {
    let e = easter(y);
    // Victoria Day: the last Monday on or before May 24.
    let mut victoria = ymd(y, 5, 24);
    while victoria.weekday() != Monday { victoria = add_days(victoria, -1); }
    observe_weekends(vec![
        h(ymd(y, 1, 1), "New Year's Day"), h(nth(y, 2, 3, Monday), "Family Day"), h(add_days(e, -2), "Good Friday"),
        h(victoria, "Victoria Day"), h(ymd(y, 7, 1), "Canada Day"),
        h(nth(y, 9, 1, Monday), "Labour Day"), h(ymd(y, 9, 30), "National Day for Truth and Reconciliation"),
        h(nth(y, 10, 2, Monday), "Thanksgiving"), h(ymd(y, 11, 11), "Remembrance Day"),
        h(ymd(y, 12, 25), "Christmas Day"), h(ymd(y, 12, 26), "Boxing Day"),
    ], "observed")
}

#[cfg(test)]
mod tests {
    use super::super::{set, DEFAULT_THROUGH};
    use crate::holidays::rules::ymd;

    fn dates(id: &str, year: i16) -> Vec<String> {
        set(id).unwrap().holidays(DEFAULT_THROUGH).into_iter()
            .filter(|h| h.value.year() == year).map(|h| h.value.to_string()).collect()
    }

    #[test]
    fn us_2027_follows_the_federal_reserve() {
        assert_eq!(dates("us-federal-reserve", 2027), [
            "2027-01-01", "2027-01-18", "2027-02-15", "2027-05-31",
            "2027-06-19", // Saturday: listed, no Friday 2027-06-18
            "2027-07-04", "2027-07-05", // Sunday, observed Monday
            "2027-09-06", "2027-10-11", "2027-11-11", "2027-11-25",
            "2027-12-25", // Saturday: no Friday 2027-12-24
        ]);
    }

    #[test]
    fn juneteenth_is_observed_on_a_sunday() {
        // 2022-06-19 is before FIRST_YEAR; 2033-06-19 is a Sunday.
        assert!(dates("us-federal-reserve", 2033).contains(&"2033-06-20".to_string()));
    }

    #[test]
    fn england_substitutes_christmas_and_boxing_day() {
        let d = dates("gb-england-wales", 2027);
        assert_eq!(d, ["2027-01-01", "2027-03-26", "2027-03-29", "2027-05-03", "2027-05-31",
                       "2027-08-30", "2027-12-25", "2027-12-26", "2027-12-27", "2027-12-28"]);
        // Christmas on a Sunday: Boxing Day Monday 26, substitute Tuesday 27.
        let d = dates("gb-england-wales", 2033);
        assert!(d.contains(&"2033-12-26".to_string()) && d.contains(&"2033-12-27".to_string()));
    }

    #[test]
    fn northern_ireland_adds_st_patrick_and_the_boyne() {
        let d = dates("gb-northern-ireland", 2027);
        assert!(d.contains(&"2027-03-17".to_string()) && d.contains(&"2027-07-12".to_string()));
        // 2029-07-12 is a Thursday; 2026-07-12 Sunday -> Monday 13.
        assert!(dates("gb-northern-ireland", 2026).contains(&"2026-07-13".to_string()));
    }

    #[test]
    fn ontario_covers_the_pinned_dates() {
        assert!(dates("ca-ontario", 2025).contains(&"2025-02-17".to_string())); // Family Day
        assert!(dates("ca-ontario", 2025).contains(&"2025-12-26".to_string())); // Boxing Day
        assert!(dates("ca-ontario", 2026).contains(&"2026-12-28".to_string())); // Boxing Day observed
        assert!(dates("ca-ontario", 2027).contains(&"2027-05-24".to_string())); // Victoria Day
        assert!(dates("ca-ontario", 2027).contains(&"2027-09-30".to_string())); // Truth and Reconciliation
        assert!(dates("ca-ontario", 2027).contains(&"2027-07-01".to_string()));
        assert!(dates("ca-ontario", 2028).contains(&"2028-07-03".to_string())); // Jul 1 Saturday -> Monday
        assert!(dates("ca-ontario", 2025).contains(&"2025-05-19".to_string())); // Monday before May 25
    }

    #[test]
    fn target2_and_germany() {
        assert_eq!(dates("target2", 2027), ["2027-01-01", "2027-03-26", "2027-03-29", "2027-05-01", "2027-12-25", "2027-12-26"]);
        assert_eq!(dates("de-national", 2027), ["2027-01-01", "2027-03-26", "2027-03-29", "2027-05-01",
            "2027-05-06", "2027-05-17", "2027-10-03", "2027-12-25", "2027-12-26"]);
    }

    #[test]
    fn easter_matches_known_dates() {
        use crate::holidays::rules::easter;
        assert_eq!(easter(2025), ymd(2025, 4, 20));
        assert_eq!(easter(2026), ymd(2026, 4, 5));
        assert_eq!(easter(2027), ymd(2027, 3, 28));
        assert_eq!(easter(2038), ymd(2038, 4, 25));
        assert_eq!(easter(2066), ymd(2066, 4, 11));
    }
}
