use crate::chart::{Inputs, build, points};
use crate::presentation::model::Chart;
use serde_json::{Value, json};
use transaction_rules::Date;

fn d(text: &str) -> Date {
    text.parse().unwrap()
}

#[test]
fn points_run_from_opening_through_month_ends_and_the_business_date() {
    let (dates, granularity) = points(d("2026-01-15"), Some(d("2026-03-10")), d("2026-03-10"));
    assert_eq!(granularity, "month");
    assert_eq!(
        dates,
        vec![
            d("2026-01-15"),
            d("2026-01-31"),
            d("2026-02-28"),
            d("2026-03-10")
        ]
    );
}

#[test]
fn more_than_sixty_month_ends_become_year_ends() {
    let (dates, granularity) = points(d("2026-01-15"), Some(d("2026-12-31")), d("2056-01-15"));
    assert_eq!(granularity, "year");
    assert_eq!(dates.first(), Some(&d("2026-01-15")));
    assert!(dates.contains(&d("2026-12-31")));
    assert_eq!(dates.last(), Some(&d("2056-01-15")));
    assert!(dates.len() <= 61);
}

fn row(kind: &str, date: &str, amount: &str, principal: &str) -> Value {
    json!({ "type": kind, "valueDate": date, "amount": amount, "positions": {}, "reportedPositions": { "principal": principal } })
}

fn mortgage_chart() -> Chart {
    serde_json::from_value(json!({
        "future": { "until": "end_date" },
        "areas": [
            { "id": "principal", "label": "Principal repaid", "add": ["redemption"], "subtract": ["interestCapitalized"] },
            { "id": "interest", "label": "Interest paid", "add": ["interestCapitalized"] }
        ],
        "lines": [ { "id": "balance", "label": "Balance", "positions": ["principal"] } ],
        "scales": "shared"
    })).unwrap()
}

#[test]
fn areas_accumulate_and_lines_carry_forward_across_posted_and_projected_rows() {
    let chart = mortgage_chart();
    let posted = vec![
        row("advance", "2026-01-15", "1000", "1000"),
        row("interestCapitalized", "2026-02-15", "5", "1005"),
        row("redemption", "2026-02-15", "105", "900"),
    ];
    let projected = vec![
        row("interestCapitalized", "2026-03-15", "4.5", "904.5"),
        row("redemption", "2026-03-15", "105", "799.5"),
    ];
    let body = build(Inputs {
        chart: &chart,
        posted: &posted,
        projected: &projected,
        opened: d("2026-01-15"),
        business: Some(d("2026-02-20")),
        last: d("2026-03-31"),
        limit: None,
    });
    let values = |date: &str| {
        body["points"]
            .as_array()
            .unwrap()
            .iter()
            .find(|p| p["date"] == date)
            .unwrap_or_else(|| panic!("no point {date}"))
            .clone()
    };
    assert_eq!(
        values("2026-01-15")["values"],
        json!({ "principal": "0", "interest": "0", "balance": "1000" })
    );
    assert_eq!(
        values("2026-02-20")["values"],
        json!({ "principal": "100", "interest": "5", "balance": "900" })
    );
    assert_eq!(values("2026-02-20")["projected"], false);
    assert_eq!(
        values("2026-03-31")["values"],
        json!({ "principal": "200.5", "interest": "9.5", "balance": "799.5" })
    );
    assert_eq!(values("2026-03-31")["projected"], true);
    assert_eq!(body["granularity"], "month");
    assert_eq!(body["businessDate"], "2026-02-20");
    assert_eq!(
        body["series"][0],
        json!({ "id": "principal", "label": "Principal repaid", "kind": "area", "below": false })
    );
    assert_eq!(
        body["series"][2],
        json!({ "id": "balance", "label": "Balance", "kind": "line" })
    );
}

#[test]
fn a_projected_row_on_or_before_the_business_date_is_not_counted_twice() {
    let chart = mortgage_chart();
    let posted = vec![row("redemption", "2026-02-15", "100", "900")];
    let projected = vec![row("redemption", "2026-02-15", "100", "900")];
    let body = build(Inputs {
        chart: &chart,
        posted: &posted,
        projected: &projected,
        opened: d("2026-01-15"),
        business: Some(d("2026-02-20")),
        last: d("2026-02-28"),
        limit: None,
    });
    let last = body["points"].as_array().unwrap().last().unwrap();
    assert_eq!(last["values"]["principal"], "100");
}

#[test]
fn a_forecast_account_is_projected_after_opening() {
    let chart = mortgage_chart();
    let projected = vec![row("redemption", "2026-02-15", "100", "900")];
    let body = build(Inputs {
        chart: &chart,
        posted: &[],
        projected: &projected,
        opened: d("2026-01-15"),
        business: None,
        last: d("2026-02-28"),
        limit: None,
    });
    let flags: Vec<bool> = body["points"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["projected"].as_bool().unwrap())
        .collect();
    assert_eq!(flags, vec![false, true, true]);
    assert!(body["businessDate"].is_null());
}

#[test]
fn a_limit_is_a_flat_series() {
    let chart: Chart = serde_json::from_value(json!({ "lines": [ { "id": "balance", "label": "Balance", "positions": ["principal"] } ], "limit": "credit_limit", "scales": "shared" })).unwrap();
    let body = build(Inputs {
        chart: &chart,
        posted: &[],
        projected: &[],
        opened: d("2026-01-01"),
        business: Some(d("2026-01-31")),
        last: d("2026-01-31"),
        limit: Some("5000".into()),
    });
    assert_eq!(
        body["series"][1],
        json!({ "id": "limit", "label": "Limit", "kind": "limit" })
    );
    assert!(
        body["points"]
            .as_array()
            .unwrap()
            .iter()
            .all(|p| p["values"]["limit"] == "5000")
    );
}

#[test]
fn year_granularity_keeps_a_mid_year_business_date() {
    let (dates, granularity) = points(d("2026-01-15"), Some(d("2027-06-10")), d("2056-01-15"));
    assert_eq!(granularity, "year");
    assert!(dates.contains(&d("2027-06-10")));
}

#[test]
fn a_reported_position_wins_over_a_position_of_the_same_name() {
    let chart = mortgage_chart();
    let posted = vec![json!({
        "type": "advance", "valueDate": "2026-01-15", "amount": "1000",
        "positions": { "principal": "111" },
        "reportedPositions": { "principal": "1000" }
    })];
    let body = build(Inputs {
        chart: &chart,
        posted: &posted,
        projected: &[],
        opened: d("2026-01-15"),
        business: Some(d("2026-01-31")),
        last: d("2026-01-31"),
        limit: None,
    });
    let last = body["points"].as_array().unwrap().last().unwrap();
    assert_eq!(last["values"]["balance"], "1000");
}

#[test]
fn a_line_before_any_row_reads_zero() {
    let chart = mortgage_chart();
    let posted = vec![row("advance", "2026-02-15", "1000", "1000")];
    let body = build(Inputs {
        chart: &chart,
        posted: &posted,
        projected: &[],
        opened: d("2026-01-15"),
        business: Some(d("2026-02-28")),
        last: d("2026-02-28"),
        limit: None,
    });
    assert_eq!(body["points"][0]["values"]["balance"], "0");
}

#[test]
fn a_row_with_an_invalid_value_date_is_skipped() {
    let chart = mortgage_chart();
    let posted = vec![
        row("redemption", "not-a-date", "50", "950"),
        row("redemption", "2026-02-15", "100", "900"),
    ];
    let body = build(Inputs {
        chart: &chart,
        posted: &posted,
        projected: &[],
        opened: d("2026-01-15"),
        business: Some(d("2026-02-28")),
        last: d("2026-02-28"),
        limit: None,
    });
    let last = body["points"].as_array().unwrap().last().unwrap();
    assert_eq!(last["values"]["principal"], "100");
}

#[test]
fn a_last_date_before_opening_gives_one_point_at_opening() {
    let (dates, _) = points(d("2026-03-15"), Some(d("2026-02-01")), d("2026-01-01"));
    assert_eq!(dates, vec![d("2026-03-15")]);
}
