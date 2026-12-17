//! Every bundled Account Type is published again as a new lineage, as Product Studio does,
//! and an account of it is opened through its opening form with the seeded account's inputs.
//! This replaces the browser journey `e2e/every-account-type.spec.ts`, which took minutes.

use super::router::{app, get, post};
use crate::seed::BUNDLES;
use serde_json::{Value, json};

const REVISIONS: &str = "/api/v1/account-type-revisions";
const CALENDARS: &str = "/api/v1/calendar-revisions";

/// The revision of the calendar a configuration names: the latest published one of that
/// name, otherwise a new one, as Studio's Schedules section binds it.
fn calendar_revision(app: &axum::Router, calendar: &Value) -> String {
    let name = calendar["name"].as_str().unwrap();
    let published = get(app, &format!("{CALENDARS}?lineage={name}"));
    assert_eq!(published.status, 200, "{}", published.body);
    let mut base = None;
    if let Some(latest) = published.body.as_array().and_then(|all| all.last()) {
        let is_default = |body: &Value| body["is_default"].as_bool().unwrap_or(false);
        if is_default(&latest["calendar"]) == is_default(calendar) {
            return latest["revision"].as_str().unwrap().to_owned();
        }
        // Studio's "Default calendar" choice is an edit of the bound calendar: a new revision.
        base = latest["revision"].as_str().map(str::to_owned);
    }
    let mut request = json!({ "calendar": calendar });
    if let Some(base) = base {
        request["base_revision"] = json!(base);
    }
    let created = post(app, CALENDARS, request);
    assert_eq!(created.status, 201, "{}", created.body);
    created.body["revision"].as_str().unwrap().to_owned()
}

/// Publishes the bundle as `ui_<name>` and opens an account of it. Returns the opened account.
fn create_and_open(
    app: &axum::Router,
    bundle: &crate::seed::Bundle,
    skip_calendars: bool,
) -> Value {
    let mut configuration: Value = serde_json::from_str(bundle.configuration).unwrap();
    let mut presentation = bundle.presentation().unwrap();
    let seed = bundle.seeds().unwrap().remove(0);
    let name = configuration["name"].as_str().unwrap().to_owned();
    let original_label = presentation["account_type"]["label"]
        .as_str()
        .unwrap()
        .to_owned();
    let label = format!("{original_label} (UI)");

    let calendars = configuration
        .as_object_mut()
        .unwrap()
        .remove("calendars")
        .unwrap_or_else(|| json!([]));
    configuration["name"] = json!(format!("ui_{name}"));
    presentation["account_type"]["label"] = json!(label);
    let revisions: Vec<String> = calendars
        .as_array()
        .unwrap()
        .iter()
        .map(|calendar| calendar_revision(app, calendar))
        .collect();

    let mut request = json!({
        "configuration": configuration,
        "presentation": presentation,
        "note": "Created by the every-type test",
    });
    if !skip_calendars {
        request["calendars"] = json!(revisions);
    }
    let published = post(app, REVISIONS, request);
    assert_eq!(published.status, 201, "{name}: {}", published.body);
    assert_eq!(
        published.body["presentation"]["account_type"]["label"],
        json!(label),
        "{name}"
    );
    assert_eq!(
        published.body["lineage"],
        json!(format!("ui_{name}")),
        "{name}"
    );
    assert_eq!(published.body["number"], json!(1), "{name}");
    let revision = published.body["product_revision"].as_str().unwrap();

    let preview = post(
        app,
        "/api/v1/account-opening-previews",
        json!({ "productRevision": revision, "form": seed.form }),
    );
    assert_eq!(preview.status, 201, "{name}: {}", preview.body);
    let opened = post(
        app,
        "/api/v1/accounts",
        json!({
            "label": format!("Studio copy of {original_label}"),
            "previewId": preview.body["id"],
        }),
    );
    assert_eq!(opened.status, 201, "{name}: {}", opened.body);
    assert_eq!(opened.body["revision"], json!(1), "{name}");
    assert_eq!(
        opened.body["label"],
        json!(format!("Studio copy of {original_label}")),
        "{name}"
    );
    let id = opened.body["id"].as_str().unwrap();
    let read = get(app, &format!("/api/v1/accounts/{id}"));
    assert_eq!(read.status, 200, "{}", read.body);
    assert_eq!(read.body["record"]["label"], opened.body["label"], "{name}");
    assert_eq!(
        read.body["product"]["product_revision"],
        json!(revision),
        "{name}"
    );
    opened.body
}

#[test]
fn there_are_at_least_21_bundled_account_types() {
    assert!(BUNDLES.len() >= 21, "{} bundles", BUNDLES.len());
}

#[test]
fn every_bundled_account_type_is_published_as_a_new_lineage_and_opens_an_account() {
    let app = app();
    for bundle in BUNDLES {
        create_and_open(&app, bundle, false);
    }
}

#[test]
fn a_type_that_names_a_calendar_is_refused_when_none_is_bound() {
    let app = app();
    let bundle = BUNDLES
        .iter()
        .find(|bundle| bundle.configuration.contains("settlement_fixture"))
        .unwrap();
    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        create_and_open(&app, bundle, true)
    }));
    let message = *result.unwrap_err().downcast::<String>().unwrap();
    assert!(message.contains("unknown_calendar"), "{message}");
}
