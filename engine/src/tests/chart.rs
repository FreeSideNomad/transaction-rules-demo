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
fn a_projected_row_on_the_business_date_counts_after_it() {
    // A live projection holds only postings not yet made: on the business date, those of
    // its end of day. They belong after the business-date point, not before it.
    let chart = mortgage_chart();
    let posted = vec![row("redemption", "2026-02-20", "100", "900")];
    let projected = vec![row("interestCapitalized", "2026-02-20", "7", "907")];
    let body = build(Inputs {
        chart: &chart,
        posted: &posted,
        projected: &projected,
        opened: d("2026-01-15"),
        business: Some(d("2026-02-20")),
        last: d("2026-02-28"),
        limit: None,
    });
    let points = body["points"].as_array().unwrap();
    let today = points.iter().find(|p| p["date"] == "2026-02-20").unwrap();
    assert_eq!(today["values"]["interest"], "0");
    assert_eq!(today["values"]["balance"], "900");
    let last = points.last().unwrap();
    assert_eq!(last["values"]["interest"], "7");
    assert_eq!(last["values"]["balance"], "907");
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

use crate::presentation::model::Mode;
use crate::presentation::recipe::OpeningForm;
use crate::service::{OpeningRequest, Service};
use futures::executor::block_on;
use std::sync::{Arc, OnceLock};

fn service() -> &'static Service {
    static SERVICE: OnceLock<Service> = OnceLock::new();
    SERVICE.get_or_init(|| {
        let service = Service::new(Arc::new(crate::tests::seeded_store()));
        block_on(service.ensure_seeded()).unwrap();
        service
    })
}

#[test]
fn a_live_mortgage_chart_runs_from_opening_to_maturity_with_today_between() {
    let body = block_on(service().account_chart("fixed-mortgage")).unwrap();
    let points = body["points"].as_array().unwrap();
    assert_eq!(points.first().unwrap()["date"], "2026-01-15");
    assert_eq!(points.last().unwrap()["date"], "2056-01-15");
    assert!(
        points
            .iter()
            .any(|p| p["date"] == "2026-12-31" && p["projected"] == false)
    );
    assert_eq!(body["granularity"], "year");
    let first_projected = points.iter().position(|p| p["projected"] == true).unwrap();
    assert!(
        points[first_projected..]
            .iter()
            .all(|p| p["projected"] == true)
    );
}

fn amount(value: &Value) -> rust_decimal::Decimal {
    value.as_str().unwrap().parse().unwrap()
}

#[test]
fn a_live_mortgage_balance_is_continuous_at_the_business_date_and_paid_off_at_maturity() {
    let account = block_on(service().get_account("fixed-mortgage")).unwrap();
    let principal = account["record"]["snapshot"]["positions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["name"] == "principal")
        .unwrap()["amount"]
        .clone();
    let body = block_on(service().account_chart("fixed-mortgage")).unwrap();
    let points = body["points"].as_array().unwrap();
    let today = points.iter().find(|p| p["date"] == "2026-12-31").unwrap();
    assert_eq!(amount(&today["values"]["balance"]), amount(&principal));
    let first_projected = points.iter().find(|p| p["projected"] == true).unwrap();
    let step = amount(&today["values"]["balance"]) - amount(&first_projected["values"]["balance"]);
    // One year of instalments repays principal, but never more than the balance.
    assert!(step > rust_decimal::Decimal::ZERO && step < amount(&principal));
    let at_maturity = amount(&points.last().unwrap()["values"]["balance"]);
    assert!(
        at_maturity.abs() < rust_decimal::Decimal::ONE,
        "{at_maturity}"
    );
}

#[test]
fn projected_running_positions_end_at_the_forecast_positions() {
    let account = block_on(service().get_account("fixed-mortgage")).unwrap();
    let revision = account["record"]["revision"].as_i64().unwrap();
    let forecast = block_on(service().preview_action(
        "fixed-mortgage",
        revision,
        json!({ "kind": "forecast", "to": "2056-01-15" }),
    ))
    .unwrap();
    let ending = forecast["snapshot"]["projection"]["positions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["name"] == "principal")
        .unwrap()["amount"]
        .clone();
    let body = block_on(service().account_chart("fixed-mortgage")).unwrap();
    let last = body["points"].as_array().unwrap().last().unwrap().clone();
    assert_eq!(amount(&last["values"]["balance"]), amount(&ending));
}

/// The bundled card has no chart until every type gets one, so this publishes a copy
/// of the card whose document has an open-ended chart with a limit, and opens it live.
fn charted_card() -> &'static str {
    static ID: OnceLock<String> = OnceLock::new();
    ID.get_or_init(|| {
        let configuration: Value =
            serde_json::from_str(include_str!("../../fixtures/credit-card.json")).unwrap();
        let mut presentation: Value =
            serde_json::from_str(include_str!("../../fixtures/credit-card.presentation.json"))
                .unwrap();
        presentation["overview"]["chart"] = json!({
            "areas": [{ "id": "spent", "label": "Purchases", "add": ["purchase"] }],
            "lines": [{ "id": "owed", "label": "Purchases owed", "positions": ["purchases"] }],
            "limit": "credit_limit",
            "scales": "shared"
        });
        let published = block_on(service().publish_type(super::service::publication(
            configuration,
            Some(presentation),
        )))
        .unwrap();
        let revision = published["product_revision"].as_str().unwrap();
        let form = OpeningRequest::Form(OpeningForm {
            mode: Some(Mode::Live),
            opened_on: "2026-01-01".into(),
            currency: None,
            calendars: None,
            values: [("credit_limit", "5000"), ("min_due_floor", "25")]
                .iter()
                .map(|(k, v)| (k.to_string(), v.to_string()))
                .collect(),
        });
        let preview = block_on(service().preview_opening(revision, form)).unwrap();
        let opened =
            block_on(service().open_account("Charted card", preview["id"].as_str().unwrap(), None))
                .unwrap();
        let id = opened["id"].as_str().unwrap().to_owned();
        for action in [
            json!({ "kind": "post", "transaction_type": "purchase", "amount": "600", "value_date": "2026-01-01" }),
            json!({ "kind": "advance", "to": "2026-03-10" }),
        ] {
            let revision = block_on(service().get_account(&id)).unwrap()["record"]["revision"]
                .as_i64()
                .unwrap();
            let preview = block_on(service().preview_action(&id, revision, action)).unwrap();
            block_on(service().apply_action(&id, revision, preview["id"].as_str().unwrap()))
                .unwrap();
        }
        id
    })
}

#[test]
fn an_open_ended_chart_stops_at_the_business_date() {
    let body = block_on(service().account_chart(charted_card())).unwrap();
    assert_eq!(body["businessDate"], "2026-03-10");
    assert_eq!(body["granularity"], "month");
    let last = body["points"].as_array().unwrap().last().unwrap().clone();
    assert_eq!(last["values"]["spent"], "600");
    assert_eq!(last["values"]["limit"], "5000");
    let points = body["points"].as_array().unwrap();
    assert_eq!(points.last().unwrap()["date"], body["businessDate"]);
    assert!(points.iter().all(|p| p["projected"] == false));
}

#[test]
fn a_chart_request_leaves_the_account_unchanged() {
    let before = block_on(service().get_account("calendar-mortgage")).unwrap();
    let postings =
        block_on(service().postings("calendar-mortgage", 0, u64::MAX)).unwrap()["total"].clone();
    block_on(service().account_chart("calendar-mortgage")).unwrap();
    let after = block_on(service().get_account("calendar-mortgage")).unwrap();
    assert_eq!(before["record"]["revision"], after["record"]["revision"]);
    assert_eq!(before["record"]["snapshot"], after["record"]["snapshot"]);
    assert_eq!(
        postings,
        block_on(service().postings("calendar-mortgage", 0, u64::MAX)).unwrap()["total"]
    );
}

#[test]
fn unknown_accounts_and_types_without_a_chart_are_not_found() {
    let missing = block_on(service().account_chart("nope")).unwrap_err();
    assert_eq!(
        (missing.status.as_u16(), missing.code),
        (404, "account_not_found")
    );
}

#[test]
#[ignore]
fn time_the_longest_chart() {
    block_on(service().account_chart("fixed-mortgage")).unwrap();
    let started = std::time::Instant::now();
    for _ in 0..10 {
        block_on(service().account_chart("fixed-mortgage")).unwrap();
    }
    println!(
        "mean account_chart(fixed-mortgage): {:?}",
        started.elapsed() / 10
    );
}

#[test]
fn an_end_of_day_instalment_on_maturity_day_is_counted() {
    // The personal loan's last instalment posts at the end of its maturity day.
    let body = block_on(service().account_chart("personal-loan")).unwrap();
    let last = body["points"].as_array().unwrap().last().unwrap().clone();
    assert_eq!(
        amount(&last["values"]["balance"]),
        rust_decimal::Decimal::ZERO
    );
}

#[test]
fn a_forecast_mortgage_runs_its_running_balance_from_zero_to_zero() {
    let body = block_on(service().account_chart("fixed-mortgage-forecast")).unwrap();
    assert!(body["businessDate"].is_null());
    let points = body["points"].as_array().unwrap();
    assert_eq!(points[0]["projected"], false);
    assert!(points[1..].iter().all(|p| p["projected"] == true));
    assert!(amount(&points[1]["values"]["balance"]) > rust_decimal::Decimal::ZERO);
    let last = points.last().unwrap();
    assert_eq!(
        amount(&last["values"]["balance"]),
        rust_decimal::Decimal::ZERO
    );
    assert_eq!(last["values"]["principal"], "500000");
}
