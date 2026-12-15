//! Date rules shared by the holiday sets.
use transaction_rules::Date;
use jiff::civil::Weekday;

pub(crate) fn ymd(year: i16, month: i8, day: i8) -> Date {
    Date::new(year, month, day).expect("a valid date")
}

/// The `n`th `weekday` of the month (`n` = -1 is the last).
pub(super) fn nth(year: i16, month: i8, n: i8, weekday: Weekday) -> Date {
    ymd(year, month, 1).nth_weekday_of_month(n, weekday).expect("in range")
}

pub(super) fn last(year: i16, month: i8, weekday: Weekday) -> Date {
    nth(year, month, -1, weekday)
}

/// Gregorian Easter Sunday (anonymous Gregorian algorithm).
pub(crate) fn easter(year: i16) -> Date {
    let y = i32::from(year);
    let a = y % 19;
    let b = y / 100;
    let c = y % 100;
    let d = b / 4;
    let e = b % 4;
    let f = (b + 8) / 25;
    let g = (b - f + 1) / 3;
    let h = (19 * a + b - d - g + 15) % 30;
    let i = c / 4;
    let k = c % 4;
    let l = (32 + 2 * e + 2 * i - h - k) % 7;
    let m = (a + 11 * h + 22 * l) / 451;
    let month = (h + l - 7 * m + 114) / 31;
    let day = (h + l - 7 * m + 114) % 31 + 1;
    ymd(year, month as i8, day as i8)
}

pub(super) fn add_days(date: Date, days: i32) -> Date {
    date.checked_add(jiff::Span::new().days(days)).expect("in range")
}

fn is_weekend(date: Date) -> bool {
    matches!(date.weekday(), Weekday::Saturday | Weekday::Sunday)
}

/// Adds a substitute for every Saturday or Sunday holiday: the first weekday after it that is
/// neither a holiday nor an earlier substitute. Holidays are processed in date order.
pub(super) fn observe_weekends(mut holidays: Vec<(Date, String)>, suffix: &str) -> Vec<(Date, String)> {
    holidays.sort_by_key(|(date, _)| *date);
    let mut taken: Vec<Date> = holidays.iter().map(|(date, _)| *date).collect();
    let mut substitutes = Vec::new();
    for (date, name) in &holidays {
        if !is_weekend(*date) { continue; }
        let mut day = add_days(*date, 1);
        while is_weekend(day) || taken.contains(&day) { day = add_days(day, 1); }
        taken.push(day);
        substitutes.push((day, format!("{name} ({suffix})")));
    }
    holidays.extend(substitutes);
    holidays
}

/// Federal Reserve: a Sunday holiday is observed on Monday; a Saturday holiday is not moved.
pub(super) fn observe_sundays(mut holidays: Vec<(Date, String)>) -> Vec<(Date, String)> {
    let extra: Vec<_> = holidays.iter().filter(|(date, _)| date.weekday() == Weekday::Sunday)
        .map(|(date, name)| (add_days(*date, 1), format!("{name} (observed)"))).collect();
    holidays.extend(extra);
    holidays
}
