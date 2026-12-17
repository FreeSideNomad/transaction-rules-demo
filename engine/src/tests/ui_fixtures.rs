//! Response bodies for the frontend's component tests (`src/test/fixtures/*.json`), read from the
//! seeded workspace through the HTTP router, so the fake API (`src/test/fake-api.ts`) serves what the
//! engine really answers. `UPDATE_UI_FIXTURES=1 cargo test ui_fixtures` rewrites them; otherwise this
//! test fails when any file differs from what the engine answers now.

use crate::router::router;
use crate::service::Service;
use axum::Router;
use axum::body::{Body, to_bytes};
use futures::executor::block_on;
use http::Request;
use serde_json::{Map, Value, json};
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
    out
}

/// Ids the store draws at random (32 lower-case hex digits) become `000…1`, `000…2`, … in order of first
/// appearance across all fixtures, so the files are stable and an id still matches wherever it recurs.
fn normalise(value: &mut Value, ids: &mut HashMap<String, String>) {
    let random = |text: &str| {
        text.len() == 32
            && text
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    };
    match value {
        Value::String(text) if random(text) => {
            let next = format!("{:032x}", ids.len() + 1);
            *text = ids.entry(text.clone()).or_insert(next).clone();
        }
        Value::Array(items) => items.iter_mut().for_each(|item| normalise(item, ids)),
        Value::Object(fields) => {
            // Object keys can be ids too (a map keyed by calendar revision, say).
            *fields = std::mem::take(fields)
                .into_iter()
                .map(|(key, mut item)| {
                    let mut key = Value::String(key);
                    normalise(&mut key, ids);
                    normalise(&mut item, ids);
                    (key.as_str().unwrap().to_owned(), item)
                })
                .collect::<Map<_, _>>();
        }
        _ => {}
    }
}

#[test]
fn ui_fixtures_are_current() {
    let app = router(Arc::new(Service::new(Arc::new(
        crate::tests::seeded_store(),
    ))));
    let directory = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../src/test/fixtures");
    let update = std::env::var_os("UPDATE_UI_FIXTURES").is_some();
    let mut ids = HashMap::new();
    let mut stale = Vec::new();
    for (file, mut value) in fixtures(&app) {
        normalise(&mut value, &mut ids);
        let text = serde_json::to_string_pretty(&value).unwrap() + "\n";
        let path = directory.join(file);
        if update {
            std::fs::create_dir_all(&directory).unwrap();
            std::fs::write(&path, text).unwrap();
        } else if std::fs::read_to_string(&path).ok().as_deref() != Some(text.as_str()) {
            stale.push(file);
        }
    }
    assert!(
        stale.is_empty(),
        "src/test/fixtures is stale ({}); rerun with UPDATE_UI_FIXTURES=1",
        stale.join(", ")
    );
}
