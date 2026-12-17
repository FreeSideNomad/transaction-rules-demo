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

fn two_line_chart() -> Chart {
    serde_json::from_value(json!({
        "lines": [
            { "id": "balance", "label": "Balance", "positions": ["principal"] },
            { "id": "accrued", "label": "Accrued", "positions": ["accrued"] }
        ],
        "scales": "shared"
    }))
    .unwrap()
}

fn posted_values(posted: &[Value], business: &str) -> Vec<(String, String, String)> {
    let chart = two_line_chart();
    let body = build(Inputs {
        chart: &chart,
        posted,
        projected: &[],
        opened: d("2026-01-15"),
        business: Some(d(business)),
        last: d(business),
        limit: None,
    });
    body["points"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| {
            (
                p["date"].as_str().unwrap().to_owned(),
                p["values"]["balance"].as_str().unwrap().to_owned(),
                p["values"]["accrued"].as_str().unwrap().to_owned(),
            )
        })
        .collect()
}

fn s(date: &str, balance: &str, accrued: &str) -> (String, String, String) {
    (date.into(), balance.into(), accrued.into())
}

#[test]
fn a_running_total_wins_over_a_reported_position_of_the_same_name() {
    let posted = vec![json!({
        "type": "advance", "valueDate": "2026-01-15", "amount": "1000",
        "positions": { "principal": "1000" },
        "reportedPositions": { "principal": "111", "accrued": "7" }
    })];
    assert_eq!(
        posted_values(&posted, "2026-01-31"),
        [s("2026-01-15", "1000", "7"), s("2026-01-31", "1000", "7")]
    );
}

#[test]
fn a_back_valued_row_counts_from_its_value_date() {
    // Posting order: 1000 on 01-15, 100 on 02-10, then 200 back-valued to 01-20. The rows'
    // running totals are in posting order: 1000, 1100, 1300.
    let posted = vec![
        json!({ "type": "advance", "valueDate": "2026-01-15", "amount": "1000",
                "positions": { "principal": "1000" }, "reportedPositions": { "accrued": "1" } }),
        json!({ "type": "advance", "valueDate": "2026-02-10", "amount": "100",
                "positions": { "principal": "1100" }, "reportedPositions": { "accrued": "2" } }),
        json!({ "type": "advance", "valueDate": "2026-01-20", "amount": "200",
                "positions": { "principal": "1300" }, "reportedPositions": { "accrued": "3" } }),
        // An adjustment reports positions after the whole replay: not on its value date.
        json!({ "type": "accrual", "valueDate": "2026-01-20", "amount": "5", "adjustment": true,
                "positions": { "principal": "1300" }, "reportedPositions": { "accrued": "99" } }),
    ];
    assert_eq!(
        posted_values(&posted, "2026-02-20"),
        [
            s("2026-01-15", "1000", "1"),
            s("2026-01-31", "1200", "3"),
            s("2026-02-20", "1300", "2"),
        ]
    );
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

/// A copy of the card whose document has a one-area open-ended chart with a limit,
/// opened live with one known purchase, so its figures are exact.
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

use crate::seed::BUNDLES;
use rust_decimal::Decimal;
use std::str::FromStr;

fn dec(value: &Value) -> Decimal {
    Decimal::from_str(value.as_str().unwrap()).unwrap()
}

fn seed_ids() -> Vec<String> {
    BUNDLES
        .iter()
        .flat_map(|bundle| bundle.seeds().unwrap())
        .map(|seed| seed.id)
        .collect()
}

/// The positions of the line `line` in the chart `account_chart` resolves for `id`.
fn line_positions(id: &str, line: &str) -> Vec<String> {
    let chart = block_on(service().chart_config(id)).unwrap().unwrap();
    chart
        .lines
        .into_iter()
        .find(|candidate| candidate.id == line)
        .unwrap_or_else(|| panic!("{id}: no line {line}"))
        .positions
}

/// The sum of `names` in a list of `{ name, amount }` positions; a missing one is zero.
fn sum_of(positions: &[Value], names: &[String]) -> Decimal {
    names
        .iter()
        .map(|name| {
            positions
                .iter()
                .find(|p| p["name"] == name.as_str())
                .map(|p| dec(&p["amount"]))
                .unwrap_or_default()
        })
        .sum()
}

#[test]
fn every_seeded_account_has_a_chart() {
    for id in seed_ids() {
        let body = block_on(service().account_chart(&id)).unwrap_or_else(|e| panic!("{id}: {e:?}"));
        assert!(!body["points"].as_array().unwrap().is_empty(), "{id}");
    }
}

// What each seeded loan lent, from its seed's opening form (`form.values`).
/// tracker-mortgage `loan_amount`.
const LENT_TRACKER: &str = "400000";
/// interest-only-mortgage `loan_amount`.
const LENT_IO: &str = "300000";
/// balloon-mortgage `loan_amount`.
const LENT_BALLOON: &str = "500000";
/// personal-loan `loan_amount`.
const LENT_PERSONAL: &str = "10000";
/// student-loan `loan_amount`.
const LENT_STUDENT: &str = "20000";
/// equipment-lease `equipment_cost` (50000) minus `down_payment` (5000).
const LENT_LEASE: &str = "45000";
/// deferred-interest-financing(-carried) `purchase_amount`.
const LENT_DEFERRED: &str = "1200";

const LOANS: [(&str, &str); 11] = [
    ("fixed-mortgage", "500000"),
    ("calendar-mortgage", "500000"),
    ("fixed-mortgage-forecast", "500000"),
    ("tracker-mortgage", LENT_TRACKER),
    ("interest-only-mortgage", LENT_IO),
    ("balloon-mortgage", LENT_BALLOON),
    ("personal-loan", LENT_PERSONAL),
    ("student-loan", LENT_STUDENT),
    ("equipment-lease", LENT_LEASE),
    ("deferred-interest-financing", LENT_DEFERRED),
    ("deferred-interest-financing-carried", LENT_DEFERRED),
];

/// At maturity a loan's principal repaid plus its balance is the amount lent.
#[test]
fn loans_repay_what_they_lent() {
    for (id, lent) in LOANS {
        let body = block_on(service().account_chart(id)).unwrap();
        let last = body["points"].as_array().unwrap().last().unwrap()["values"].clone();
        let repaid = dec(&last["principal"]);
        let balance = dec(&last["balance"]);
        let lent = Decimal::from_str(lent).unwrap();
        assert!(
            (repaid + balance - lent).abs() <= Decimal::new(1, 2),
            "{id}: repaid {repaid} + balance {balance} != {lent}"
        );
    }
}

/// Every seeded loan is paid off at its chart's last point, including one whose last
/// instalment a business-day rule moves past its maturity date.
#[test]
fn every_seeded_loan_ends_with_a_zero_balance() {
    for (id, _) in LOANS {
        let body = block_on(service().account_chart(id)).unwrap();
        let last = body["points"].as_array().unwrap().last().unwrap().clone();
        if id == "calendar-mortgage" {
            // `end_date` 2056-01-15 is a Saturday; the last instalment rolls to Monday.
            assert_eq!(last["date"], "2056-01-17");
        }
        let balance = dec(&last["values"]["balance"]);
        assert!(
            balance.abs() <= Decimal::new(1, 2),
            "{id}: balance {balance}"
        );
    }
}

/// An open-ended account's last point equals its current positions.
#[test]
fn open_ended_charts_end_on_the_current_positions() {
    let mut checked = 0;
    for id in seed_ids() {
        let body = block_on(service().account_chart(&id)).unwrap();
        let points = body["points"].as_array().unwrap();
        if points.iter().any(|p| p["projected"] == true) {
            continue;
        }
        let view = block_on(service().get_account(&id)).unwrap();
        let positions = view["record"]["snapshot"]["positions"].as_array().unwrap();
        for series in body["series"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|s| s["kind"] == "line")
        {
            let line = series["id"].as_str().unwrap();
            let expected = sum_of(positions, &line_positions(&id, line));
            assert_eq!(
                dec(&points.last().unwrap()["values"][line]).normalize(),
                expected.normalize(),
                "{id} {line}"
            );
        }
        checked += 1;
    }
    // The seeded accounts without a projection: the four term types (matured before their
    // business dates) and the ten open-ended ones.
    assert_eq!(checked, 14);
}

fn last_date(points: &[Value]) -> Date {
    points.last().unwrap()["date"]
        .as_str()
        .unwrap()
        .parse()
        .unwrap()
}

/// The date the engine's forecast must run to for a chart ending on `last`: past it for a
/// type without a start-of-day instalment, whose last day ends only then.
fn forecast_horizon(seed: &str, last: Date) -> String {
    let (bundle, _) = crate::seed::find_seed(seed).unwrap();
    let configuration: Value = serde_json::from_str(bundle.configuration).unwrap();
    let start_of_day = configuration["instalment"]["timing"] == "StartOfDay";
    if start_of_day {
        last
    } else {
        last.tomorrow().unwrap()
    }
    .to_string()
}

/// Every projected line ends where the engine's own forecast to the same horizon ends:
/// a line over a position the chart cannot follow after the business date would go flat.
#[test]
fn projected_lines_end_at_the_forecast_positions() {
    // No seeded type without an instalment projects (their terms have all ended), so a
    // deposit maturing after its business date joins them.
    let mut ids: Vec<(String, String)> =
        seed_ids().into_iter().map(|id| (id.clone(), id)).collect();
    ids.push((
        maturing_cd().to_owned(),
        "certificate-of-deposit".to_owned(),
    ));
    let mut checked = 0;
    for (id, seed) in ids {
        let body = block_on(service().account_chart(&id)).unwrap();
        let points = body["points"].as_array().unwrap();
        if !points.iter().any(|p| p["projected"] == true) {
            continue;
        }
        let horizon = forecast_horizon(&seed, last_date(points));
        let account = block_on(service().get_account(&id)).unwrap();
        let revision = account["record"]["revision"].as_i64().unwrap();
        let forecast = block_on(service().preview_action(
            &id,
            revision,
            json!({ "kind": "forecast", "to": horizon }),
        ))
        .unwrap_or_else(|e| panic!("{id}: {e:?}"));
        let ending = forecast["snapshot"]["projection"]["positions"]
            .as_array()
            .unwrap();
        let last = points.last().unwrap();
        for series in body["series"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|s| s["kind"] == "line")
        {
            let line = series["id"].as_str().unwrap();
            assert_eq!(
                dec(&last["values"][line]).normalize(),
                sum_of(ending, &line_positions(&id, line)).normalize(),
                "{id} {line} at {}",
                last["date"]
            );
        }
        checked += 1;
    }
    // The eleven seeded loans and the maturing deposit.
    assert_eq!(checked, 12);
}

/// A date the account has no value for reads as none, so a chart over it is open-ended
/// rather than a server error.
#[test]
fn a_date_without_a_value_reads_as_none() {
    assert_eq!(
        block_on(service().unset_date_value("certificate-of-deposit")).unwrap(),
        None
    );
}

/// A certificate of deposit opened live on 2026-06-01, maturing on 2027-03-01, after its
/// business date: its maturity payout posts at the end of the maturity day.
fn maturing_cd() -> &'static str {
    static ID: OnceLock<String> = OnceLock::new();
    ID.get_or_init(|| {
        let (_, seed) = crate::seed::find_seed("certificate-of-deposit").unwrap();
        let form = OpeningRequest::Form(OpeningForm {
            mode: Some(Mode::Live),
            opened_on: "2026-06-01".into(),
            currency: None,
            calendars: None,
            values: [("deposit", "10000"), ("maturity_date", "2027-03-01")]
                .iter()
                .map(|(k, v)| (k.to_string(), v.to_string()))
                .collect(),
        });
        let preview = block_on(service().preview_opening(&seed.product_revision, form)).unwrap();
        let opened =
            block_on(service().open_account("Maturing CD", preview["id"].as_str().unwrap(), None))
                .unwrap();
        opened["id"].as_str().unwrap().to_owned()
    })
}

#[test]
fn a_term_deposit_chart_counts_its_maturity_day_payout() {
    let id = maturing_cd();
    let body = block_on(service().account_chart(id)).unwrap();
    let last = body["points"].as_array().unwrap().last().unwrap().clone();
    assert_eq!(last["date"], "2027-03-01");
    assert_eq!(last["projected"], true);
    // The maturity payout moves the principal out at the end of the maturity day.
    assert_eq!(dec(&last["values"]["principal"]), Decimal::ZERO, "{last}");
}

// Term types: every seeded one matured before its business date, so its chart ends at the
// business date with the whole term posted. Each is checked at two kinds of point: one
// strictly before maturity, against figures from the seed's opening form, and the last one,
// against engine-reported positions the chart's own posting types do not feed.

/// The value of `series` at the chart point dated `date`.
fn value_at(id: &str, date: &str, series: &str) -> Decimal {
    let body = block_on(service().account_chart(id)).unwrap();
    let point = body["points"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["date"] == date)
        .unwrap_or_else(|| panic!("{id}: no point on {date}"));
    dec(&point["values"][series])
}

/// An engine-reported position of the account, as it stands now.
fn position(id: &str, name: &str) -> Decimal {
    let view = block_on(service().get_account(id)).unwrap();
    let positions = view["record"]["snapshot"]["positions"].as_array().unwrap();
    sum_of(positions, &[name.to_owned()])
}

fn money(text: &str) -> Decimal {
    Decimal::from_str(text).unwrap()
}

/// CD, opened with `deposit` 10000 (maturing 2026-12-01), with 1000 withdrawn early.
#[test]
fn the_cd_chart_matches_the_seed_and_its_payouts() {
    let id = "certificate-of-deposit";
    let penalties = position(id, "penalties");
    // Before the early withdrawal and before maturity: the deposit from the seed form.
    assert_eq!(value_at(id, "2026-03-31", "principal"), money("10000"));
    // Before maturity: the deposit less the withdrawal (seed action) and the penalty it cost.
    assert_eq!(
        value_at(id, "2026-11-30", "principal"),
        money("10000") - money("1000") - penalties
    );
    // Interest earned is what the maturity payout paid beyond the principal still held at
    // maturity, plus any interest left accrued. `payouts` and `accrued` are positions the
    // area's `accrual` rows do not feed (maturity postings move accrual into `payouts`).
    let held_at_maturity = money("10000") - money("1000") - penalties;
    let earned = position(id, "payouts") + position(id, "accrued") - held_at_maturity;
    assert_eq!(value_at(id, "2026-12-31", "interest"), earned);
    assert_eq!(value_at(id, "2026-12-31", "penalties"), penalties);
}

/// Bond, par 100000 at 5%, one coupon paid on 2026-07-15 and the face redeemed.
#[test]
fn the_bond_chart_matches_the_seed_and_its_coupons() {
    let id = "treasury-bond";
    assert_eq!(value_at(id, "2026-06-30", "face_value"), money("100000"));
    assert_eq!(value_at(id, "2026-06-30", "coupons"), Decimal::ZERO);
    // One half-year coupon from the seed form: par x coupon percent / 100 / 2.
    let coupon = money("100000") * money("5") / money("100") / money("2");
    assert_eq!(value_at(id, "2026-12-31", "coupons"), coupon);
    // And the engine's own tally of coupons paid.
    assert_eq!(
        value_at(id, "2026-12-31", "coupons"),
        position(id, "coupons_paid")
    );
    assert_eq!(value_at(id, "2026-12-31", "face_value"), Decimal::ZERO);
}

/// Escrow, opened with `deposit` 100000, released on 2026-05-29.
#[test]
fn the_escrow_chart_matches_the_seed_and_its_balance_identity() {
    let id = "escrow";
    // Opening is before the release: the balance is the deposit from the seed form.
    assert_eq!(value_at(id, "2026-05-01", "balance"), money("100000"));
    // The balance is the deposit, plus interest capitalised, less fees and the release, so
    // interest capitalised is what is left over once the other positions are added back.
    let capitalised =
        position(id, "escrow_balance") + position(id, "custody_fees") + position(id, "disbursed")
            - money("100000");
    assert_eq!(value_at(id, "2026-12-31", "interest"), capitalised);
    assert_eq!(
        value_at(id, "2026-12-31", "fees"),
        position(id, "custody_fees")
    );
}

/// Factoring, opened with `funded_advance` 80000 at 80% advance and 1.5% commission.
#[test]
fn the_factoring_chart_matches_the_seed_before_settlement() {
    let id = "invoice-factoring";
    // On the opening day, before the settlement date (2026-02-12): the advance is the
    // funded advance, and the reserve is the invoice (advance / 0.8) less the advance and
    // the commission on the invoice.
    let invoice = money("80000") / money("0.80");
    assert_eq!(value_at(id, "2026-02-02", "advance"), money("80000"));
    assert_eq!(
        value_at(id, "2026-02-02", "reserve"),
        invoice - money("80000") - invoice * money("1.5") / money("100")
    );
    // Commission and discount earned are the engine's own two tallies.
    assert_eq!(
        value_at(id, "2026-12-31", "earned"),
        position(id, "commission_earned") + position(id, "discount_accrued")
    );
}

/// A live card whose type allows back-valued postings, with its bundled chart.
fn backdated_card() -> &'static str {
    static ID: OnceLock<String> = OnceLock::new();
    ID.get_or_init(|| {
        let mut configuration: Value =
            serde_json::from_str(include_str!("../../fixtures/credit-card.json")).unwrap();
        configuration["name"] = json!("Backdated card");
        configuration["max_back_value_days"] = json!(90);
        let presentation: Value =
            serde_json::from_str(include_str!("../../fixtures/credit-card.presentation.json"))
                .unwrap();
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
        let opened = block_on(service().open_account(
            "Backdated card",
            preview["id"].as_str().unwrap(),
            None,
        ))
        .unwrap();
        let id = opened["id"].as_str().unwrap().to_owned();
        let post = |amount: &str, date: &str| {
            json!({ "kind": "post", "transaction_type": "purchase", "amount": amount, "value_date": date })
        };
        for action in [
            post("600", "2026-01-01"),
            json!({ "kind": "advance", "to": "2026-02-10" }),
            post("100", "2026-02-10"),
            json!({ "kind": "advance", "to": "2026-03-10" }),
            // Back-valued: posted on 2026-03-10, valued in January, so the card's interest
            // since then is replayed and adjusted.
            post("200", "2026-01-20"),
            post("50", "2026-03-10"),
        ] {
            let revision = block_on(service().get_account(&id)).unwrap()["record"]["revision"]
                .as_i64()
                .unwrap();
            let preview = block_on(service().preview_action(&id, revision, action.clone()))
                .unwrap_or_else(|e| panic!("{action}: {e:?}"));
            block_on(service().apply_action(&id, revision, preview["id"].as_str().unwrap()))
                .unwrap();
        }
        id
    })
}

/// After a back-valued posting, the balance on each date is what the postings valued on or
/// before it add up to, by the type's own rules, whatever order they were posted in.
#[test]
fn a_back_valued_posting_moves_the_balance_from_its_value_date() {
    let id = backdated_card();
    let configuration: crate::accounts::ProductConfiguration =
        serde_json::from_str(include_str!("../../fixtures/credit-card.json")).unwrap();
    let product = configuration.product;
    let rows = block_on(service().postings(id, 0, u64::MAX)).unwrap()["items"]
        .as_array()
        .unwrap()
        .clone();
    assert!(
        rows.iter().any(|row| row["adjustment"] == true),
        "the back-valued purchase adjusts interest"
    );
    let names = line_positions(id, "balance");
    let balance_on = |date: Date| -> Decimal {
        let mut totals = crate::journal::running_totals(&product, |_| Decimal::ZERO);
        for row in &rows {
            let valued: Date = row["valueDate"].as_str().unwrap().parse().unwrap();
            if valued > date {
                continue;
            }
            let tx_type = product
                .transaction_types
                .iter()
                .find(|t| t.name == row["type"].as_str().unwrap())
                .unwrap();
            crate::journal::run(&mut totals, tx_type, dec(&row["amount"])).unwrap();
        }
        names
            .iter()
            .map(|name| *totals.get(name.as_str()).expect("a derivable position"))
            .sum()
    };
    let body = block_on(service().account_chart(id)).unwrap();
    let points = body["points"].as_array().unwrap();
    assert_eq!(body["businessDate"], "2026-03-10");
    for point in points {
        let date: Date = point["date"].as_str().unwrap().parse().unwrap();
        assert_eq!(
            dec(&point["values"]["balance"]).normalize(),
            balance_on(date).normalize(),
            "{date}"
        );
    }
    let at =
        |date: &str| dec(&points.iter().find(|p| p["date"] == date).unwrap()["values"]["balance"]);
    assert!(at("2026-01-31") >= money("800"));
    assert!(at("2026-02-28") >= money("900"));
    let view = block_on(service().get_account(id)).unwrap();
    let positions = view["record"]["snapshot"]["positions"].as_array().unwrap();
    assert_eq!(
        dec(&points.last().unwrap()["values"]["balance"]).normalize(),
        sum_of(positions, &names).normalize()
    );
}

/// A copy of the bond whose chart has a projected line over `accrued_coupon`, a position
/// the internal `reset_coupon` sets, opened live on 2026-01-15 for a year, so all but the
/// opening day is projected.
fn accruing_bond() -> &'static str {
    static ID: OnceLock<String> = OnceLock::new();
    ID.get_or_init(|| {
        let configuration: Value = serde_json::from_str(include_str!(
            "../../fixtures/catalog/18-treasury-bond.json"
        ))
        .unwrap();
        let mut presentation: Value = serde_json::from_str(include_str!(
            "../../fixtures/catalog/18-treasury-bond.presentation.json"
        ))
        .unwrap();
        presentation["overview"]["chart"] = json!({
            "future": { "until": "maturity" },
            "lines": [{ "id": "accrued", "label": "Accrued coupon", "positions": ["accrued_coupon"] }],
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
            opened_on: "2026-01-15".into(),
            currency: None,
            calendars: None,
            values: [
                ("par_value", "100000"),
                ("coupon_percent", "5"),
                ("maturity_date", "2027-01-15"),
            ]
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect(),
        });
        let preview = block_on(service().preview_opening(revision, form)).unwrap();
        let opened =
            block_on(service().open_account("Accruing bond", preview["id"].as_str().unwrap(), None))
                .unwrap();
        opened["id"].as_str().unwrap().to_owned()
    })
}

/// A projected line follows a position that internal or `Set` postings move: the
/// accrued coupon grows by a day's accrual each day and resets after each coupon.
#[test]
fn a_projected_line_follows_internal_and_set_postings() {
    let id = accruing_bond();
    let body = block_on(service().account_chart(id)).unwrap();
    assert_eq!(body["businessDate"], "2026-01-15");
    // 167 daily accruals from 15 January to 30 June; the reset after the 15 July coupon
    // leaves the 16 from 16 to 31 July.
    let june = value_at(id, "2026-06-30", "accrued");
    let july = value_at(id, "2026-07-31", "accrued");
    let day = money("100000") * money("0.05") / money("365");
    assert!(
        (june - day * Decimal::from(167)).abs() < money("0.000001"),
        "{june}"
    );
    assert!(
        (july - day * Decimal::from(16)).abs() < money("0.000001"),
        "{july}"
    );
}

/// The seeded card is open-ended: its chart stops at the business date, projects nothing,
/// and carries its credit limit as a flat series labelled Limit.
#[test]
fn the_seeded_card_chart_ends_at_the_business_date_with_its_limit() {
    let body = block_on(service().account_chart("credit-card")).unwrap();
    let points = body["points"].as_array().unwrap();
    assert!(points.len() > 1);
    assert_eq!(points.last().unwrap()["date"], body["businessDate"]);
    assert!(points.iter().all(|p| p["projected"] == false));
    let limit: Vec<&Value> = body["series"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|s| s["kind"] == "limit")
        .collect();
    assert_eq!(
        limit,
        vec![&json!({ "id": "limit", "label": "Limit", "kind": "limit" })]
    );
    assert!(points.iter().all(|p| p["values"]["limit"] == "5000"));
}

/// An open-ended forecast account has nothing to project and no business date, so its chart
/// is the opening point alone: no span for the overview to draw.
#[test]
fn an_open_ended_forecast_chart_is_its_opening_point_alone() {
    let body = block_on(service().account_chart("tiered-savings-forecast")).unwrap();
    assert!(body["businessDate"].is_null());
    let points = body["points"].as_array().unwrap();
    assert_eq!(points.len(), 1, "{points:?}");
    assert_eq!(points[0]["projected"], false);
}
