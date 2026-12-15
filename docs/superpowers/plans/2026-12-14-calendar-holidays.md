# Calendars with 40 years of holidays: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every shipped calendar, and every calendar created in Product Studio, carries holidays from 2025 through at least 2066, generated from real holiday rules.

**Architecture:** A Rust module `engine/src/holidays/` turns named holiday *sets* (rules) into the engine's explicit dated lists. Fixtures are blessed from it and checked against it; the API exposes it so Studio can fill new calendars. Stored revisions are never rewritten (the engine's `calendar_hash` forbids it); returning browsers get new calendar revisions in the bundled lineages instead.

**Tech Stack:** Rust (`transaction-rules` 0.3.1, `jiff` 1.1 civil dates, `serde_json`, `axum`, `rusqlite`), React 19 + TypeScript, Bun tests, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-14-calendar-holidays-design.md` (read it first; it has the rule tables).

## Global Constraints

- Holidays run from `2025-01-01` (`FIRST_YEAR = 2025`) through `DEFAULT_THROUGH = 2066` by default; the API accepts `through` in 2025–2099 (`LAST_YEAR = 2099`).
- A set's output is sorted by date with one entry per date; descriptions of holidays sharing a date are joined with `" / "`.
- Set ids: `us-federal-reserve`, `target2`, `de-national`, `gb-england-wales`, `gb-northern-ireland`, `ca-ontario`, `jp-national`, `il-bank-of-israel`.
- Never rewrite a stored Account Type revision's configuration or bindings.
- Cargo: always `CARGO_BUILD_JOBS=4` and `-- --test-threads=4`. Example: `CARGO_BUILD_JOBS=4 cargo test --manifest-path engine/Cargo.toml holidays -- --test-threads=4`.
- Touch only the `calendars` blocks of shared fixture files; a parallel session edits the opening recipes. Do not edit `*.presentation.json` or `*.seed.json`.
- UI copy: sentence case, plain words, no exclamation marks.
- Commit after each task with a message ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Order and shipping slices

The user wants each slice pushed to `main` and deployed as soon as it passes the full suite (Rust, `bun test src`, `bunx tsc --noEmit`, Chromium e2e), rebased first, never force-pushed, with the Pages deploy and the live site confirmed after each push.

1. Tasks 1, 2, 3, 3b (sets and published-date checks), then **Task 5** (returning browsers — it must ship with the first fixture change, or returning browsers stop receiving presentation refreshes), then **Task 4a** (the `US` calendars only). **Push slice 1.**
2. **Task 4b** (every other shipped calendar). **Push slice 2.**
3. Tasks 6 and 7 (comparison, API). **Push slice 3.**
4. Task 8, Task 9. **Push slice 4.**

Task 4 below is run twice. In 4a, `set_for` in `holiday_fixtures.rs` returns `Option<&str>` and maps only `"US"`; calendars it does not map are skipped (the test says how many it skipped), and only `US` builders in `catalog/p*.rs` and the `US` calendar of `credit-card.json` change. In 4b, `set_for` maps every name in the mapping table, an unmapped name panics, and the remaining builders change.

## File structure

| File | Responsibility |
|---|---|
| `engine/src/holidays/mod.rs` (new) | `HolidaySet`, `sets()`, `set(id)`, `HolidaySet::holidays(through)`, `calendar(id, name, is_default)`, constants. |
| `engine/src/holidays/rules.rs` (new) | Date helpers: `ymd`, `nth`, `last`, `easter`, `observe_weekends`, `observe_sundays`. |
| `engine/src/holidays/western.rs` (new) | US, TARGET2, DE, GB (E&W, NI), CA year functions. |
| `engine/src/holidays/japan.rs` (new) | JP year function. |
| `engine/src/holidays/hebrew.rs` (new) | Arithmetic Hebrew calendar and the IL year function. |
| `engine/src/tests/holiday_fixtures.rs` (new) | Every bundled fixture calendar equals its set; `BLESS_CALENDARS=1` rewrites the `calendars` array. |
| `engine/src/tests/catalog/p*.rs` | Builders use `holidays::calendar`; pinned scenario figures updated. |
| `engine/src/service.rs` | Calendar top-up on open, presentation refresh ignoring calendars, keyed comparison, holiday-set service calls. |
| `engine/src/repo/{mod.rs,sqlite.rs,contract.rs}` | `ensure_calendar` store method; `refresh_presentation` ignores `calendars`. |
| `engine/src/router.rs`, `api/openapi.yaml`, `engine/src/tests/conformance.rs`, `src/api/schema.d.ts` | `GET /holiday-sets`, `GET /holiday-sets/{id}`. |
| `src/account-api.ts`, `src/account-browser-api.ts` | `listHolidaySets`, `getHolidaySet`. |
| `src/lib/calendar-days.ts` (+ test) | `holidayYears`, `mergeHolidays`, `holidayThrough`. |
| `src/components/studio/calendar-revision.tsx`, `calendar-list.tsx` | Year grouping, add a set, new calendar. |
| `e2e/studio.spec.ts` and pinned e2e specs | Updated and new browser checks. |

---

### Task 1: Holiday rules and the western sets

**Files:**
- Create: `engine/src/holidays/mod.rs`, `engine/src/holidays/rules.rs`, `engine/src/holidays/western.rs`
- Modify: `engine/src/lib.rs` (add `pub mod holidays;`)
- Test: inline `#[cfg(test)] mod tests` in `western.rs` and `mod.rs`

**Interfaces:**
- Produces (used by Tasks 2–8):
  ```rust
  pub const FIRST_YEAR: i16 = 2025;
  pub const DEFAULT_THROUGH: i16 = 2066;
  pub const LAST_YEAR: i16 = 2099;
  pub struct HolidaySet { pub id: &'static str, pub label: &'static str, pub weekends: Option<u8>, year: fn(i16) -> Vec<(Date, String)> }
  pub fn sets() -> &'static [HolidaySet];
  pub fn set(id: &str) -> Option<&'static HolidaySet>;
  impl HolidaySet { pub fn holidays(&self, through: i16) -> Vec<HolidayDate>; }
  /// Panics on an unknown id (tests and fixtures only).
  pub fn calendar(id: &str, name: &str, is_default: bool) -> Calendar;
  ```
  `Date`, `HolidayDate`, `Calendar`, `WeekendMask` come from `transaction_rules` (re-exported from `business_calendar`; `Date` is `jiff::civil::Date`). Year functions for later tasks: `pub(super) fn japan(year: i16) -> Vec<(Date, String)>` and `pub(super) fn israel(year: i16) -> Vec<(Date, String)>`; until Tasks 2 and 3, `sets()` lists only the six western sets.

- [ ] **Step 1: Write failing tests** in `engine/src/holidays/western.rs` (module skeleton with `todo!()` bodies is fine for the red run):

```rust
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
```

And in `mod.rs`:

```rust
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
```

- [ ] **Step 2: Run and see them fail**

Run: `CARGO_BUILD_JOBS=4 cargo test --manifest-path engine/Cargo.toml holidays -- --test-threads=4`
Expected: compile errors or failures (functions not implemented).

- [ ] **Step 3: Implement `rules.rs`**

```rust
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
```

- [ ] **Step 4: Implement `western.rs`** (year functions, each returns that year's dates in any order):

```rust
use super::rules::{add_days, easter, last, nth, observe_sundays, observe_weekends, ymd};
use jiff::civil::Weekday::{Monday, Thursday};
use transaction_rules::Date;

fn h(date: Date, name: &str) -> (Date, String) { (date, name.to_owned()) }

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

pub(super) fn target2(y: i16) -> Vec<(Date, String)> {
    let e = easter(y);
    vec![h(ymd(y, 1, 1), "New Year's Day"), h(add_days(e, -2), "Good Friday"), h(add_days(e, 1), "Easter Monday"),
         h(ymd(y, 5, 1), "Labour Day"), h(ymd(y, 12, 25), "Christmas Day"), h(ymd(y, 12, 26), "Boxing Day")]
}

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

pub(super) fn england_wales(y: i16) -> Vec<(Date, String)> {
    observe_weekends(england_wales_actual(y), "substitute day")
}

pub(super) fn northern_ireland(y: i16) -> Vec<(Date, String)> {
    let mut days = england_wales_actual(y);
    days.push(h(ymd(y, 3, 17), "St Patrick's Day"));
    days.push(h(ymd(y, 7, 12), "Battle of the Boyne"));
    observe_weekends(days, "substitute day")
}

pub(super) fn ontario(y: i16) -> Vec<(Date, String)> {
    let e = easter(y);
    // Victoria Day: the last Monday on or before May 24.
    let mut victoria = ymd(y, 5, 24);
    while victoria.weekday() != Monday { victoria = add_days(victoria, -1); }
    observe_weekends(vec![
        h(ymd(y, 1, 1), "New Year's Day"), h(nth(y, 2, 3, Monday), "Family Day"), h(add_days(e, -2), "Good Friday"),
        h(victoria, "Victoria Day"), h(ymd(y, 7, 1), "Canada Day"), h(nth(y, 8, 1, Monday), "Civic Holiday"),
        h(nth(y, 9, 1, Monday), "Labour Day"), h(ymd(y, 9, 30), "National Day for Truth and Reconciliation"),
        h(nth(y, 10, 2, Monday), "Thanksgiving"), h(ymd(y, 11, 11), "Remembrance Day"),
        h(ymd(y, 12, 25), "Christmas Day"), h(ymd(y, 12, 26), "Boxing Day"),
    ], "observed")
}
```

- [ ] **Step 5: Implement `mod.rs`**

```rust
//! Holiday sets: rules that produce the engine's dated holiday lists. See
//! docs/superpowers/specs/2026-12-14-calendar-holidays-design.md.
pub(crate) mod rules;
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
```

If `HolidayDate` has private fields or no public constructor, check `~/.cargo/registry/src/*/business-calendar-0.1.1/src/calendar.rs` and build it through `Calendar::add` + `holidays()` instead; keep the signatures above. If `transaction_rules` does not re-export `HolidayDate` or `WeekendMask`, import them from the path the crate does export (see `transaction-rules-0.3.1/src/lib.rs:120`).

- [ ] **Step 6: Run the tests until they pass**

Run: `CARGO_BUILD_JOBS=4 cargo test --manifest-path engine/Cargo.toml holidays -- --test-threads=4`
Expected: all `holidays::` tests pass. If an expected date in a test looks wrong, check it against a published calendar before changing it, and say so in your report.

- [ ] **Step 7: Commit** — `git add engine/src/holidays engine/src/lib.rs && git commit -m "Generate holiday lists from US, euro area, German, UK and Ontario rules"`

---

### Task 2: Japan

**Files:**
- Create: `engine/src/holidays/japan.rs`
- Modify: `engine/src/holidays/mod.rs` (add `mod japan;` and the set `HolidaySet { id: "jp-national", label: "Japan — national and bank holidays", weekends: None, year: japan::japan }`)

**Interfaces:** Consumes `rules::{ymd, nth, add_days}`. Produces `pub(super) fn japan(year: i16) -> Vec<(Date, String)>`.

Rules (in this order):
1. National holidays: Jan 1 New Year's Day; Coming of Age Day 2nd Mon Jan; Feb 11 National Foundation Day; Feb 23 Emperor's Birthday; vernal equinox (Vernal Equinox Day); Apr 29 Showa Day; May 3 Constitution Memorial Day; May 4 Greenery Day; May 5 Children's Day; Marine Day 3rd Mon Jul; Aug 11 Mountain Day; Respect for the Aged Day 3rd Mon Sep; autumnal equinox (Autumnal Equinox Day); Sports Day 2nd Mon Oct; Nov 3 Culture Day; Nov 23 Labour Thanksgiving Day.
2. Equinox days, valid 1980–2099, with `n = year - 1980`: vernal March `floor(20.8431 + 0.242194 n) - floor(n / 4)`, autumnal September `floor(23.2488 + 0.242194 n) - floor(n / 4)`.
3. Substitute holiday ("Substitute holiday"): a national holiday on a Sunday makes the next day that is not a national holiday a holiday.
4. Citizens' holiday ("Citizens' holiday"): a day that is not a national holiday, not a Sunday, and has national holidays on both the day before and the day after.
5. Bank holidays ("Bank holiday"): Jan 2, Jan 3, Dec 31 (added after 3–4; they do not create substitutes or citizens' holidays).

- [ ] **Step 1: Failing tests** in `japan.rs`:

```rust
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
}
```

- [ ] **Step 2: Run** `CARGO_BUILD_JOBS=4 cargo test --manifest-path engine/Cargo.toml holidays::japan -- --test-threads=4` — expect failure.
- [ ] **Step 3: Implement** `japan.rs` with the five rules above (collect national holidays into a `Vec<(Date, String)>`, compute substitutes by walking forward from each Sunday holiday while the day is in the national set, compute citizens' holidays by scanning each national holiday's day after next, then append bank holidays).
- [ ] **Step 4: Run** the `holidays` tests; all pass, including `every_set_is_sorted_unique_and_reaches_2066`.
- [ ] **Step 5: Commit** — "Generate Japanese national and bank holidays".

---

### Task 3: Israel and the Hebrew calendar

**Files:**
- Create: `engine/src/holidays/hebrew.rs`
- Modify: `engine/src/holidays/mod.rs` (add `mod hebrew;` and `HolidaySet { id: "il-bank-of-israel", label: "Israel — Bank of Israel", weekends: Some(48), year: hebrew::israel }`)

**Interfaces:** Produces `pub(super) fn israel(year: i16) -> Vec<(Date, String)>`.

Arithmetic Hebrew calendar (Reingold and Dershowitz). Months are numbered from Nisan = 1 to Adar = 12 (Adar I in a leap year) and Adar II = 13; the year starts at Tishrei = 7.

```rust
use super::rules::add_days;
use super::rules::ymd;
use transaction_rules::Date;
use jiff::civil::Weekday;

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
```

`israel(g)`: the days the Bank of Israel's ZAHAV RTGS system is closed. With `am = g as i64 + 3760` for the spring and summer days and `am + 1` for the Tishrei days:
- Spring/summer (`am`): Purim 14 Adar ("Purim"; in a leap year 14 Adar II, month 13); Pesach 15 Nisan ("Pesach"); 21 Nisan ("Last day of Pesach"); Independence Day 5 Iyar moved: Friday → 4 Iyar, Saturday → 3 Iyar, Monday → 6 Iyar ("Independence Day"); Shavuot 6 Sivan; Ninth of Av 9 Av (month 5), or 10 Av when 9 Av is a Saturday ("Ninth of Av").
- Tishrei (`am + 1`): Rosh Hashanah 1 and 2 Tishrei ("Rosh Hashanah", "Rosh Hashanah (second day)"), Eve of Yom Kippur 9 Tishrei, Yom Kippur 10, Sukkot 15, Simchat Torah 22.

- [ ] **Step 1: Failing tests** in `hebrew.rs`:

```rust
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
}
```

- [ ] **Step 2: Run** `CARGO_BUILD_JOBS=4 cargo test --manifest-path engine/Cargo.toml holidays::hebrew -- --test-threads=4` — expect failure.
- [ ] **Step 3: Implement** as above.
- [ ] **Step 4: Run** all `holidays` tests; all pass.
- [ ] **Step 5: Commit** — "Generate Israeli bank holidays from the Hebrew calendar".

---

### Task 3b: Checked against published sources

**Why:** the user asked that the rules rest on official published sources and be checked against the dates those sources list. The research is in `/private/tmp/claude-501/s/866586951375/scratchpad/sources-us-eu.md`, `sources-uk-ca.md` and `sources-jp-il.md` (read them; they quote URLs and dates by year). The spec's "Sources" section is the authoritative list of URLs.

**Files:**
- Modify: `engine/src/holidays/western.rs` (Ontario: remove the Civic Holiday; the set is the Payments Canada closures plus Family Day)
- Create: `engine/src/holidays/SOURCES.md` (the spec's Sources table, as a short note beside the code, with the retrieval date 2026-12-14 and the "Future years" paragraph)
- Create: `engine/src/holidays/published.json` and a test `published_dates_match` in `engine/src/holidays/mod.rs` (`include_str!("published.json")`)
- Add a one-line `// Source: <URL>` comment above each set's year function (western.rs, japan.rs, hebrew.rs).

`published.json` shape (dates are **weekday closures** exactly as each source lists them; for the Fed, the listed holiday dates on weekdays plus the following Monday for Sunday holidays, as K.8 states):
```json
{
  "us-federal-reserve": { "source": "https://www.federalreserve.gov/aboutthefed/k8.htm", "retrieved": "2026-12-14",
    "years": { "2026": ["2026-01-01", "..."], "2027": [], "2028": [], "2029": [], "2030": [] } },
  "us-opm": { "source": "https://www.opm.gov/policy-data-oversight/pay-leave/federal-holidays/", "retrieved": "2026-12-14",
    "years": { "2025": [], "2026": [], "...": [] } },
  "gb-england-wales": { "source": "https://www.gov.uk/bank-holidays", "retrieved": "2026-12-14", "years": { "2025": [], "...": [] } },
  "gb-northern-ireland": { "...": "2025–2029" },
  "ca-payments-canada": { "source": "https://www.payments.ca/system-closure-schedule", "retrieved": "2026-12-14", "years": { "2026": [], "2027": [] } },
  "jp-national": { "source": "https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html", "retrieved": "2026-12-14", "years": { "2025": [], "2026": [], "2027": [] } },
  "il-bank-of-israel": { "source": "ZAHAV RTGS business days 2025–2027 (Bank of Israel)", "retrieved": "2026-12-14", "years": { "2025": [], "2026": [], "2027": [] } }
}
```
Record **every** date the source lists for that year, Saturdays and Sundays included where the source lists them; the test drops weekend dates on both sides.

The test, per entry and year (`weekdays(set, year)` = the set's dates in that year that are not weekend days under the set's weekend mask; `published` = the file's dates for that year minus weekend days):
- `us-federal-reserve`, `gb-england-wales`, `gb-northern-ireland`, `il-bank-of-israel`: `weekdays == published`.
- `jp-national`: `weekdays == published ∪ {Dec 31, Jan 2, Jan 3 of that year that are weekdays}` (bank closures, Banking Act Enforcement Order Art. 5).
- `ca-payments-canada` against set `ca-ontario`: `weekdays == published ∪ {Family Day}`.
- `us-opm` against `us-federal-reserve`: every OPM date is either in the set or is a Friday whose next day is a Saturday holiday in the set (the Fed stays open on those Fridays); and every set weekday is in OPM's list.
When a comparison fails, find out whether the source data or the rule is wrong (reread the source page with WebFetch if needed). Fix the rule if the rule is wrong; fix the transcription if the transcription is wrong; never special-case a date in the test. Report every such finding.

- [ ] Step 1: write `published.json` from the research files and the test; run it (`CARGO_BUILD_JOBS=4 cargo test --manifest-path engine/Cargo.toml published -- --test-threads=4`); expect the Canada comparison to fail on the Civic Holiday.
- [ ] Step 2: remove the Civic Holiday from `ontario`, add the source comments and `SOURCES.md`; rerun the `holidays` tests until green, then the full engine suite.
- [ ] Step 3: commit — "Check holiday rules against the dates official sources publish".

---

### Task 4: Shipped calendars follow their sets, and pinned figures

**Files:**
- Create: `engine/src/tests/holiday_fixtures.rs` (register in `engine/src/tests/mod.rs` the way the other test modules are)
- Modify: every `engine/fixtures/*.json` and `engine/fixtures/catalog/*.json` configuration that has a `calendars` array (only that array); `engine/src/tests/catalog/p*.rs` (calendar builders and pinned figures); `engine/src/tests/catalog/mod.rs` (`SEEDED`); `engine/src/tests/regression.rs` and any other Rust test that pins a figure that moves; the spec appendix.

**Interfaces:** Consumes `holidays::{set, calendar, DEFAULT_THROUGH}`.

Mapping by calendar name (from the spec): `US` → `us-federal-reserve`, `CA` → `ca-ontario`, `GB` → `gb-england-wales`, `DE` → `de-national`, `JP` → `jp-national`, `IL` → `il-bank-of-israel`, `bank_fixture` → `target2`, `branch_fixture` → `ca-ontario`, `settlement_fixture` → `gb-northern-ireland`. A fixture calendar keeps its `name`, `is_default` and `weekends`.

- [ ] **Step 1: Write the fixture test** `engine/src/tests/holiday_fixtures.rs`:

```rust
//! Every calendar in a bundled configuration is its holiday set's output. With
//! BLESS_CALENDARS=1 the `calendars` array of each fixture is rewritten instead.
use crate::holidays::{set, DEFAULT_THROUGH};
use serde_json::{json, Value};
use std::path::PathBuf;

fn set_for(name: &str) -> &'static str {
    match name {
        "US" => "us-federal-reserve", "CA" | "branch_fixture" => "ca-ontario", "GB" => "gb-england-wales",
        "DE" => "de-national", "JP" => "jp-national", "IL" => "il-bank-of-israel",
        "bank_fixture" => "target2", "settlement_fixture" => "gb-northern-ireland",
        other => panic!("no holiday set for the calendar {other}"),
    }
}

fn fixtures() -> Vec<PathBuf> {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixtures");
    let mut files = Vec::new();
    for dir in [root.clone(), root.join("catalog")] {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            let name = path.file_name().unwrap().to_string_lossy().to_string();
            if name.ends_with(".json") && !name.ends_with(".seed.json") && !name.ends_with(".presentation.json") {
                files.push(path);
            }
        }
    }
    files.sort();
    files
}

fn expected(calendar: &Value) -> Value {
    let name = calendar["name"].as_str().unwrap();
    let mut body = calendar.clone();
    body["holidays"] = json!(set(set_for(name)).unwrap().holidays(DEFAULT_THROUGH));
    body
}

/// The byte range of the JSON array that follows `"calendars":`, skipping strings.
fn calendars_span(text: &str) -> (usize, usize) {
    let key = text.find("\"calendars\": [").expect("a calendars array");
    let start = key + "\"calendars\": ".len();
    let (mut depth, mut in_string, mut escaped) = (0i32, false, false);
    for (offset, ch) in text[start..].char_indices() {
        if in_string {
            if escaped { escaped = false } else if ch == '\\' { escaped = true } else if ch == '"' { in_string = false }
            continue;
        }
        match ch {
            '"' => in_string = true,
            '[' | '{' => depth += 1,
            ']' | '}' => { depth -= 1; if depth == 0 { return (start, start + offset + 1); } }
            _ => {}
        }
    }
    panic!("unbalanced calendars array");
}

#[test]
fn bundled_calendars_follow_their_holiday_sets() {
    let bless = std::env::var_os("BLESS_CALENDARS").is_some();
    for path in fixtures() {
        let text = std::fs::read_to_string(&path).unwrap();
        let document: Value = serde_json::from_str(&text).unwrap();
        let Some(calendars) = document["calendars"].as_array() else { continue };
        let want: Vec<Value> = calendars.iter().map(expected).collect();
        if bless {
            let (start, end) = calendars_span(&text);
            let indent = "  "; // `calendars` is a top-level key
            let pretty = serde_json::to_string_pretty(&want).unwrap().replace('\n', &format!("\n{indent}"));
            std::fs::write(&path, format!("{}{}{}", &text[..start], pretty, &text[end..])).unwrap();
            continue;
        }
        assert_eq!(calendars, &want, "{} has calendars that differ from their holiday sets; rerun with BLESS_CALENDARS=1", path.display());
    }
}
```

- [ ] **Step 2: Run it and see it fail**: `CARGO_BUILD_JOBS=4 cargo test --manifest-path engine/Cargo.toml bundled_calendars_follow -- --test-threads=4`.
- [ ] **Step 3: Bless**: `BLESS_CALENDARS=1 CARGO_BUILD_JOBS=4 cargo test --manifest-path engine/Cargo.toml bundled_calendars_follow -- --test-threads=4`, then rerun without the variable; it passes. Check `git diff --stat engine/fixtures` touches only configuration files, and `git diff engine/fixtures | grep '^[-+]' | grep -v holidays\|description\|value\|is_default\|name\|weekends\|[{}],*$` shows nothing outside calendars.
- [ ] **Step 4: Switch the catalog builders**: in each `engine/src/tests/catalog/p*.rs`, replace the hand-built calendars (`let mut us = Calendar::new("US", true); us.add(...)`) with `let us = crate::holidays::calendar("us-federal-reserve", "US", true);` (same name and `is_default`; for `IL` the set already carries its weekend). Keep the comments that explain which holiday a scenario relies on, as comments on the asserts. Run `CARGO_BUILD_JOBS=4 cargo test --manifest-path engine/Cargo.toml fixture_matches_the_catalog -- --test-threads=4`; all pass without `UPDATE_CATALOG`.
- [ ] **Step 5: Run the whole Rust suite**: `CARGO_BUILD_JOBS=4 cargo test --manifest-path engine/Cargo.toml -- --test-threads=4`. For **each** failure: find which new holiday moved the business day (compare the dates involved with the set output), confirm the new figure is the correct consequence (not a bug), update the assertion, and append a row to the spec appendix table: `| test | old figure | new figure | which holiday moved which date |`. Do not change a scenario's inputs to dodge a change unless the scenario's stated point no longer holds; if so, say why in the appendix. Known expected movers: `regression.rs` `branch_fixture` holiday count and range (the line with `"holidays": 3`), `SEEDED` amounts, the credit card (2027-06-18 and 2027-12-24 are no longer holidays).
- [ ] **Step 6: Run the whole Rust suite again**; it passes.
- [ ] **Step 7: Commit** — "Ship calendars with holidays through 2066" (fixtures, tests, appendix).

---

### Task 5: Returning browsers

**Files:**
- Modify: `engine/src/repo/mod.rs` (trait `Calendars`: add `ensure_calendar`), `engine/src/repo/sqlite.rs` (implement; change `refresh_presentation`), `engine/src/repo/contract.rs` (contract test), `engine/src/service.rs` (`top_up_calendars`, call it in `ensure_seeded`)
- Test: `engine/src/tests/service.rs`

**Interfaces:**
- Produces: `async fn ensure_calendar(&self, body: Value) -> RepoResult<String>` on `Calendars`: the revision id of a calendar revision in `body["name"]`'s lineage whose body equals `body`, inserting one (base = the lineage's latest) when none exists. It is `resolve_calendar(&tx, &CalendarRef::Body(body))` in an immediate transaction.

- [ ] **Step 1: Failing contract test** in `engine/src/repo/contract.rs` (follow the file's existing test pattern and register it in its test list): insert a calendar `calendar("US", &["2027-05-31"])` via `insert_calendar`; `ensure_calendar(calendar("US", &["2027-05-31", "2027-07-05"]))` returns a new id whose record has `number == 2` and `base_revision == Some(first id)`; calling it again with the same body returns the same id and the lineage still has 2 revisions; `ensure_calendar` of the first body returns the first id.
- [ ] **Step 2: Failing service test** in `engine/src/tests/service.rs` — "a returning workspace gets the bundled calendars as new revisions and keeps its revisions":
  1. `let store = Arc::new(SqliteStore::in_memory().unwrap()); let service = Service::new(store.clone());`
  2. Simulate an older release: insert the bundled everyday-checking revision with its old calendar. Read `seed::BUNDLES` entry `catalog/01-everyday-checking.json`, set `configuration["calendars"] = json!([{ "name": "US", "is_default": true, "holidays": [{ "description": "Memorial Day", "value": "2027-05-31" }] }])`, and `store.insert_account_type(NewAccountType { revision: Some(<that bundle's revision id, via revision_of(&bundle.seeds())>), configuration, descriptor: describe(..), presentation: Some(json!({})), lineage: lineage_of(..), base_revision: None, note: None, calendars: embedded_calendars(..) })`. Then `store.mark_seeded()`.
  3. `block_on(service.ensure_seeded())`.
  4. Assert: the stored revision's `configuration["calendars"][0]["holidays"]` still has 1 entry and its binding still names US revision 1; the US lineage now has a revision whose body equals `holidays::calendar("us-federal-reserve", "US", true)` serialized; the stored presentation equals the bundle's presentation (refresh ignores calendars); a second `ensure_seeded` adds no calendar revision (count `store.calendars()` before and after).
  Make the needed `service.rs` helpers `pub(crate)` if the test cannot reach them.
- [ ] **Step 3: Run** `CARGO_BUILD_JOBS=4 cargo test --manifest-path engine/Cargo.toml returning -- --test-threads=4` and the contract test — expect failures.
- [ ] **Step 4: Implement**:
  - `sqlite.rs` `ensure_calendar`: open an immediate transaction, `resolve_calendar(&tx, &CalendarRef::Body(body))`, commit, return the id.
  - `sqlite.rs` `refresh_presentation`: compare `without_calendars(parse(stored)?) != without_calendars(configuration.clone())` where `fn without_calendars(mut v: Value) -> Value { if let Some(o) = v.as_object_mut() { o.remove("calendars"); } v }`. Update the trait doc comment in `repo/mod.rs`.
  - `service.rs`:
    ```rust
    /// Adds each bundled calendar body to its lineage when no revision has that body, so a
    /// workspace seeded by an older release sees the bundled holidays. Bound revisions and
    /// their accounts are left alone: an account refuses calendars it was not opened with.
    async fn top_up_calendars(&self) -> ApiResult<()> {
        for bundle in seed::BUNDLES {
            let configuration: Value = serde_json::from_str(bundle.configuration).map_err(|_| ApiError::internal())?;
            for body in configuration["calendars"].as_array().into_iter().flatten() {
                let body = normalised(body).map_err(|_| ApiError::internal())?;
                self.store.ensure_calendar(body).await?;
            }
        }
        Ok(())
    }
    ```
    In `ensure_seeded`'s `is_seeded` branch call `self.top_up_calendars().await?;` after `refresh_presentations()` and before `top_up()`.
- [ ] **Step 5: Run** the two tests, then the full Rust suite and the wasm contract test: `CARGO_BUILD_JOBS=4 cargo test --manifest-path engine/Cargo.toml -- --test-threads=4` and `CARGO_BUILD_JOBS=4 cargo test --locked --manifest-path engine/Cargo.toml --target wasm32-unknown-unknown --lib repository_contract` (expect `1 passed`).
- [ ] **Step 6: Commit** — "Give returning workspaces the bundled calendars as new revisions".

---

### Task 6: Comparisons read calendar changes per date

**Files:** Modify `engine/src/service.rs` (`comparable`); Test: `engine/src/tests/service.rs`.

- [ ] **Step 1: Failing test**: publish calendar-mortgage revision 2 whose configuration adds `{ "description": "Studio holiday", "value": "2026-06-15" }` to `bank_fixture` (follow the existing test near `service.rs` test line ~1124 that adds "Studio holiday"), compare revisions 1 and 2 with the existing comparison call used by other comparison tests, and assert the configuration changes contain exactly one path starting `/configuration/calendars`, equal to `/configuration/calendars/bank_fixture/holidays/2026-06-15`, with `left == None` and `right == "Studio holiday"`.
- [ ] **Step 2: Run** it; it fails (today the paths are array indices).
- [ ] **Step 3: Implement**:
  ```rust
  /// Calendars keyed by name and holidays keyed by date, so a diff reads per date.
  fn keyed_calendars(configuration: &Value) -> Value {
      let mut configuration = configuration.clone();
      if let Some(calendars) = configuration["calendars"].as_array() {
          let keyed: serde_json::Map<String, Value> = calendars.iter().map(|calendar| {
              let mut body = calendar.clone();
              if let Some(holidays) = calendar["holidays"].as_array() {
                  body["holidays"] = Value::Object(holidays.iter().map(|h| (
                      h["value"].as_str().unwrap_or_default().to_owned(), h["description"].clone())).collect());
              }
              if let Some(o) = body.as_object_mut() { o.remove("name"); }
              (calendar["name"].as_str().unwrap_or_default().to_owned(), body)
          }).collect();
          configuration["calendars"] = Value::Object(keyed);
      }
      configuration
  }
  ```
  and use `"configuration": keyed_calendars(&published["configuration"])` in `comparable`.
- [ ] **Step 4: Run** the full Rust suite; fix any existing comparison test whose expected paths were index-based (update them to the keyed form and say so in the report).
- [ ] **Step 5: Commit** — "Show calendar changes per date in comparisons".

---

### Task 7: Holiday-set API

**Files:** `engine/src/service.rs`, `engine/src/router.rs` (operation list near line 37 and the route table near line 74), `engine/src/api_error.rs` (a `holiday_set_not_found` 404 if errors are built there), `api/openapi.yaml`, `engine/src/tests/conformance.rs`, `engine/src/tests/router.rs`, `src/api/schema.d.ts` (regenerate with `bun run generate:api`), `src/account-api.ts`, `src/account-browser-api.ts`.

**Interfaces:**
- `GET /holiday-sets` → `200 [{id, label, weekends?}]` in `sets()` order.
- `GET /holiday-sets/{id}?through=YYYY` → `200 {id, label, weekends?, from: "2025-01-01", through: "YYYY-12-31", holidays: [{description, value}]}`; default 2066; a `through` that is not an integer in 2025–2099 → `422` code `invalid_parameter`, diagnostic path `/through`, detail "Choose a year from 2025 to 2099."; unknown id → `404` code `holiday_set_not_found`, detail "This holiday set is unavailable.".
- TypeScript (export from `src/account-api.ts`, using the generated schema types where the file already does so):
  ```ts
  export type HolidaySetSummary = { id: string; label: string; weekends?: number };
  export type HolidaySet = HolidaySetSummary & { from: string; through: string; holidays: { description: string; value: string }[] };
  listHolidaySets(): Promise<HolidaySetSummary[]>;
  getHolidaySet(id: string, through?: number): Promise<HolidaySet>;
  ```

- [ ] **Step 1: Failing tests**: in `engine/src/tests/router.rs`, GET `/holiday-sets` lists 8 sets with `us-federal-reserve` first; GET `/holiday-sets/il-bank-of-israel` has `weekends: 48`, `through: "2066-12-31"` and its last holiday in 2066; `?through=2070` ends in 2070; `?through=2024` and `?through=x` are 422 with `/through`; `/holiday-sets/nope` is 404. In `conformance.rs`, add both operations the way the other GET operations are exercised so the document and router stay in step (`the_document_and_the_router_serve_the_same_operations` will fail until the spec has them).
- [ ] **Step 2: Run** `CARGO_BUILD_JOBS=4 cargo test --manifest-path engine/Cargo.toml holiday_set -- --test-threads=4` and the conformance tests; they fail.
- [ ] **Step 3: Implement** service functions `list_holiday_sets() -> Vec<Value>` and `holiday_set(id: &str, through: Option<&str>) -> ApiResult<Value>`, router handlers following `list_calendars` / `get_calendar` (use `parameter(&query, "through")`), the OpenAPI paths and schemas (`HolidaySetSummary`, `HolidaySet`; responses 200/404/405/422 reusing the file's shared responses), then `bun run generate:api`, then the TS client methods (`client.GET('/holiday-sets')`, `client.GET('/holiday-sets/{id}', { params: { path: { id }, query: through !== undefined ? { through } : {} } })`).
- [ ] **Step 4: Run** the Rust suite, `bun run lint:api`, `bunx tsc --noEmit`, `bun test src`. All pass.
- [ ] **Step 5: Commit** — "Serve holiday sets through the API".

---

### Task 8: Product Studio

**Files:** `src/lib/calendar-days.ts`, `src/lib/calendar-days.test.ts`, `src/components/studio/calendar-revision.tsx`, `src/components/studio/calendar-list.tsx`, `e2e/studio.spec.ts`, and the app stylesheet only if a new class is needed.

**Interfaces:** Consumes `api.listHolidaySets`, `api.getHolidaySet`, `api.publishCalendar`, `describePublishFailure`, `studioCalendarPath`. Produces in `calendar-days.ts`:
```ts
export const HOLIDAYS_THROUGH_AT_LEAST = 2066;
/** Years that have holidays, ascending, with counts. */
export function holidayYears(holidays: Holiday[]): { year: number; count: number }[];
/** `current` plus each date of `added` it lacks; existing dates keep their descriptions. Sorted by date. */
export function mergeHolidays(current: Holiday[], added: Holiday[]): Holiday[];
/** The last year to fill: max(2066, this year + 40), at most 2099. */
export function holidayThrough(today?: Date): number;
```

- [ ] **Step 1: Failing bun tests** in `src/lib/calendar-days.test.ts`:
  ```ts
  test('holidayYears groups by year', () => {
    expect(holidayYears([{ description: 'a', value: '2025-01-01' }, { description: 'b', value: '2025-12-25' }, { description: 'c', value: '2027-01-01' }]))
      .toEqual([{ year: 2025, count: 2 }, { year: 2027, count: 1 }]);
  });
  test('mergeHolidays adds missing dates and keeps descriptions', () => {
    expect(mergeHolidays([{ description: 'Mine', value: '2027-01-01' }],
      [{ description: "New Year's Day", value: '2027-01-01' }, { description: 'Easter Monday', value: '2027-03-29' }]))
      .toEqual([{ description: 'Mine', value: '2027-01-01' }, { description: 'Easter Monday', value: '2027-03-29' }]);
  });
  test('holidayThrough', () => {
    expect(holidayThrough(new Date(2026, 11, 14))).toBe(2066);
    expect(holidayThrough(new Date(2030, 0, 1))).toBe(2070);
    expect(holidayThrough(new Date(2080, 0, 1))).toBe(2099);
  });
  ```
- [ ] **Step 2: Run** `bun test src/lib/calendar-days.test.ts`; fails. **Step 3:** implement; passes.
- [ ] **Step 4: Calendar revision page** (`calendar-revision.tsx`):
  - State `year` (number): on load, this year if it has holidays, else the first holiday year, else this year. A `<select aria-label="Year">` lists `holidayYears(holidays)` as `"2027 (11)"`. The table shows only that year's rows; the `Calendar` is controlled with `month={new Date(year, 0, 1)}` reset when `year` changes and `onMonthChange` updating a local month state (so the month buttons still work and moving into another year moves the select).
  - Facts: `<dt>Holidays</dt><dd>{count}, {first year}–{last year}</dd>`; when the last year is below `HOLIDAYS_THROUGH_AT_LEAST`, a hint `Holidays end in {last year}. Add a holiday set to extend them.`
  - "Add holidays from a set": `<select aria-label="Holiday set">` from `api.listHolidaySets()` and `<Button>Add holidays</Button>` that calls `api.getHolidaySet(id, holidayThrough())` and `setHolidays(current => mergeHolidays(current, set.holidays))`. Publish is unchanged.
  - Empty year message stays "No holidays. Click a day to add one."
- [ ] **Step 5: Calendars page** (`calendar-list.tsx`): a panel "New calendar" with `<input aria-label="Calendar name">`, `<select aria-label="Holiday set">` (default the first set), `<input type="checkbox">` labelled "Default calendar", and `<Button>Create calendar</Button>` (disabled while the name is blank or busy). Create: `const set = await api.getHolidaySet(id, holidayThrough())`, `const created = await api.publishCalendar({ name: name.trim(), is_default, ...(set.weekends !== undefined && { weekends: set.weekends }), holidays: set.holidays })`, then `window.location.hash = studioCalendarPath(created.revision)`. Failures through `describePublishFailure(failure, 'calendar')` and `PublishErrors`, as on the revision page.
- [ ] **Step 6: Browser tests** (`e2e/studio.spec.ts`):
  - Update the existing calendar test: after opening "Bank fixture", choose Year 2026 (`selectOption({ label: /^2026/ })`), click next month 5 times to June 2026, and keep the rest.
  - New test "a new calendar is filled with holidays through 2066": on `#/studio/calendars`, fill "Calendar name" with `studio_us`, choose "United States — Federal Reserve", Create, expect heading `Studio us · revision 1` (check `displayModelName` for the exact casing and adjust), choose Year 2066, expect the table to contain `2066-12-25`, expect the facts to contain `2025–`.
  - New test "a seeded calendar has holidays through 2066": open "Bank fixture", the Year select has an option starting `2066`.
- [ ] **Step 7: Run** `bunx tsc --noEmit`, `bun test src`, `bun run build:engine` (needed before e2e, the e2e server serves `public/engine`), `bunx playwright test e2e/studio.spec.ts --project chromium`. All pass.
- [ ] **Step 8: Commit** — "Group holidays by year and fill calendars from holiday sets in the Studio".

---

### Task 9: Whole-suite verification and pinned browser figures

- [ ] **Step 1:** `CARGO_BUILD_JOBS=4 cargo test --locked --manifest-path engine/Cargo.toml -- --test-threads=4`, the wasm contract test, `bun test src`, `bunx tsc --noEmit`, `bun run lint:api`, `bun run build:engine`, `bunx playwright test --project chromium`.
- [ ] **Step 2:** For each failing browser assertion that pins a figure: confirm the cause is a new holiday (same method as Task 4 Step 5), update it, and add it to the spec appendix. Rerun the Chromium suite until green.
- [ ] **Step 3:** Commit — "Update pinned browser figures for the full holiday calendars".
