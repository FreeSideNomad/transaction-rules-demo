//! Response bodies for the frontend's component tests (`src/test/fixtures/*.json`), read from the
//! seeded workspace through the HTTP router, so the fake API (`src/test/fake-api.ts`) serves what the
//! engine really answers. `UPDATE_UI_FIXTURES=1 cargo test ui_fixtures` rewrites them; otherwise this
//! test fails when any file differs from what the engine answers now.

use crate::repo::sqlite::SqliteStore;
use crate::router::router;
use crate::service::Service;
use axum::Router;
use axum::body::{Body, to_bytes};
use futures::executor::block_on;
use http::Request;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use tower::ServiceExt;

fn send(
    app: &Router,
    method: &str,
    uri: &str,
    headers: &[(&str, &str)],
    body: Option<Value>,
    status: u16,
) -> Value {
    let mut request = Request::builder().method(method).uri(uri);
    if body.is_some() {
        request = request.header("content-type", "application/json");
    }
    for (name, value) in headers {
        request = request.header(*name, *value);
    }
    let request = request
        .body(Body::from(body.map(|b| b.to_string()).unwrap_or_default()))
        .unwrap();
    let response = block_on(app.clone().oneshot(request)).unwrap();
    let actual = response.status().as_u16();
    let bytes = block_on(to_bytes(response.into_body(), usize::MAX)).unwrap();
    let value: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(actual, status, "{method} {uri}: {value}");
    value
}

fn get(app: &Router, uri: &str) -> Value {
    send(app, "GET", uri, &[], None, 200)
}

fn savings_form() -> crate::presentation::recipe::OpeningForm {
    serde_json::from_value(json!({ "mode": "live", "opened_on": "2026-01-02", "currency": "USD",
        "values": { "initial_deposit": "10000", "margin_percent": "0" } })).unwrap()
}

/// Opens an account with the form the way the open page does and reads it back, with the names of its two fixture files.
fn open_fresh(
    app: &Router,
    id: &str,
    revision: &str,
    form: &crate::presentation::recipe::OpeningForm,
) -> (Value, &'static str, &'static str) {
    let preview = send(app, "POST", "/api/v1/account-opening-previews", &[],
        Some(json!({ "productRevision": revision, "form": form })), 201);
    let opened = send(app, "POST", "/api/v1/accounts", &[],
        Some(json!({ "label": id, "previewId": preview["id"] })), 201);
    let account = get(app, &format!("/api/v1/accounts/{}", opened["id"].as_str().unwrap()));
    // File names are leaked once per run: they must outlive the list `fixtures` returns.
    let account_file: &'static str = Box::leak(format!("account-fresh-{id}.json").into_boxed_str());
    let terms_file: &'static str = Box::leak(format!("terms-fresh-{id}.json").into_boxed_str());
    (account, account_file, terms_file)
}

/// Previews and applies one action on an account, with the revision it has now; answers the account read back.
fn act(app: &Router, id: &str, action: Value) -> Value {
    let current = get(app, &format!("/api/v1/accounts/{id}"));
    let revision = format!("\"{}\"", current["record"]["revision"]);
    let preview = send(app, "POST", &format!("/api/v1/accounts/{id}/previews"),
        &[("if-match", &revision)], Some(json!({ "action": action })), 201);
    send(app, "POST", &format!("/api/v1/accounts/{id}/previews/{}/apply", preview["id"].as_str().unwrap()),
        &[("if-match", &revision)], None, 200);
    get(app, &format!("/api/v1/accounts/{id}"))
}

/// Each fixture's file name and body, in request order. Later requests are built from earlier replies.
fn fixtures(app: &Router) -> Vec<(&'static str, Value)> {
    let mut out = Vec::new();
    let mut keep = |file: &'static str, value: Value| {
        out.push((file, value.clone()));
        value
    };

    // The Terms tab of the seeded credit card, on its business date.
    let card = keep(
        "account-credit-card.json",
        get(app, "/api/v1/accounts/credit-card"),
    );
    assert_eq!(card["record"]["snapshot"]["businessDate"], "2026-12-31");
    keep(
        "terms-credit-card.json",
        get(app, "/api/v1/accounts/credit-card/terms?asOf=2026-12-31"),
    );

    // Every seeded calendar revision, as the Studio's schedules section lists them.
    keep("calendars.json", get(app, "/api/v1/calendar-revisions"));

    // The guided tours, as both tour lists show them.
    keep("tours.json", get(app, "/api/v1/tours"));

    // A seeded type, and what the Studio's engine calls answer for its own configuration and presentation.
    let savings = keep(
        "account-type-tiered-savings-v2.json",
        get(app, "/api/v1/account-type-revisions/tiered-savings-v2"),
    );
    let (configuration, presentation) = (&savings["configuration"], &savings["presentation"]);
    let describe = json!({ "configuration": configuration, "presentation": presentation });
    keep(
        "describe-tiered-savings-v2.json",
        send(
            app,
            "POST",
            "/api/v1/account-type-validations",
            &[],
            Some(describe),
            200,
        ),
    );
    let vocabulary = json!({ "configuration": configuration });
    keep(
        "vocabulary-tiered-savings-v2.json",
        send(
            app,
            "POST",
            "/api/v1/expression-vocabularies",
            &[],
            Some(vocabulary),
            200,
        ),
    );

    // The seeded mortgages: the Studio's revision view and its drafts start from them.
    let mortgage = keep(
        "account-type-fixed-mortgage-v1.json",
        get(app, "/api/v1/account-type-revisions/fixed-mortgage-v1"),
    );
    keep(
        "account-type-calendar-mortgage-v1.json",
        get(app, "/api/v1/account-type-revisions/calendar-mortgage-v1"),
    );
    keep(
        "describe-fixed-mortgage-v1.json",
        send(
            app,
            "POST",
            "/api/v1/account-type-validations",
            &[],
            Some(json!({ "configuration": mortgage["configuration"], "presentation": mortgage["presentation"] })),
            200,
        ),
    );

    // What the engine refuses in an edited configuration of a seeded type, as the Studio's validation sends it:
    // a position named like another, and (in the savings type) a trigger cycle with a type both frozen and internal.
    let mut repeated = mortgage["configuration"].clone();
    repeated["positions"][1] = repeated["positions"][0].clone();
    let refused = keep(
        "validation-repeated-position-refused.json",
        send(
            app,
            "POST",
            "/api/v1/account-type-validations",
            &[],
            Some(json!({ "configuration": repeated, "presentation": mortgage["presentation"] })),
            422,
        ),
    );
    // The Studio asks again without the presentation to learn the names; the configuration's refusal is the same.
    let bare = json!({ "configuration": repeated });
    let bare = send(app, "POST", "/api/v1/account-type-validations", &[], Some(bare), 422);
    assert_eq!(bare, refused);
    let mut looped = savings["configuration"].clone();
    let one = looped["transaction_types"][0]["name"].clone();
    let two = looped["transaction_types"][1]["name"].clone();
    looped["transaction_types"][0]["frozen"] = json!(true);
    looped["transaction_types"][0]["internal"] = json!(true);
    looped["triggered_transactions"] = json!([
        { "name": "loopA", "trigger": one, "generated": two, "amount_expression": "1" },
        { "name": "loopB", "trigger": two, "generated": one, "amount_expression": "1" },
    ]);
    let refused = keep(
        "validation-trigger-cycle-refused.json",
        send(
            app,
            "POST",
            "/api/v1/account-type-validations",
            &[],
            Some(json!({ "configuration": looped, "presentation": savings["presentation"] })),
            422,
        ),
    );
    let bare = json!({ "configuration": looped });
    let bare = send(app, "POST", "/api/v1/account-type-validations", &[], Some(bare), 422);
    assert_eq!(bare, refused);

    // The savings type with a transaction type `bonus` and one rule, as the Studio sends it once a person has added them.
    let mut bonus = savings["configuration"].clone();
    bonus["transaction_types"]
        .as_array_mut()
        .unwrap()
        .push(json!({ "name": "bonus", "rules": [["Credit", "balance"]], "maximum_precision": false }));
    keep(
        "describe-tiered-savings-v2-with-bonus.json",
        send(
            app,
            "POST",
            "/api/v1/account-type-validations",
            &[],
            Some(json!({ "configuration": bonus, "presentation": savings["presentation"] })),
            200,
        ),
    );

    // Opening a live account of that type, with the form the open account page sends for these entries.
    let form = json!({
        "mode": "live", "opened_on": "2026-12-01", "currency": "USD",
        "values": { "initial_deposit": "100", "margin_percent": "0" },
    });
    let opening = json!({ "productRevision": "tiered-savings-v2", "form": form });
    let preview = keep(
        "preview-opening-tiered-savings-v2.json",
        send(
            app,
            "POST",
            "/api/v1/account-opening-previews",
            &[],
            Some(opening),
            201,
        ),
    );
    let open = json!({ "label": "Anchors", "previewId": preview["id"] });
    let opened = keep(
        "opened-tiered-savings-v2.json",
        send(app, "POST", "/api/v1/accounts", &[], Some(open), 201),
    );
    let id = opened["id"].as_str().unwrap();
    let detail = keep(
        "account-tiered-savings-v2.json",
        get(app, &format!("/api/v1/accounts/{id}")),
    );

    // A withdrawal far beyond its balance, as the action dialog sends it: the engine refuses it.
    let revision = format!("\"{}\"", detail["record"]["revision"]);
    let withdrawal = json!({ "action": { "kind": "post", "transaction_type": "withdrawal", "amount": "99999999", "value_date": "2026-12-01" } });
    let previews = format!("/api/v1/accounts/{id}/previews");
    keep(
        "withdrawal-refused.json",
        send(
            app,
            "POST",
            &previews,
            &[("if-match", &revision)],
            Some(withdrawal),
            422,
        ),
    );

    // The overview chart of seeded accounts: a card with a limit, a loan with past and projected points, and
    // a forecast with and without an end.
    keep("chart-credit-card.json", get(app, "/api/v1/accounts/credit-card/chart"));
    keep("chart-personal-loan.json", get(app, "/api/v1/accounts/personal-loan/chart"));
    keep("chart-fixed-mortgage-forecast.json", get(app, "/api/v1/accounts/fixed-mortgage-forecast/chart"));
    keep("account-tiered-savings-forecast.json", get(app, "/api/v1/accounts/tiered-savings-forecast"));
    // An open-ended forecast has no chart to draw: the engine answers one point, as the page shows none.
    keep("chart-tiered-savings-forecast.json", get(app, "/api/v1/accounts/tiered-savings-forecast/chart"));

    // The seeded credit card and balloon mortgage types, opened as drafts in the Studio, and what the engine
    // answers for each as stored; and the vocabulary of the fixed mortgage's rules.
    let card_type = keep(
        "account-type-credit-card-v1.json",
        get(app, "/api/v1/account-type-revisions/credit-card-v1"),
    );
    keep(
        "describe-credit-card-v1.json",
        send(
            app,
            "POST",
            "/api/v1/account-type-validations",
            &[],
            Some(json!({ "configuration": card_type["configuration"], "presentation": card_type["presentation"] })),
            200,
        ),
    );
    // The credit card with its fees dropped from the first chart line, as the Studio sends it once a person unticks them.
    let mut no_fees = card_type["presentation"].clone();
    let line = no_fees["overview"]["chart"]["lines"][0]["positions"].as_array_mut().unwrap();
    line.retain(|position| position != "fees");
    keep(
        "describe-credit-card-v1-fees-off-the-line.json",
        send(
            app,
            "POST",
            "/api/v1/account-type-validations",
            &[],
            Some(json!({ "configuration": card_type["configuration"], "presentation": no_fees })),
            200,
        ),
    );
    let balloon = keep(
        "account-type-balloon-mortgage-v1.json",
        get(app, "/api/v1/account-type-revisions/balloon-mortgage-v1"),
    );
    keep(
        "describe-balloon-mortgage-v1.json",
        send(
            app,
            "POST",
            "/api/v1/account-type-validations",
            &[],
            Some(json!({ "configuration": balloon["configuration"], "presentation": balloon["presentation"] })),
            200,
        ),
    );
    // The balloon mortgage after its opening steps are edited as the Studio's controls do: a fixed instalment at the
    // first position, then an override adding a rate table, then one suppressing the accrual schedule, here without an id.
    let mut stepped = balloon["presentation"].clone();
    stepped["opening"]["steps"] = json!([
        {
            "adjust_final": true,
            "fixed": [{ "amount": { "source": "fixed", "value": "1234" }, "at": "first" }],
            "from": { "source": "opened_on" },
            "kind": "solve"
        },
        {
            "kind": "override", "id": "override-1", "from": { "source": "opened_on" },
            "change": { "type": "add_rate", "tiers": [
                { "from": "0", "to": "100000000", "rate": "0.05" },
                { "from": "100000000", "rate": "0" }
            ] }
        },
        {
            "kind": "override", "from": { "source": "opened_on" },
            "change": { "type": "suppress", "kind": "Schedule", "name": "accrual" }
        }
    ]);
    keep(
        "validation-balloon-mortgage-v1-override-without-id-refused.json",
        send(
            app,
            "POST",
            "/api/v1/account-type-validations",
            &[],
            Some(json!({ "configuration": balloon["configuration"], "presentation": stepped })),
            422,
        ),
    );
    keep(
        "vocabulary-fixed-mortgage-v1.json",
        send(
            app,
            "POST",
            "/api/v1/expression-vocabularies",
            &[],
            Some(json!({ "configuration": mortgage["configuration"] })),
            200,
        ),
    );

    // The account screen section: the savings draft with its deposit action relabelled "Pay in", then with its two
    // featured positions swapped, and a sample account the engine opens from the second (a dry run: the comparison
    // of the draft with itself on the opening form the Studio builds, here on 2026-12-17).
    let mut relabelled = savings["presentation"].clone();
    for action in relabelled["actions"].as_array_mut().unwrap() {
        if action["id"] == "deposit" {
            action["label"] = json!("Pay in");
        }
    }
    keep(
        "describe-tiered-savings-v2-pay-in.json",
        send(
            app,
            "POST",
            "/api/v1/account-type-validations",
            &[],
            Some(json!({ "configuration": savings["configuration"], "presentation": relabelled })),
            200,
        ),
    );
    let mut reordered = relabelled.clone();
    reordered["overview"]["featured_positions"] = json!(["accrued", "balance"]);
    keep(
        "describe-tiered-savings-v2-pay-in-accrued-first.json",
        send(
            app,
            "POST",
            "/api/v1/account-type-validations",
            &[],
            Some(json!({ "configuration": savings["configuration"], "presentation": reordered })),
            200,
        ),
    );
    let side = json!({ "draft": { "configuration": savings["configuration"], "presentation": reordered } });
    let form = json!({
        "mode": "live", "opened_on": "2026-12-17", "currency": "USD",
        "values": { "initial_deposit": "0.01", "margin_percent": "0" },
    });
    keep(
        "sample-tiered-savings-v2-pay-in-accrued-first.json",
        send(
            app,
            "POST",
            "/api/v1/account-type-comparisons",
            &[],
            Some(json!({ "left": side, "right": side, "form": form })),
            200,
        ),
    );
    let side = json!({ "draft": { "configuration": mortgage["configuration"], "presentation": mortgage["presentation"] } });
    let form = json!({
        "mode": "live", "opened_on": "2026-12-17", "currency": "USD",
        "values": { "loan_amount": "1", "term_years": "30" },
    });
    keep(
        "sample-fixed-mortgage-v1.json",
        send(
            app,
            "POST",
            "/api/v1/account-type-comparisons",
            &[],
            Some(json!({ "left": side, "right": side, "form": form })),
            200,
        ),
    );

    // The intro's tours, and starting the forecasting one: its document, the account it opens and that account.
    keep("tour-calendar-mortgage-future.json", get(app, "/api/v1/tours/calendar-mortgage-future"));
    let tour_account = send(app, "POST", "/api/v1/tours/calendar-mortgage-future/accounts", &[], None, 201);
    // The tour's start answers with the opened account; the intro reads only its id (the account is the next fixture).
    keep("opened-tour-calendar-mortgage-future.json", json!({ "id": tour_account["id"] }));
    keep(
        "account-tour-calendar-mortgage-future.json",
        get(app, &format!("/api/v1/accounts/{}", tour_account["id"].as_str().unwrap())),
    );

    // Every account action opens a dialog on every kind of account: a fresh live or forecast account of each demo
    // type (as the seed opens it, before its history, with a two-year term at most so that its schedule stays short), and
    // its Terms tab. The dialogs follow what each action is (kind, placement, modes, whether it names its transaction type), not its
    // label, so one account stands for every type with the same set of action shapes.
    let mut opened_kinds = std::collections::HashSet::new();
    for bundle in crate::seed::BUNDLES {
        for seed in bundle.seeds().unwrap() {
            let mut form = seed.form.clone();
            if let Some(term) = form.values.get_mut("term_years") {
                if term.parse::<u32>().is_ok_and(|years| years > 2) {
                    *term = "2".to_string();
                }
            }
            let (account, file_account, file_terms) = open_fresh(app, &seed.id, &seed.product_revision, &form);
            let mut shapes: Vec<String> = account["product"]["display"]["actions"]
                .as_array()
                .unwrap()
                .iter()
                .map(|action| {
                    format!("{} {} {} {}", action["kind"], action["placement"], action["modes"],
                        action.get("transaction_type").is_some())
                })
                .collect();
            shapes.sort();
            shapes.dedup();
            if !opened_kinds.insert((account["record"]["snapshot"]["mode"].to_string(), shapes)) {
                continue;
            }
            keep(file_account, account.clone());
            let id = account["record"]["id"].as_str().unwrap();
            // The Terms tab asks as of the business date of a live account and the opening date of a forecast.
            let date = account["record"]["snapshot"]["businessDate"].as_str().unwrap_or(&form.opened_on).to_string();
            keep(file_terms, get(app, &format!("/api/v1/accounts/{id}/terms?asOf={date}")));
        }
    }

    // The savings account the ledger tests read: accruals, a deposit, then more accruals.
    let (fresh, _, _) = open_fresh(app, "savings-history", "tiered-savings-monthly-v1", &savings_form());
    let id = fresh["record"]["id"].as_str().unwrap().to_string();
    act(app, &id, json!({ "kind": "advance", "to": "2026-01-05" }));
    act(app, &id, json!({ "kind": "post", "transaction_type": "deposit", "amount": "500", "value_date": "2026-01-05" }));
    keep("account-savings-history.json", act(app, &id, json!({ "kind": "advance", "to": "2026-01-12" })));
    keep("terms-savings-history.json", get(app, &format!("/api/v1/accounts/{id}/terms?asOf=2026-01-12")));

    // A live mortgage on its business date, with the instalments still to come.
    let mortgage_form = json!({ "mode": "live", "opened_on": "2026-11-15", "currency": "USD",
        "values": { "loan_amount": "500000", "term_years": "2" } });
    let live = send(app, "POST", "/api/v1/account-opening-previews", &[],
        Some(json!({ "productRevision": "fixed-mortgage-v1", "form": mortgage_form })), 201);
    let live = send(app, "POST", "/api/v1/accounts", &[], Some(json!({ "label": "Live mortgage", "previewId": live["id"] })), 201);
    let live_id = live["id"].as_str().unwrap().to_string();
    keep("account-live-mortgage.json", act(app, &live_id, json!({ "kind": "advance", "to": "2026-12-31" })));

    // A forecast of a mortgage type published with instalment fixing off.
    let mut unfixable = mortgage["configuration"].clone();
    unfixable["name"] = json!("mortgage_without_fixing");
    let mut unfixable_presentation = mortgage["presentation"].clone();
    unfixable_presentation["schedule"] = json!({ "fixable": false });
    let published = send(app, "POST", "/api/v1/account-type-revisions", &[],
        Some(json!({ "configuration": unfixable, "presentation": unfixable_presentation })), 201);
    let form = json!({ "mode": "forecast", "opened_on": "2027-03-15", "currency": "USD",
        "values": { "loan_amount": "300000", "term_years": "2" } });
    let preview = send(app, "POST", "/api/v1/account-opening-previews", &[],
        Some(json!({ "productRevision": published["product_revision"], "form": form })), 201);
    let forecast = send(app, "POST", "/api/v1/accounts", &[],
        Some(json!({ "label": "Unfixable mortgage", "previewId": preview["id"] })), 201);
    keep("account-unfixable-mortgage.json",
        get(app, &format!("/api/v1/accounts/{}", forecast["id"].as_str().unwrap())));
    // The mortgage's second revision, as a publish from its first sends it: the revision view of the first then
    // links to the latest, and the lineage's history has two entries.
    keep(
        "account-type-fixed-mortgage-v2.json",
        send(
            app,
            "POST",
            "/api/v1/account-type-revisions",
            &[],
            Some(json!({ "configuration": mortgage["configuration"], "base_revision": "fixed-mortgage-v1", "note": "Second" })),
            201,
        ),
    );

    // The Studio's comparisons, as it sends them. The sample account of a revision's screen preview opens the
    // revision against itself on the first mode's sample form, dated today (the test sets the clock to 2026-12-17).
    let sample = json!({
        "left": "tiered-savings-v2", "right": "tiered-savings-v2",
        "form": { "mode": "live", "opened_on": "2026-12-17", "currency": "USD",
            "values": { "initial_deposit": "0.01", "margin_percent": "0" } },
    });
    keep(
        "comparison-sample-tiered-savings-v2.json",
        send(app, "POST", "/api/v1/account-type-comparisons", &[], Some(sample), 200),
    );
    // A draft made from the mortgage and not changed, against that revision, run through a month.
    let unchanged = json!({
        "left": "fixed-mortgage-v1",
        "right": { "draft": { "configuration": mortgage["configuration"], "presentation": mortgage["presentation"] } },
        "form": { "mode": "live", "opened_on": "2027-01-01", "currency": "USD",
            "values": { "loan_amount": "200000", "term_years": "2" } },
        "through": "2027-02-01",
    });
    keep(
        "comparison-fixed-mortgage-unchanged-draft.json",
        send(app, "POST", "/api/v1/account-type-comparisons", &[], Some(unchanged), 200),
    );
    // A draft of the savings type whose second tier was given 4.65 %, against that revision.
    let mut faster = savings["configuration"].clone();
    faster["rates"][0]["tiers"]["2026-01-01"][1]["rate"] = json!("0.0465");
    let raised = json!({
        "left": "tiered-savings-v2",
        "right": { "draft": { "configuration": faster, "presentation": savings["presentation"] } },
        "form": { "mode": "live", "opened_on": "2027-01-01", "currency": "USD",
            "values": { "initial_deposit": "25000", "margin_percent": "0" } },
        "through": "2027-01-31",
    });
    keep(
        "comparison-tiered-savings-rate-raised-draft.json",
        send(app, "POST", "/api/v1/account-type-comparisons", &[], Some(raised), 200),
    );

    // The calendar mortgage's own checks, as its edit draft sends them.
    let calendar_mortgage = get(app, "/api/v1/account-type-revisions/calendar-mortgage-v1");
    keep(
        "describe-calendar-mortgage-v1.json",
        send(
            app,
            "POST",
            "/api/v1/account-type-validations",
            &[],
            Some(json!({ "configuration": calendar_mortgage["configuration"], "presentation": calendar_mortgage["presentation"] })),
            200,
        ),
    );
    out
}

/// The fields that hold ids the store draws at random (`lower(hex(randomblob(16)))`): account, preview and
/// calendar revision ids, and the references to them.
const ID_FIELDS: &[&str] = &[
    "id",
    "previewId",
    "revision",
    "base_revision",
    "product_revision",
    "productRevision",
];

/// Random ids in those fields become `000…1`, `000…2`, … in order of first appearance within one fixture, so a file
/// is stable whatever other fixtures there are (adding one renumbers no other) and an id still matches wherever it
/// recurs in it. The one exception is the calendar revisions (`calendars.json`): Account Types bind them by id, and
/// a test resolves those ids against that file, so they are numbered first, as that file lists them, in every fixture.
/// Other values, object keys included, stay as they are.
fn normalise(value: &mut Value, ids: &mut HashMap<String, String>) {
    let random = |text: &str| {
        text.len() == 32
            && text
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    };
    match value {
        Value::Array(items) => items.iter_mut().for_each(|item| normalise(item, ids)),
        Value::Object(fields) => {
            for (key, item) in fields.iter_mut() {
                match item {
                    Value::String(text) if ID_FIELDS.contains(&key.as_str()) && random(text) => {
                        let next = format!("{:032x}", ids.len() + 1);
                        *text = ids.entry(text.clone()).or_insert(next).clone();
                    }
                    _ => normalise(item, ids),
                }
            }
        }
        _ => {}
    }
}

/// Each fixture's file name and its normalised text, from a router over `store`.
fn rendered(store: SqliteStore) -> Vec<(&'static str, String)> {
    let app = router(Arc::new(Service::new(Arc::new(store))));
    let all = fixtures(&app);
    let mut calendars = HashMap::new();
    if let Some((_, value)) = all.iter().find(|(file, _)| *file == "calendars.json") {
        normalise(&mut value.clone(), &mut calendars);
    }
    all.into_iter()
        .map(|(file, mut value)| {
            normalise(&mut value, &mut calendars.clone());
            (file, serde_json::to_string_pretty(&value).unwrap() + "\n")
        })
        .collect()
}

#[test]
fn ui_fixtures_are_current() {
    let directory = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../src/test/fixtures");
    let update = std::env::var_os("UPDATE_UI_FIXTURES").is_some();
    let fresh = rendered(crate::tests::seeded_store());
    let mut stale = Vec::new();
    for (file, text) in &fresh {
        let path = directory.join(file);
        if update {
            std::fs::create_dir_all(&directory).unwrap();
            std::fs::write(&path, text).unwrap();
        } else if std::fs::read_to_string(&path).ok().as_deref() != Some(text.as_str()) {
            stale.push(file.to_string());
        }
    }
    // A fixture no longer generated would go on being served without anything keeping it true.
    for entry in std::fs::read_dir(&directory).unwrap() {
        let name = entry.unwrap().file_name().into_string().unwrap();
        if name.ends_with(".json") && !fresh.iter().any(|(file, _)| *file == name) {
            if update {
                std::fs::remove_file(directory.join(&name)).unwrap();
            } else {
                stale.push(name + " (not generated)");
            }
        }
    }
    assert!(
        stale.is_empty(),
        "src/test/fixtures is stale ({}); rerun with UPDATE_UI_FIXTURES=1",
        stale.join(", ")
    );
}

/// The shared seeded template draws its random ids once per test binary, so a workspace seeded afresh draws
/// different ones: the normalised fixtures must not change.
#[test]
fn ui_fixtures_do_not_depend_on_the_random_ids() {
    let store = SqliteStore::in_memory().unwrap();
    let fresh = Arc::new(store);
    block_on(Service::new(fresh.clone()).ensure_seeded()).unwrap();
    let fresh = Arc::try_unwrap(fresh).ok().unwrap();
    assert_eq!(rendered(fresh), rendered(crate::tests::seeded_store()));
}
