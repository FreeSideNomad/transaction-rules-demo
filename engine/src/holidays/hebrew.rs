//! Arithmetic Hebrew calendar (Reingold and Dershowitz). Months are numbered from Nisan = 1 to
//! Adar = 12 (Adar I in a leap year); Adar II = 13; the year starts at Tishrei = 7.
use super::rules::add_days;
use super::rules::ymd;
use jiff::civil::Weekday;
use transaction_rules::Date;

const EPOCH_RD: i64 = -1_373_427; // R.D. of 1 Tishrei AM 1
const UNIX_EPOCH_RD: i64 = 719_163; // R.D. of 1970-01-01

fn is_leap(year: i64) -> bool { (7 * year + 1).rem_euclid(19) < 7 }

fn elapsed_days(year: i64) -> i64 {
    let months = (235 * year - 234).div_euclid(19);
    let parts = 12_084 + 13_753 * months;
    let day = 29 * months + parts.div_euclid(25_920);
    if (3 * (day + 1)).rem_euclid(7) < 3 { day + 1 } else { day }
}

fn year_length_correction(year: i64) -> i64 {
    let (ny0, ny1, ny2) = (elapsed_days(year - 1), elapsed_days(year), elapsed_days(year + 1));
    if ny2 - ny1 == 356 { 2 } else if ny1 - ny0 == 382 { 1 } else { 0 }
}

fn new_year(year: i64) -> i64 { EPOCH_RD + elapsed_days(year) + year_length_correction(year) }

fn days_in_year(year: i64) -> i64 { new_year(year + 1) - new_year(year) }

fn month_length(year: i64, month: i64) -> i64 {
    match month {
        2 | 4 | 6 | 10 | 13 => 29,
        8 => if days_in_year(year) % 10 == 5 { 30 } else { 29 },  // Heshvan long
        9 => if days_in_year(year) % 10 == 3 { 29 } else { 30 },  // Kislev short
        12 => if is_leap(year) { 30 } else { 29 },
        _ => 30,
    }
}

fn last_month(year: i64) -> i64 { if is_leap(year) { 13 } else { 12 } }

/// R.D. of a Hebrew date.
fn fixed(year: i64, month: i64, day: i64) -> i64 {
    let mut rd = new_year(year) + day - 1;
    if month < 7 {
        for m in 7..=last_month(year) { rd += month_length(year, m); }
        for m in 1..month { rd += month_length(year, m); }
    } else {
        for m in 7..month { rd += month_length(year, m); }
    }
    rd
}

fn date(rd: i64) -> Date { add_days(ymd(1970, 1, 1), (rd - UNIX_EPOCH_RD) as i32) }

fn h(rd: i64, name: &str) -> (Date, String) { (date(rd), name.to_owned()) }

// Source: https://www.boi.org.il/media/bqqloeu2/zahav-holidays-2027-eng.pdf (ZAHAV RTGS business days, Bank of Israel)
/// The days the Bank of Israel's ZAHAV RTGS system is closed.
// Source: https://www.boi.org.il/media/1x1a4n3r/zahav-holidays-2026-eng.pdf (ZAHAV RTGS business days)
pub(super) fn israel(g: i16) -> Vec<(Date, String)> {
    let am = i64::from(g) + 3760;
    let purim_month = if is_leap(am) { 13 } else { 12 };
    let independence = {
        let fifth = fixed(am, 2, 5);
        let rd = match date(fifth).weekday() {
            Weekday::Friday => fifth - 1,
            Weekday::Saturday => fifth - 2,
            Weekday::Monday => fifth + 1,
            _ => fifth,
        };
        h(rd, "Independence Day")
    };
    let av9 = fixed(am, 5, 9);
    let av = if date(av9).weekday() == Weekday::Saturday { av9 + 1 } else { av9 };
    let ty = am + 1;
    vec![
        h(fixed(am, purim_month, 14), "Purim"),
        h(fixed(am, 1, 15), "Pesach"),
        h(fixed(am, 1, 21), "Last day of Pesach"),
        independence,
        h(fixed(am, 3, 6), "Shavuot"),
        h(av, "Ninth of Av"),
        h(fixed(ty, 7, 1), "Rosh Hashanah"),
        h(fixed(ty, 7, 2), "Rosh Hashanah (second day)"),
        h(fixed(ty, 7, 9), "Eve of Yom Kippur"),
        h(fixed(ty, 7, 10), "Yom Kippur"),
        h(fixed(ty, 7, 15), "Sukkot"),
        h(fixed(ty, 7, 22), "Simchat Torah"),
    ]
}

#[cfg(test)]
mod tests {
    use super::super::{set, DEFAULT_THROUGH};
    fn has(date: &str) -> bool {
        set("il-bank-of-israel").unwrap().holidays(DEFAULT_THROUGH).iter().any(|h| h.value.to_string() == date)
    }
    #[test]
    fn rosh_hashanah() { for d in ["2025-09-23", "2025-09-24", "2026-09-12", "2027-10-02", "2030-09-28"] { assert!(has(d), "{d}"); } }
    #[test]
    fn pesach_and_shavuot() { for d in ["2025-04-13", "2025-04-19", "2026-04-02", "2027-04-22", "2025-06-02"] { assert!(has(d), "{d}"); } }
    #[test]
    fn yom_kippur_and_sukkot() { for d in ["2025-10-02", "2025-10-07", "2025-10-14"] { assert!(has(d), "{d}"); } }
    #[test]
    fn zahav_2026_closures() {
        // Bank of Israel, "ZAHAV RTGS System, Business Days during 2026".
        let all: Vec<String> = set("il-bank-of-israel").unwrap().holidays(DEFAULT_THROUGH).into_iter()
            .filter(|h| h.value.year() == 2026).map(|h| h.value.to_string()).collect();
        assert_eq!(all, ["2026-03-03", "2026-04-02", "2026-04-08", "2026-04-22", "2026-05-22", "2026-07-23",
            "2026-09-12", "2026-09-13", "2026-09-20", "2026-09-21", "2026-09-26", "2026-10-03"]);
    }
    #[test]
    fn ninth_of_av_moves_off_the_sabbath() { assert!(has("2025-08-03")); }
    #[test]
    fn independence_day_moves_off_the_sabbath() {
        assert!(has("2025-05-01")); // 5 Iyar 5785 is Saturday May 3 -> Thursday May 1
        assert!(!has("2025-05-03"));
        assert!(has("2026-04-22"));
    }
    #[test]
    fn the_weekend_is_friday_and_saturday() {
        assert_eq!(set("il-bank-of-israel").unwrap().weekends, Some(48));
    }
    #[test]
    fn zahav_2025_and_2027_closures() {
        let year = |y: i16| -> Vec<String> { set("il-bank-of-israel").unwrap().holidays(DEFAULT_THROUGH).into_iter()
            .filter(|h| h.value.year() == y).map(|h| h.value.to_string()).collect() };
        // Bank of Israel ZAHAV lists, 2025 (weekday closures; 2025-04-19 is a Saturday) and 2027.
        assert_eq!(year(2025), ["2025-03-14", "2025-04-13", "2025-04-19", "2025-05-01", "2025-06-02", "2025-08-03",
            "2025-09-23", "2025-09-24", "2025-10-01", "2025-10-02", "2025-10-07", "2025-10-14"]);
        assert_eq!(year(2027), ["2027-03-23", "2027-04-22", "2027-04-28", "2027-05-12", "2027-06-11", "2027-08-12",
            "2027-10-02", "2027-10-03", "2027-10-10", "2027-10-11", "2027-10-16", "2027-10-23"]);
    }
}
