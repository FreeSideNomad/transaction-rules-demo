//! Account chart points: cumulative flows and balances by date, from posting rows.

use crate::presentation::model::{Chart, Scales};
use rust_decimal::Decimal;
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;
use std::str::FromStr;
use transaction_rules::Date;

const MAX_MONTHS: usize = 60;

pub(crate) struct Inputs<'a> {
    pub chart: &'a Chart,
    pub posted: &'a [Value],
    pub projected: &'a [Value],
    pub opened: Date,
    pub business: Option<Date>,
    pub last: Date,
    pub limit: Option<String>,
}

/// Point dates from `opened` to `last`: month ends, or year ends past sixty months,
/// always including the business date.
pub(crate) fn points(
    opened: Date,
    business: Option<Date>,
    last: Date,
) -> (Vec<Date>, &'static str) {
    let last = last.max(opened);
    let months = month_ends(opened, last);
    let (mut dates, granularity) = if months.len() > MAX_MONTHS {
        (
            months
                .into_iter()
                .filter(|date| is_year_end(*date))
                .collect::<Vec<_>>(),
            "year",
        )
    } else {
        (months, "month")
    };
    dates.push(opened);
    dates.push(last);
    if let Some(business) = business.filter(|b| *b > opened && *b < last) {
        dates.push(business);
    }
    dates.sort();
    dates.dedup();
    (dates, granularity)
}

fn decimal(value: &Value) -> Decimal {
    value
        .as_str()
        .and_then(|text| Decimal::from_str(text).ok())
        .unwrap_or_default()
}

fn text(value: Decimal) -> String {
    value.normalize().to_string()
}

/// Last day of every month whose end is after `opened` and on or before `last`.
fn month_ends(opened: Date, last: Date) -> Vec<Date> {
    let mut out = Vec::new();
    let mut month = opened.first_of_month();
    while month <= last {
        let end = month.last_of_month();
        if end > opened && end <= last {
            out.push(end);
        }
        match month.checked_add(jiff::Span::new().months(1)) {
            Ok(next) => month = next,
            Err(_) => break,
        }
    }
    out
}

fn is_year_end(date: Date) -> bool {
    date.month() == 12 && date.day() == 31
}

/// The positions a row sets: its running totals, then what the engine reports for the
/// positions no running total covers. An adjustment's reported positions are those after
/// the whole replay, not on its value date, so they are left out.
fn reported(row: &Value, totals: Option<&Map<String, Value>>) -> BTreeMap<String, Decimal> {
    let mut out: BTreeMap<String, Decimal> = totals
        .into_iter()
        .flatten()
        .map(|(name, value)| (name.clone(), decimal(value)))
        .collect();
    if row["adjustment"] != true {
        if let Some(map) = row["reportedPositions"].as_object() {
            for (name, value) in map {
                if totals.is_none_or(|totals| !totals.contains_key(name)) {
                    out.insert(name.clone(), decimal(value));
                }
            }
        }
    }
    out
}

/// Posted rows in value-date order, each with the positions on its value date.
///
/// A posted row's running totals are in posting order, so a back-valued posting's
/// totals include later-valued postings made before it. The running totals are rebuilt
/// in value-date order (posting order within a date) from each row's movement: the
/// change in its totals from the row posted before it. Without back-valued postings the
/// two orders agree and so do the totals.
fn valued_positions(
    posted: &[Value],
    business: Option<Date>,
) -> Vec<(Date, &Value, BTreeMap<String, Decimal>)> {
    let mut previous: BTreeMap<&str, Decimal> = BTreeMap::new();
    let mut rows = Vec::new();
    for row in posted {
        let mut moved: Vec<(&str, Decimal)> = Vec::new();
        for (name, value) in row["positions"].as_object().into_iter().flatten() {
            let value = decimal(value);
            let before = previous.insert(name.as_str(), value).unwrap_or_default();
            moved.push((name.as_str(), value.checked_sub(before).unwrap_or_default()));
        }
        let Some(date) = row["valueDate"]
            .as_str()
            .and_then(|d| d.parse::<Date>().ok())
        else {
            continue;
        };
        if business.is_some_and(|b| date <= b) {
            rows.push((date, row, moved));
        }
    }
    // Stable: posting order within a value date.
    rows.sort_by_key(|(date, _, _)| *date);
    let mut totals: BTreeMap<&str, Decimal> = BTreeMap::new();
    rows.into_iter()
        .map(|(date, row, moved)| {
            let mut running = Map::new();
            for (name, change) in moved {
                let total = totals.entry(name).or_default();
                *total = total.checked_add(change).unwrap_or(*total);
                running.insert(name.to_owned(), text(*total).into());
            }
            (date, row, reported(row, Some(&running)))
        })
        .collect()
}

pub(crate) fn build<'a>(inputs: Inputs<'a>) -> Value {
    let Inputs {
        chart,
        posted,
        projected,
        opened,
        business,
        last,
        limit,
    } = inputs;
    let (dates, granularity) = points(opened, business, last);
    // Posted rows up to the business date, then projected rows from it. A live
    // projection holds only postings not yet made, so its rows on the business date are
    // that day's end, counted from the next point on.
    let dated = |rows: &'a [Value]| -> Vec<(Date, &'a Value)> {
        rows.iter()
            .filter_map(|row| Some((row["valueDate"].as_str()?.parse().ok()?, row)))
            .collect()
    };
    let mut rows = valued_positions(posted, business);
    let after_business = business.map(|b| b.tomorrow().unwrap_or(b));
    let mut ahead: Vec<(Date, &Value)> = dated(projected)
        .into_iter()
        .filter(|(date, _)| business.is_none_or(|b| *date >= b))
        .map(|(date, row)| (after_business.map_or(date, |next| date.max(next)), row))
        .collect();
    ahead.sort_by_key(|(date, _)| *date);
    // A projection runs in date order from today's positions, so its rows' running
    // totals are already the positions on their dates.
    rows.extend(
        ahead
            .into_iter()
            .map(|(date, row)| (date, row, reported(row, row["positions"].as_object()))),
    );
    let mut sums: Vec<Decimal> = vec![Decimal::ZERO; chart.areas.len()];
    let mut known: BTreeMap<String, Decimal> = BTreeMap::new();
    let mut next = 0;
    let mut out = Vec::new();
    for date in &dates {
        while next < rows.len() && rows[next].0 <= *date {
            let row = rows[next].1;
            let kind = row["type"].as_str().unwrap_or_default();
            let amount = decimal(&row["amount"]);
            for (area, sum) in chart.areas.iter().zip(sums.iter_mut()) {
                if area.add.iter().any(|t| t == kind) {
                    *sum = sum.checked_add(amount).unwrap_or(*sum);
                }
                if area.subtract.iter().any(|t| t == kind) {
                    *sum = sum.checked_sub(amount).unwrap_or(*sum);
                }
            }
            known.extend(rows[next].2.iter().map(|(k, v)| (k.clone(), *v)));
            next += 1;
        }
        let mut values = Map::new();
        for (area, sum) in chart.areas.iter().zip(&sums) {
            values.insert(area.id.clone(), text(*sum).into());
        }
        for line in &chart.lines {
            let total = line.positions.iter().fold(Decimal::ZERO, |total, p| {
                let value = known.get(p).copied().unwrap_or_default();
                total.checked_add(value).unwrap_or(total)
            });
            values.insert(line.id.clone(), text(total).into());
        }
        if let Some(limit) = &limit {
            values.insert("limit".into(), limit.clone().into());
        }
        let projected = match business {
            Some(b) => *date > b,
            None => *date > opened,
        };
        out.push(json!({ "date": date.to_string(), "projected": projected, "values": values }));
    }

    let mut series: Vec<Value> = chart
        .areas
        .iter()
        .map(|a| json!({ "id": a.id, "label": a.label, "kind": "area", "below": a.below }))
        .collect();
    series.extend(
        chart
            .lines
            .iter()
            .map(|l| json!({ "id": l.id, "label": l.label, "kind": "line" })),
    );
    if limit.is_some() {
        series.push(json!({ "id": "limit", "label": "Limit", "kind": "limit" }));
    }
    json!({
        "businessDate": business.map(|b| b.to_string()),
        "granularity": granularity,
        "scales": match chart.scales { Scales::Shared => "shared", Scales::Separate => "separate" },
        "series": series,
        "points": out,
    })
}
