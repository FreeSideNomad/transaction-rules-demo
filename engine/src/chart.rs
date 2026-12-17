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
    let mut rows: Vec<(Date, &Value)> = dated(posted)
        .into_iter()
        .filter(|(date, _)| business.is_some_and(|b| *date <= b))
        .collect();
    let after_business = business.map(|b| b.tomorrow().unwrap_or(b));
    rows.extend(
        dated(projected)
            .into_iter()
            .filter(|(date, _)| business.is_none_or(|b| *date >= b))
            .map(|(date, row)| (after_business.map_or(date, |next| date.max(next)), row)),
    );
    rows.sort_by_key(|(date, _)| *date);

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
            for source in [&row["positions"], &row["reportedPositions"]] {
                if let Some(map) = source.as_object() {
                    for (name, value) in map {
                        known.insert(name.clone(), decimal(value));
                    }
                }
            }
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
