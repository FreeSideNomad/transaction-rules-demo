//! The HTTP surface of `src/account-rest.ts`, ported from `scripts/check-rest.ts`.

use crate::router::{ROUTES, router};
use crate::service::Service;
use axum::Router;
use axum::body::{Body, to_bytes};
use futures::executor::block_on;
use http::{HeaderMap, Request};
use serde_json::{Value, json};
use std::sync::Arc;
use tower::ServiceExt;

const REVISIONS: &str = "/api/v1/account-type-revisions";
const VALIDATIONS: &str = "/api/v1/account-type-validations";
const APPLY: &str = "/api/v1/accounts/tiered-savings/previews/missing/apply";
const JSON: (&str, &str) = ("content-type", "application/json");

pub(super) struct Reply {
    pub(super) status: u16,
    pub(super) headers: HeaderMap,
    pub(super) body: Value,
}

impl Reply {
    fn header(&self, name: &str) -> &str {
        self.headers
            .get(name)
            .map_or("", |value| value.to_str().unwrap())
    }
}

pub(super) fn app() -> Router {
    let service = Arc::new(Service::new(Arc::new(crate::tests::seeded_store())));
    block_on(service.ensure_seeded()).unwrap();
    router(service)
}

fn send(app: &Router, method: &str, uri: &str, headers: &[(&str, &str)], body: &str) -> Reply {
    let mut request = Request::builder().method(method).uri(uri);
    for (name, value) in headers {
        request = request.header(*name, *value);
    }
    let request = request.body(Body::from(body.to_owned())).unwrap();
    let response = block_on(app.clone().oneshot(request)).unwrap();
    let status = response.status().as_u16();
    let headers = response.headers().clone();
    let bytes = block_on(to_bytes(response.into_body(), usize::MAX)).unwrap();
    assert_eq!(headers["cache-control"], "no-store", "{method} {uri}");
    assert_eq!(headers.get_all("cache-control").iter().count(), 1);
    let body = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).unwrap()
    };
    Reply {
        status,
        headers,
        body,
    }
}

pub(super) fn get(app: &Router, uri: &str) -> Reply {
    send(app, "GET", uri, &[], "")
}

pub(super) fn post(app: &Router, uri: &str, body: Value) -> Reply {
    send(app, "POST", uri, &[JSON], &body.to_string())
}

#[track_caller]
fn failed(reply: Reply, status: u16, code: &str) -> String {
    assert_eq!(
        (reply.status, reply.body["code"].as_str().unwrap_or("")),
        (status, code),
        "{}",
        reply.body
    );
    reply.body["detail"].as_str().unwrap().to_owned()
}

fn reserve() -> Value {
    json!({
        "name": "new_type",
        "positions": ["cash"],
        "properties": [],
        "dates": [],
        "rates": [],
        "transaction_types": [{
            "name": "receive", "rules": [["Credit", "cash"]], "maximum_precision": false
        }],
        "schedule_types": [],
        "scheduled_transactions": [],
        "triggered_transactions": [],
        "instalment": null
    })
}

fn seeded_accounts() -> usize {
    crate::seed::BUNDLES
        .iter()
        .map(|bundle| bundle.seeds().unwrap().len())
        .sum()
}

#[test]
fn lists_the_seeded_account_types() {
    let reply = get(&app(), REVISIONS);
    assert_eq!(reply.status, 200);
    let revisions: Vec<_> = reply
        .body
        .as_array()
        .unwrap()
        .iter()
        .map(|kind| kind["product_revision"].as_str().unwrap())
        .collect();
    let mut expected: Vec<String> = Vec::new();
    for bundle in crate::seed::BUNDLES.iter() {
        for seed in bundle.seeds().unwrap() {
            if !expected.contains(&seed.product_revision) {
                expected.push(seed.product_revision);
            }
        }
    }
    assert_eq!(revisions, expected);
}

#[test]
fn unknown_resources_are_not_found() {
    let app = app();
    for uri in [
        "/api/v1/unknown",
        "/api/v1/accounts/a/postings/unknown",
        "/api/v1",
        "/api/v1/",
        "/api/v1/accounts/",
        "/api/v1/accounts//terms",
        "/api/v1/accounts/a/previews/",
        "/api/v1/accounts/a/previews//apply",
        "/account-type-revisions",
        "/other/%zz",
    ] {
        let detail = failed(get(&app, uri), 404, "not_found");
        assert_eq!(detail, "No such account API resource.", "{uri}");
    }
}

#[test]
fn malformed_percent_encoding_is_an_invalid_path() {
    let app = app();
    for uri in [
        "/api/v1/accounts/%zz",
        "/api/v1/accounts/%2",
        "/api/v1/accounts/%",
        "/api/v1/accounts/%ff",
        "/api/v1/unknown/%c3",
        "/api/v1/account-type-revisions/%ed%a0%80",
    ] {
        let detail = failed(get(&app, uri), 400, "invalid_path");
        assert_eq!(detail, "The request path is malformed.", "{uri}");
    }
}

#[test]
fn path_segments_are_percent_decoded() {
    let app = app();
    assert_eq!(get(&app, "/api/v1/accounts/tiered%2Dsavings").status, 200);
    failed(
        get(&app, "/api/v1/accounts/a%2Fb"),
        404,
        "account_not_found",
    );
}

#[test]
fn every_route_is_served_and_names_its_methods() {
    let app = app();
    for (method, path) in ROUTES {
        let uri = format!("/api/v1{path}")
            .replace("{revision}", "tiered-savings-v2")
            .replace("{id}", "tiered-savings")
            .replace("{previewId}", "missing");
        let reply = send(&app, method, &uri, &[], "");
        assert_ne!(reply.status, 405, "{method} {path}");
        assert_ne!(reply.body["code"], "not_found", "{method} {path}");

        let allow: Vec<_> = ROUTES
            .iter()
            .filter(|(_, other)| other == path)
            .map(|(method, _)| *method)
            .collect();
        for unsupported in ["PATCH", "PUT", "DELETE", "OPTIONS", "HEAD", "GET", "POST"] {
            if allow.contains(&unsupported) {
                continue;
            }
            let reply = send(&app, unsupported, &uri, &[], "");
            assert_eq!(reply.status, 405, "{unsupported} {path}");
            assert_eq!(
                reply.header("allow"),
                allow.join(", "),
                "{unsupported} {path}"
            );
        }
    }
}

#[test]
fn an_unsupported_method_is_refused_with_the_allowed_ones() {
    let reply = send(&app(), "PATCH", REVISIONS, &[], "");
    assert_eq!(reply.header("allow"), "GET, POST");
    let detail = failed(reply, 405, "method_not_allowed");
    assert_eq!(detail, "This method is unavailable for the resource.");
}

#[test]
fn request_bodies_must_be_json_objects() {
    let app = app();
    let detail = failed(
        send(&app, "POST", VALIDATIONS, &[], "{}"),
        415,
        "unsupported_media_type",
    );
    assert_eq!(detail, "Send a JSON request body.");
    failed(
        send(
            &app,
            "POST",
            VALIDATIONS,
            &[("content-type", "text/plain")],
            "{}",
        ),
        415,
        "unsupported_media_type",
    );
    for body in ["nonsense", ""] {
        let detail = failed(
            send(&app, "POST", VALIDATIONS, &[JSON], body),
            400,
            "invalid_json",
        );
        assert_eq!(detail, "The request body is not valid JSON.");
    }
    for body in ["[]", "null", "1", "\"text\""] {
        let detail = failed(
            send(&app, "POST", VALIDATIONS, &[JSON], body),
            400,
            "invalid_body",
        );
        assert_eq!(detail, "Send a JSON object.");
    }
}

#[test]
fn a_valid_type_is_described() {
    let app = app();
    let body = json!({ "configuration": reserve() }).to_string();
    let media = ("content-type", " Application/JSON ; charset=utf-8");
    let reply = send(&app, "POST", VALIDATIONS, &[media], &body);
    assert_eq!(reply.status, 200, "{}", reply.body);
    assert_eq!(reply.body["descriptor"]["name"], "new_type");
    assert_eq!(reply.body["display"]["account_type"]["label"], "New type");
    let marked = format!("\u{feff}{body}");
    assert_eq!(
        send(&app, "POST", VALIDATIONS, &[JSON], &marked).status,
        200
    );
}

#[test]
fn request_bodies_have_no_size_limit() {
    let body = json!({ "configuration": reserve(), "padding": "x".repeat(3 << 20) });
    assert_eq!(post(&app(), VALIDATIONS, body).status, 200);
}

#[test]
fn required_fields_are_named() {
    let app = app();
    let cases = [
        (VALIDATIONS, json!({}), "configuration"),
        (VALIDATIONS, json!({ "configuration": [] }), "configuration"),
        (REVISIONS, json!({ "configuration": 1 }), "configuration"),
        (
            "/api/v1/account-opening-previews",
            json!({ "productRevision": "  ", "inputs": {} }),
            "productRevision",
        ),
        (
            "/api/v1/account-opening-previews",
            json!({ "productRevision": "tiered-savings-v2", "inputs": "no" }),
            "inputs",
        ),
        (
            "/api/v1/accounts",
            json!({ "label": "", "previewId": "a" }),
            "label",
        ),
        ("/api/v1/accounts", json!({ "label": "a" }), "previewId"),
    ];
    for (uri, body, name) in cases {
        let detail = failed(post(&app, uri, body), 400, "invalid_field");
        assert_eq!(detail, format!("Provide a valid {name}."));
    }
    let reply = send(
        &app,
        "POST",
        "/api/v1/accounts/tiered-savings/previews",
        &[JSON, ("if-match", "\"1\"")],
        "{}",
    );
    assert_eq!(
        failed(reply, 400, "invalid_field"),
        "Provide a valid action."
    );
}

#[test]
fn publishing_a_type_names_its_location() {
    let app = app();
    let reply = post(&app, REVISIONS, json!({ "configuration": reserve() }));
    assert_eq!(reply.status, 201, "{}", reply.body);
    let revision = reply.body["product_revision"].as_str().unwrap();
    assert_eq!(reply.header("location"), format!("{REVISIONS}/{revision}"));
    let read = get(&app, reply.header("location"));
    assert_eq!(read.status, 200);
    assert_eq!(read.body, reply.body);
}

#[test]
fn publishing_a_calendar_names_its_location() {
    let app = app();
    let calendar = json!({ "name": "studio", "is_default": false, "holidays": [] });
    let reply = post(
        &app,
        "/api/v1/calendar-revisions",
        json!({ "calendar": calendar }),
    );
    assert_eq!(reply.status, 201, "{}", reply.body);
    let revision = reply.body["revision"].as_str().unwrap();
    let location = format!("/api/v1/calendar-revisions/{revision}");
    assert_eq!(reply.header("location"), location);
    let read = get(&app, &location);
    assert_eq!(read.status, 200);
    assert_eq!(read.body, reply.body);
}

#[test]
fn calendars_must_be_a_list_of_ids() {
    let app = app();
    for calendars in [json!("a"), json!([1]), json!({})] {
        let reply = post(
            &app,
            REVISIONS,
            json!({ "configuration": reserve(), "calendars": calendars }),
        );
        let detail = failed(reply, 400, "invalid_body");
        assert!(detail.contains("calendars"), "{detail}");
    }
}

#[test]
fn postings_pages_are_bounded() {
    let app = app();
    let postings = "/api/v1/accounts/tiered-savings/postings";
    for query in [
        "limit=999",
        "limit=0",
        "limit=201",
        "limit=",
        "limit=+2",
        "limit=1.0",
        "offset=-1",
        "offset=a",
        "offset=9223372036854775808",
    ] {
        failed(
            get(&app, &format!("{postings}?{query}")),
            400,
            "invalid_pagination",
        );
    }
    let detail = failed(
        get(&app, &format!("{postings}?offset=x&limit=0")),
        400,
        "invalid_pagination",
    );
    assert_eq!(detail, "Invalid offset for the postings page.");

    let reply = get(&app, &format!("{postings}?offset=1&limit=2"));
    assert_eq!(reply.status, 200);
    assert_eq!(reply.body["offset"], 1);
    assert!(reply.body["items"].as_array().unwrap().len() <= 2);
    let all = get(&app, postings);
    assert_eq!(all.status, 200);
    assert_eq!(all.body["offset"], 0);
    let last = get(
        &app,
        &format!("{postings}?offset=9223372036854775807&limit=200"),
    );
    assert_eq!(last.body["items"], json!([]));
}

#[test]
fn applying_requires_the_current_revision() {
    let app = app();
    let apply = |headers: &[(&str, &str)]| send(&app, "POST", APPLY, headers, "");
    let detail = failed(apply(&[]), 428, "revision_required");
    assert_eq!(detail, "Supply the account revision in If-Match.");
    for value in [
        "garbage",
        "1",
        "\"0\"",
        "\"01\"",
        "\"+1\"",
        "W/\"1\"",
        "\"\"",
        "\"",
        "\"9223372036854775808\"",
    ] {
        let detail = failed(apply(&[("if-match", value)]), 400, "invalid_revision");
        assert_eq!(detail, "If-Match must contain a quoted account revision.");
    }
    failed(
        apply(&[("if-match", "\"1\""), ("if-match", "\"1\"")]),
        400,
        "invalid_revision",
    );
    // The revision is checked before the body is.
    failed(
        send(
            &app,
            "POST",
            "/api/v1/accounts/tiered-savings/previews",
            &[],
            "",
        ),
        428,
        "revision_required",
    );
}

#[test]
fn a_stale_apply_is_a_revision_conflict() {
    let app = app();
    let preview = send(
        &app,
        "POST",
        "/api/v1/accounts/fixed-mortgage-forecast/previews",
        &[JSON, ("if-match", "\"1\"")],
        &json!({ "action": {
            "kind": "solve", "from": "2026-01-15",
            "fixed": { "2026-02-15": "3000" }, "adjust_final": true
        }})
        .to_string(),
    );
    assert_eq!(preview.status, 201, "{}", preview.body);
    let uri = format!(
        "/api/v1/accounts/fixed-mortgage-forecast/previews/{}/apply",
        preview.body["id"].as_str().unwrap()
    );
    failed(
        send(&app, "POST", &uri, &[("if-match", "\"3\"")], ""),
        412,
        "revision_conflict",
    );
    let applied = send(&app, "POST", &uri, &[("if-match", "\"1\"")], "");
    assert_eq!(applied.status, 200, "{}", applied.body);
    assert_eq!(applied.header("etag"), "\"2\"");
    assert_eq!(applied.body["revision"], 2);
}

#[test]
fn terms_need_a_date() {
    let app = app();
    let terms = "/api/v1/accounts/tiered-savings/terms";
    for query in ["", "?asOf=", "?asOf=2027-1-04", "?asOf=2027-01-04x"] {
        let detail = failed(get(&app, &format!("{terms}{query}")), 400, "invalid_date");
        assert_eq!(detail, "Supply an asOf date in YYYY-MM-DD format.");
    }
    let reply = get(&app, &format!("{terms}?asOf=2027%2D01%2D04"));
    assert_eq!(reply.status, 200, "{}", reply.body);
}

#[test]
fn an_opened_account_has_a_location_and_revision() {
    let app = app();
    let published = post(&app, REVISIONS, json!({ "configuration": reserve() }));
    let preview = post(
        &app,
        "/api/v1/account-opening-previews",
        json!({
            "productRevision": published.body["product_revision"],
            "inputs": {
                "mode": "live", "opened_on": "2027-01-03", "properties": {}, "dates": {}
            }
        }),
    );
    assert_eq!(preview.status, 201, "{}", preview.body);
    let opened = post(
        &app,
        "/api/v1/accounts",
        json!({ "label": "  Reserve  ", "previewId": preview.body["id"] }),
    );
    assert_eq!(opened.status, 201, "{}", opened.body);
    assert_eq!(opened.body["label"], "Reserve");
    let id = opened.body["id"].as_str().unwrap();
    assert_eq!(opened.header("location"), format!("/api/v1/accounts/{id}"));
    assert_eq!(opened.header("etag"), "\"1\"");

    let read = get(&app, opened.header("location"));
    assert_eq!(read.status, 200);
    assert_eq!(read.header("etag"), "\"1\"");
    assert_eq!(read.body["record"]["id"], id);
}

#[test]
fn reset_restores_the_demo_accounts() {
    let app = app();
    let before = get(&app, "/api/v1/accounts").body;
    assert_eq!(before.as_array().unwrap().len(), seeded_accounts());
    let published = post(&app, REVISIONS, json!({ "configuration": reserve() }));
    assert_eq!(published.status, 201);

    let reply = send(&app, "POST", "/api/v1/workspace/reset", &[], "");
    assert_eq!(reply.status, 204);
    assert_eq!(reply.body, Value::Null);
    assert_eq!(get(&app, "/api/v1/accounts").body, before);
    assert_eq!(
        get(&app, REVISIONS).body.as_array().unwrap().len(),
        crate::seed::BUNDLES.len()
    );
}

#[test]
fn a_workspace_exports_and_imports_over_rest() {
    let app = app();
    let before = get(&app, "/api/v1/accounts").body;
    let exported = get(&app, "/api/v1/workspace/export");
    assert_eq!(exported.status, 200);
    assert_eq!(exported.body["format"], "transaction-rules-demo.workspace");
    let published = post(&app, REVISIONS, json!({ "configuration": reserve() }));
    assert_eq!(published.status, 201);
    let imported = post(&app, "/api/v1/workspace/import", exported.body.clone());
    assert_eq!(imported.status, 204);
    assert_eq!(get(&app, "/api/v1/accounts").body, before);
    assert_eq!(
        get(&app, REVISIONS).body.as_array().unwrap().len(),
        crate::seed::BUNDLES.len()
    );
    let refused = post(&app, "/api/v1/workspace/import", json!({ "format": "other" }));
    assert_eq!(refused.status, 422);
    assert_eq!(refused.body["code"], "invalid_workspace");
}

const OPENINGS: &str = "/api/v1/account-opening-previews";

fn labelled() -> Value {
    json!({ "presentation_version": 1, "account_type": { "label": "Reserve account" } })
}

#[test]
fn a_document_with_problems_is_refused_with_diagnostics() {
    let app = app();
    let body = json!({
        "configuration": reserve(),
        "presentation": { "presentation_version": 1, "positions": { "nope": {} } }
    });
    for uri in [VALIDATIONS, REVISIONS] {
        let reply = post(&app, uri, body.clone());
        assert_eq!(reply.body["diagnostics"][0]["path"], "/positions/nope");
        failed(reply, 422, "presentation_invalid");
    }
}

#[test]
fn a_document_labels_the_validated_and_the_published_type() {
    let app = app();
    let body = json!({ "configuration": reserve(), "presentation": labelled() });
    let checked = post(&app, VALIDATIONS, body.clone());
    assert_eq!(checked.status, 200, "{}", checked.body);
    assert_eq!(
        checked.body["display"]["account_type"]["label"],
        "Reserve account"
    );

    let reply = post(&app, REVISIONS, body);
    assert_eq!(reply.status, 201, "{}", reply.body);
    assert_eq!(
        reply.body["display"]["account_type"]["label"],
        "Reserve account"
    );
    assert_eq!(reply.body["presentation"], labelled());
}

#[test]
fn a_document_must_be_an_object_when_present() {
    let app = app();
    for presentation in [Value::Null, json!([]), json!("document")] {
        for uri in [VALIDATIONS, REVISIONS] {
            let body = json!({ "configuration": reserve(), "presentation": presentation });
            let detail = failed(post(&app, uri, body), 400, "invalid_field");
            assert_eq!(detail, "Provide a valid presentation.");
        }
    }
}

#[test]
fn an_opening_takes_exactly_one_of_inputs_and_form() {
    let app = app();
    let form = json!({ "opened_on": "2025-01-15", "values": {} });
    for body in [
        json!({ "productRevision": "fixed-mortgage-v1", "inputs": {}, "form": form }),
        json!({ "productRevision": "fixed-mortgage-v1" }),
    ] {
        let detail = failed(post(&app, OPENINGS, body), 400, "invalid_body");
        assert_eq!(detail, "Provide either inputs or form.");
    }
}

#[test]
fn a_form_that_cannot_be_read_is_an_invalid_field() {
    let app = app();
    for form in [
        json!("no"),
        json!(["live", "2025-01-15"]),
        json!({}),
        json!({ "opened_on": "2025-01-15", "extra": 1 }),
        json!({ "opened_on": "2025-01-15", "values": { "loan_amount": 1 } }),
    ] {
        let body = json!({ "productRevision": "fixed-mortgage-v1", "form": form });
        let detail = failed(post(&app, OPENINGS, body), 400, "invalid_field");
        assert_eq!(detail, "Provide a valid form.");
    }
}

#[test]
fn a_form_is_checked_and_expanded() {
    let app = app();
    let open = |form: Value| {
        let body = json!({ "productRevision": "fixed-mortgage-v1", "form": form });
        post(&app, OPENINGS, body)
    };
    let reply = open(json!({ "opened_on": "2025-01-15", "values": {} }));
    assert_eq!(
        reply.body["diagnostics"][0]["path"],
        "/form/values/loan_amount"
    );
    failed(reply, 422, "opening_invalid");

    let reply = open(
        json!({ "mode": "forecast", "opened_on": "2025-01-15", "values": { "loan_amount": "1000" } }),
    );
    assert_eq!(reply.status, 201, "{}", reply.body);
    assert_eq!(reply.body["opening"]["inputs"]["mode"], "forecast");
    assert_eq!(reply.body["opening"]["steps"][0]["kind"], "solve");
}

#[test]
fn a_bundled_type_carries_its_document() {
    let reply = get(&app(), &format!("{REVISIONS}/fixed-mortgage-v1"));
    assert_eq!(reply.status, 200);
    assert_eq!(reply.body["presentation"]["presentation_version"], 1);
    assert_eq!(
        reply.body["display"]["account_type"]["label"],
        "Fixed-rate mortgage"
    );
}

#[test]
fn publishing_from_a_stale_base_is_a_conflict() {
    let app = app();
    let base = get(&app, "/api/v1/account-type-revisions/tiered-savings-v2").body;
    let body =
        json!({ "configuration": base["configuration"], "base_revision": "tiered-savings-v2" });
    assert_eq!(
        post(&app, "/api/v1/account-type-revisions", body.clone()).status,
        201
    );
    failed(
        post(&app, "/api/v1/account-type-revisions", body),
        409,
        "revision_conflict",
    );
    let listed = get(
        &app,
        "/api/v1/account-type-revisions?lineage=tiered_savings",
    )
    .body;
    assert_eq!(listed.as_array().unwrap().len(), 2);
}

#[test]
fn comparing_revisions_answers_200_and_names_bad_fields() {
    let app = app();
    let form = json!({
        "mode": "live", "opened_on": "2027-01-01",
        "values": { "initial_deposit": "20000", "margin_percent": "0" }
    });
    let reply = post(
        &app,
        "/api/v1/account-type-comparisons",
        json!({ "left": "tiered-savings-v2", "right": "tiered-savings-v2", "form": form, "through": "2027-01-31" }),
    );
    assert_eq!(reply.status, 200, "{}", reply.body);
    for key in ["left", "right", "outcomes", "changes"] {
        assert!(reply.body.get(key).is_some(), "{key}");
    }
    for (body, field) in [
        (json!({ "right": "a", "form": form }), "left"),
        (json!({ "left": "a", "right": " ", "form": form }), "right"),
        (json!({ "left": "a", "right": "b", "form": [] }), "form"),
        (
            json!({ "left": "a", "right": "b", "form": { "values": 1 } }),
            "form",
        ),
        (
            json!({ "left": "a", "right": "b", "form": form, "through": 5 }),
            "through",
        ),
    ] {
        let reply = post(&app, "/api/v1/account-type-comparisons", body);
        let detail = failed(reply, 400, "invalid_field");
        assert!(detail.contains(field), "{detail}");
    }
}

#[test]
fn comparing_a_draft_answers_200_and_rejects_malformed_sides() {
    let app = app();
    let base = get(&app, "/api/v1/account-type-revisions/tiered-savings-v2");
    let form = json!({
        "mode": "live", "opened_on": "2027-01-01",
        "values": { "initial_deposit": "20000", "margin_percent": "0" }
    });
    let reply = post(
        &app,
        "/api/v1/account-type-comparisons",
        json!({ "left": "tiered-savings-v2",
            "right": { "draft": { "configuration": base.body["configuration"], "presentation": base.body["presentation"] } },
            "form": form }),
    );
    assert_eq!(reply.status, 200, "{}", reply.body);
    assert_eq!(reply.body["right"]["product_revision"], Value::Null);
    for bad in [
        json!({ "draft": {} }),
        json!({ "draft": { "configuration": 1 } }),
        json!({ "draft": { "configuration": {}, "presentation": 1 } }),
        json!({ "draft": { "configuration": {}, "extra": 1 } }),
        json!({ "draft": { "configuration": {} }, "other": 1 }),
        json!({ "other": 1 }),
        json!(""),
    ] {
        let reply = post(
            &app,
            "/api/v1/account-type-comparisons",
            json!({ "left": "tiered-savings-v2", "right": bad, "form": form }),
        );
        failed(reply, 400, "invalid_field");
    }
}

const EXPRESSIONS: &str = "/api/v1/expression-validations";
const VOCABULARY: &str = "/api/v1/expression-vocabularies";

fn duplicated_positions() -> Value {
    let mut configuration = reserve();
    configuration["positions"] = json!(["cash", "cash"]);
    configuration
}

#[test]
fn validates_an_expression_in_the_scope_of_a_configuration() {
    let app = app();
    let ask = |expression: &str, place: &str| {
        post(
            &app,
            EXPRESSIONS,
            json!({ "configuration": reserve(), "expression": expression, "place": place }),
        )
    };
    let reply = ask("account.cash + 1", "scheduled_amount");
    assert_eq!(reply.status, 200, "{}", reply.body);
    assert_eq!(reply.body["valid"], true);
    assert_eq!(reply.body["diagnostics"], json!([]));
    assert!(reply.body["type"].is_string(), "{}", reply.body);

    let reply = ask("account.nope + 1", "scheduled_amount");
    assert_eq!(reply.status, 200);
    assert_eq!(reply.body["valid"], false);
    let found = &reply.body["diagnostics"][0];
    assert_eq!(found["path"], "");
    assert_eq!(found["code"], "expression_invalid");
    assert_eq!(found["span"], json!({ "start": 0, "end": 12 }));
}

#[test]
fn expression_routes_refuse_names_that_do_not_build_a_scope() {
    let app = app();
    let reply = post(
        &app,
        EXPRESSIONS,
        json!({ "configuration": duplicated_positions(), "expression": "1", "place": "validation" }),
    );
    assert_eq!(reply.body["diagnostics"][0]["code"], "duplicate_name");
    failed(reply, 422, "configuration_invalid");
    let reply = post(
        &app,
        VOCABULARY,
        json!({ "configuration": duplicated_positions() }),
    );
    failed(reply, 422, "configuration_invalid");
}

#[test]
fn lists_the_vocabulary_of_a_configuration() {
    let reply = post(&app(), VOCABULARY, json!({ "configuration": reserve() }));
    assert_eq!(reply.status, 200, "{}", reply.body);
    for key in ["variables", "account", "rates", "functions", "operators"] {
        assert!(reply.body[key].is_array(), "{key}");
    }
    let account: Vec<_> = reply.body["account"]
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item["insert"].as_str().unwrap())
        .collect();
    assert!(account.contains(&"account.cash"), "{account:?}");
}

#[test]
fn expression_requests_are_checked_and_only_posted() {
    let app = app();
    for body in [
        json!({ "expression": "1", "place": "validation" }),
        json!({ "configuration": reserve(), "place": "validation" }),
        json!({ "configuration": reserve(), "expression": "1" }),
        json!({ "configuration": reserve(), "expression": "1", "place": "nowhere" }),
        json!({ "configuration": [], "expression": "1", "place": "validation" }),
    ] {
        let reply = post(&app, EXPRESSIONS, body);
        failed(reply, 400, "invalid_field");
    }
    failed(post(&app, VOCABULARY, json!({})), 400, "invalid_field");
    for uri in [EXPRESSIONS, VOCABULARY] {
        failed(get(&app, uri), 405, "method_not_allowed");
    }
}

#[test]
fn holiday_sets_are_listed_in_order() {
    let reply = get(&app(), "/api/v1/holiday-sets");
    assert_eq!(reply.status, 200);
    let sets = reply.body.as_array().unwrap();
    assert_eq!(sets.len(), 8);
    assert_eq!(sets[0]["id"], "us-federal-reserve");
    assert!(sets[0].get("weekends").is_none());
    assert_eq!(sets[7]["weekends"], 48);
}

#[test]
fn a_holiday_set_lists_its_dates_through_a_year() {
    let app = app();
    let reply = get(&app, "/api/v1/holiday-sets/il-bank-of-israel");
    assert_eq!(reply.status, 200);
    assert_eq!(reply.body["weekends"], 48);
    assert_eq!(reply.body["from"], "2025-01-01");
    assert_eq!(reply.body["through"], "2066-12-31");
    let holidays = reply.body["holidays"].as_array().unwrap();
    assert!(holidays.last().unwrap()["value"].as_str().unwrap().starts_with("2066-"));
    assert!(holidays[0]["description"].is_string());

    let longer = get(&app, "/api/v1/holiday-sets/il-bank-of-israel?through=2070");
    assert_eq!(longer.body["through"], "2070-12-31");
    let last = longer.body["holidays"].as_array().unwrap().last().unwrap().clone();
    assert!(last["value"].as_str().unwrap().starts_with("2070-"));
}

#[test]
fn a_holiday_set_year_must_be_2025_to_2099() {
    let app = app();
    for through in ["2024", "2100", "x", ""] {
        let reply = get(&app, &format!("/api/v1/holiday-sets/target2?through={through}"));
        assert_eq!(reply.body["diagnostics"][0]["path"], "/through", "{through}");
        let detail = failed(reply, 422, "invalid_parameter");
        assert_eq!(detail, "Choose a year from 2025 to 2099.");
    }
}

#[test]
fn an_unknown_holiday_set_is_not_found() {
    let detail = failed(get(&app(), "/api/v1/holiday-sets/nope"), 404, "holiday_set_not_found");
    assert_eq!(detail, "This holiday set is unavailable.");
}

#[test]
fn tours_are_listed_read_and_opened() {
    let app = app();
    let listed = get(&app, "/api/v1/tours");
    assert_eq!(listed.status, 200);
    assert_eq!(listed.body[0]["id"], "tiered-savings-backdate");
    let tour = get(&app, "/api/v1/tours/tiered-savings-backdate");
    assert_eq!(tour.body["steps"][2]["control"], "deposit");
    failed(get(&app, "/api/v1/tours/nope"), 404, "tour_not_found");
    let opened = post(
        &app,
        "/api/v1/tours/tiered-savings-backdate/accounts",
        json!({}),
    );
    assert_eq!(opened.status, 201);
    let id = opened.body["id"].as_str().unwrap();
    assert_eq!(opened.header("location"), format!("/api/v1/accounts/{id}"));
    assert_eq!(opened.header("etag"), "\"1\"");
    failed(
        post(&app, "/api/v1/tours/nope/accounts", json!({})),
        404,
        "tour_not_found",
    );
}

#[test]
fn an_account_is_deleted_at_its_revision() {
    let app = app();
    let opened = post(
        &app,
        "/api/v1/tours/tiered-savings-backdate/accounts",
        json!({}),
    );
    let uri = format!("/api/v1/accounts/{}", opened.body["id"].as_str().unwrap());
    failed(
        send(&app, "DELETE", &uri, &[], ""),
        428,
        "revision_required",
    );
    failed(
        send(&app, "DELETE", &uri, &[("if-match", "\"2\"")], ""),
        412,
        "revision_conflict",
    );
    assert_eq!(
        send(&app, "DELETE", &uri, &[("if-match", "\"1\"")], "").status,
        204
    );
    failed(
        send(&app, "DELETE", &uri, &[("if-match", "\"1\"")], ""),
        404,
        "account_not_found",
    );
}

#[test]
fn a_type_without_instalment_fixing_still_takes_a_fix_and_a_solve_without_one_releases_it() {
    let app = app();
    let fixture = |text: &str| serde_json::from_str::<Value>(text).unwrap();
    let mut configuration = fixture(include_str!("../../fixtures/mortgage.json"));
    configuration["name"] = json!("mortgage_without_fixing");
    let mut presentation = fixture(include_str!("../../fixtures/mortgage.presentation.json"));
    presentation["schedule"] = json!({ "fixable": false });
    let published = post(
        &app,
        REVISIONS,
        json!({ "configuration": configuration, "presentation": presentation }),
    );
    assert_eq!(published.status, 201, "{}", published.body);
    assert_eq!(published.body["display"]["schedule"]["fixable"], false);

    let preview = post(
        &app,
        OPENINGS,
        json!({ "productRevision": published.body["product_revision"], "form": {
            "mode": "forecast", "opened_on": "2027-03-15", "values": { "loan_amount": "300000" }
        } }),
    );
    assert_eq!(preview.status, 201, "{}", preview.body);
    let opened = post(
        &app,
        "/api/v1/accounts",
        json!({ "label": "Unfixable mortgage", "previewId": preview.body["id"] }),
    );
    assert_eq!(opened.status, 201, "{}", opened.body);
    let account = opened.header("location").to_owned();

    // Fixing is a screen setting: the API still fixes an instalment, as a solve with `fixed` asks.
    let solve = |revision: &str, fixed: Value| {
        let action = json!({ "action": {
            "kind": "solve", "from": "2027-03-15", "fixed": fixed, "adjust_final": true
        } });
        let quoted = format!("\"{revision}\"");
        let headers = [JSON, ("if-match", quoted.as_str())];
        let preview = send(
            &app,
            "POST",
            &format!("{account}/previews"),
            &headers,
            &action.to_string(),
        );
        assert_eq!(preview.status, 201, "{}", preview.body);
        let apply = format!(
            "{account}/previews/{}/apply",
            preview.body["id"].as_str().unwrap()
        );
        let applied = send(&app, "POST", &apply, &[("if-match", quoted.as_str())], "");
        assert_eq!(applied.status, 200, "{}", applied.body);
    };
    let first = |app: &Router| {
        let read = get(app, &account);
        read.body["record"]["snapshot"]["instalments"][0].clone()
    };
    solve("1", json!({ "2027-04-15": "1000" }));
    let fixed = first(&app);
    assert_eq!(
        (&fixed["date"], &fixed["amount"], &fixed["fixed"]),
        (&json!("2027-04-15"), &json!("1000"), &json!(true))
    );
    // The dialog of such a type sends no fixes, so a re-solve calculates every instalment again.
    solve("2", json!({}));
    let released = first(&app);
    assert_eq!(
        (&released["date"], &released["fixed"]),
        (&json!("2027-04-15"), &json!(false))
    );
    assert_ne!(released["amount"], "1000");
}
