//! The router's real requests and responses, checked against `api/openapi.json`.

use crate::router::{ROUTES, router};
use crate::service::Service;
use axum::Router;
use axum::body::{Body, to_bytes};
use futures::executor::block_on;
use http::{HeaderMap, Request};
use jsonschema::ValidationError;
use jsonschema::error::ValidationErrorKind;
use serde_json::{Value, json};
use std::cell::RefCell;
use std::collections::BTreeSet;
use std::sync::Arc;
use tower::ServiceExt;

const SPEC: &str = include_str!("../../../api/openapi.json");
const METHODS: [&str; 5] = ["get", "post", "put", "patch", "delete"];
const JSON: (&str, &str) = ("content-type", "application/json");

/// An operation as the document names it: method and path template.
type Operation = (&'static str, &'static str);

const VALIDATE: Operation = ("POST", "/account-type-validations");
const TYPES: Operation = ("GET", "/account-type-revisions");
const PUBLISH: Operation = ("POST", "/account-type-revisions");
const TYPE: Operation = ("GET", "/account-type-revisions/{revision}");
const OPENING: Operation = ("POST", "/account-opening-previews");
const COMPARE: Operation = ("POST", "/account-type-comparisons");
const ACCOUNTS: Operation = ("GET", "/accounts");
const OPEN: Operation = ("POST", "/accounts");
const ACCOUNT: Operation = ("GET", "/accounts/{id}");
const TERMS: Operation = ("GET", "/accounts/{id}/terms");
const POSTINGS: Operation = ("GET", "/accounts/{id}/postings");
const PREVIEW: Operation = ("POST", "/accounts/{id}/previews");
const COMPARISON: Operation = ("GET", "/accounts/{id}/comparison");
const CHART: Operation = ("GET", "/accounts/{id}/chart");
const APPLY: Operation = ("POST", "/accounts/{id}/previews/{previewId}/apply");
const CALENDARS: Operation = ("GET", "/calendar-revisions");
const PUBLISH_CALENDAR: Operation = ("POST", "/calendar-revisions");
const CALENDAR: Operation = ("GET", "/calendar-revisions/{revision}");
const HOLIDAY_SETS: Operation = ("GET", "/holiday-sets");
const HOLIDAY_SET: Operation = ("GET", "/holiday-sets/{id}");
const EXPRESSION: Operation = ("POST", "/expression-validations");
const VOCABULARY: Operation = ("POST", "/expression-vocabularies");
const RESET: Operation = ("POST", "/workspace/reset");
const EXPORT: Operation = ("GET", "/workspace/export");
const IMPORT: Operation = ("POST", "/workspace/import");
const DELETE_ACCOUNT: Operation = ("DELETE", "/accounts/{id}");
const TOURS: Operation = ("GET", "/tours");
const TOUR: Operation = ("GET", "/tours/{id}");
const OPEN_TOUR: Operation = ("POST", "/tours/{id}/accounts");

/// Operation, path, headers, body and expected status.
type Case<'a> = (Operation, &'a str, &'a [(&'a str, &'a str)], &'a str, u16);

struct Reply {
    headers: HeaderMap,
    body: Value,
}

/// A seeded workspace that holds every exchange to the contract.
struct Api {
    spec: Value,
    app: Router,
    covered: RefCell<BTreeSet<(String, String, u16)>>,
    /// The action kinds and override types of the previews that succeeded.
    previewed: RefCell<(BTreeSet<String>, BTreeSet<String>)>,
}

impl Api {
    fn new() -> Self {
        let service = Arc::new(Service::new(Arc::new(crate::tests::seeded_store())));
        block_on(service.ensure_seeded()).unwrap();
        Self {
            spec: serde_json::from_str(SPEC).unwrap(),
            app: router(service),
            covered: RefCell::default(),
            previewed: RefCell::default(),
        }
    }

    /// Follows a `$ref` within the document.
    fn resolve<'a>(&'a self, node: &'a Value) -> &'a Value {
        match node["$ref"].as_str() {
            Some(reference) => self.resolve(
                self.spec
                    .pointer(reference.trim_start_matches('#'))
                    .unwrap_or_else(|| panic!("dangling {reference}")),
            ),
            None => node,
        }
    }

    #[track_caller]
    fn validate(&self, schema: &Value, instance: &Value, context: &str) {
        let mut root = schema.clone();
        root["components"] = self.spec["components"].clone();
        let validator = jsonschema::draft202012::options()
            .should_validate_formats(true)
            .build(&root)
            .unwrap_or_else(|error| panic!("{context}: unusable schema: {error}"));
        let mut errors = Vec::new();
        for error in validator.iter_errors(instance) {
            describe(&error, &mut errors);
        }
        assert!(errors.is_empty(), "{context}:\n{}", errors.join("\n"));
    }

    /// Sends one request and checks the answer against what the document says
    /// `operation` returns with `status`. A successful request is checked too.
    /// For 405, a method the path does not serve is sent instead.
    #[track_caller]
    fn call(
        &self,
        operation: Operation,
        uri: &str,
        headers: &[(&str, &str)],
        body: &str,
        status: u16,
    ) -> Reply {
        let (method, template) = operation;
        let sent = if status == 405 { "PATCH" } else { method };
        let context = format!("{sent} {uri} as {method} {template} {status}");
        assert_matches(template, uri, &context);

        let mut request = Request::builder().method(sent).uri(format!("/api/v1{uri}"));
        for (name, value) in headers {
            request = request.header(*name, *value);
        }
        let request = request.body(Body::from(body.to_owned())).unwrap();
        let response = block_on(self.app.clone().oneshot(request)).unwrap();
        let actual = response.status().as_u16();
        let reply_headers = response.headers().clone();
        let bytes = block_on(to_bytes(response.into_body(), usize::MAX)).unwrap();
        let reply: Value = if bytes.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&bytes).unwrap()
        };
        assert_eq!(actual, status, "{context}: {reply}");
        assert_eq!(reply_headers["cache-control"], "no-store", "{context}");

        let item = &self.spec["paths"][template];
        let described = &item[method.to_lowercase()];
        let documented = &described["responses"][status.to_string()];
        assert!(!documented.is_null(), "{context}: undocumented status");
        let documented = self.resolve(documented);
        match documented.get("content") {
            Some(content) => {
                assert_eq!(
                    reply_headers["content-type"], "application/json",
                    "{context}"
                );
                self.validate(&content["application/json"]["schema"], &reply, &context);
            }
            None => assert!(bytes.is_empty(), "{context}: unexpected body {reply}"),
        }
        for (name, header) in documented["headers"].as_object().into_iter().flatten() {
            let header = self.resolve(header);
            let value = reply_headers
                .get(name.as_str())
                .unwrap_or_else(|| panic!("{context}: missing header {name}"))
                .to_str()
                .unwrap();
            let context = format!("{context}: header {name}");
            self.validate(&header["schema"], &json!(value), &context);
        }
        if status < 300 {
            self.check_request(item, described, uri, headers, body, &context);
            if operation == PREVIEW {
                let action = &serde_json::from_str::<Value>(body).unwrap()["action"];
                let mut previewed = self.previewed.borrow_mut();
                previewed
                    .0
                    .extend(action["kind"].as_str().map(str::to_owned));
                let change = action["change"]["type"].as_str();
                previewed.1.extend(change.map(str::to_owned));
            }
        }
        self.covered
            .borrow_mut()
            .insert((method.to_owned(), template.to_owned(), status));
        Reply {
            headers: reply_headers,
            body: reply,
        }
    }

    /// The parameters and body of a request the API accepted.
    #[track_caller]
    fn check_request(
        &self,
        item: &Value,
        described: &Value,
        uri: &str,
        headers: &[(&str, &str)],
        body: &str,
        context: &str,
    ) {
        let query = uri.split_once('?').map_or("", |(_, query)| query);
        let parameters = [item, described]
            .into_iter()
            .filter_map(|node| node["parameters"].as_array())
            .flatten()
            .map(|parameter| self.resolve(parameter));
        for parameter in parameters {
            let name = parameter["name"].as_str().unwrap();
            let value = match parameter["in"].as_str().unwrap() {
                "header" => headers
                    .iter()
                    .find(|(header, _)| header.eq_ignore_ascii_case(name))
                    .map(|(_, value)| *value),
                "query" => query
                    .split('&')
                    .filter_map(|pair| pair.split_once('='))
                    .find(|(key, _)| *key == name)
                    .map(|(_, value)| value),
                _ => continue,
            };
            let context = format!("{context}: parameter {name}");
            let Some(value) = value else {
                assert_ne!(parameter["required"], true, "{context} was not sent");
                continue;
            };
            let value = if parameter["schema"]["type"] == "integer" {
                json!(value.parse::<i64>().unwrap())
            } else {
                json!(value)
            };
            self.validate(&parameter["schema"], &value, &context);
        }
        match described.get("requestBody") {
            Some(documented) => {
                let schema = &self.resolve(documented)["content"]["application/json"]["schema"];
                let body = serde_json::from_str(body).unwrap();
                self.validate(schema, &body, &format!("{context}: request body"));
            }
            None => assert!(body.is_empty(), "{context}: the body is undocumented"),
        }
    }

    #[track_caller]
    fn get(&self, operation: Operation, uri: &str) -> Value {
        self.call(operation, uri, &[], "", 200).body
    }

    #[track_caller]
    fn post(&self, operation: Operation, uri: &str, body: Value) -> Value {
        self.call(operation, uri, &[JSON], &body.to_string(), 201)
            .body
    }

    /// Previews an opening and opens the account. Returns the preview's snapshot
    /// and the account.
    #[track_caller]
    fn open(&self, revision: &str, inputs: Value) -> (Value, Value) {
        let preview = self.post(
            OPENING,
            "/account-opening-previews",
            json!({ "productRevision": revision, "inputs": inputs }),
        );
        let body = json!({ "label": "Conformance", "previewId": preview["id"] });
        let account = self.post(OPEN, "/accounts", body.clone());
        // Repeating the request answers from what is stored.
        assert_eq!(self.post(OPEN, "/accounts", body), account);
        (preview["snapshot"].clone(), account)
    }

    #[track_caller]
    fn revision(&self, id: &str) -> String {
        let detail = self.get(ACCOUNT, &format!("/accounts/{id}"));
        format!("\"{}\"", detail["record"]["revision"])
    }

    /// Previews an action on the account as it stands, applies it, repeats the
    /// apply and reads the account back. Returns the preview's snapshot.
    #[track_caller]
    fn act(&self, id: &str, action: Value) -> Value {
        let revision = self.revision(id);
        let headers = [JSON, ("if-match", revision.as_str())];
        let body = json!({ "action": action }).to_string();
        let uri = format!("/accounts/{id}/previews");
        let preview = self.call(PREVIEW, &uri, &headers, &body, 201).body;
        let uri = format!("{uri}/{}/apply", preview["id"].as_str().unwrap());
        let headers = [("if-match", revision.as_str())];
        let applied = self.call(APPLY, &uri, &headers, "", 200).body;
        assert_eq!(self.call(APPLY, &uri, &headers, "", 200).body, applied);
        self.revision(id);
        preview["snapshot"].clone()
    }

    /// Applies an override in force from `from` until `to`, and returns the
    /// account's terms on `from`.
    #[track_caller]
    fn change(&self, id: &str, from: &str, to: Option<&str>, change: Value) -> Value {
        let mut action = json!({ "kind": "override", "from": from, "change": change });
        if let Some(to) = to {
            action["to"] = to.into();
        }
        self.act(id, action);
        self.terms(id, from)
    }

    #[track_caller]
    fn terms(&self, id: &str, date: &str) -> Value {
        self.get(TERMS, &format!("/accounts/{id}/terms?asOf={date}"))
    }

    /// Every `(method, template, status)` in the document.
    fn documented(&self) -> BTreeSet<(String, String, u16)> {
        let mut documented = BTreeSet::new();
        for (template, item) in self.spec["paths"].as_object().unwrap() {
            for method in METHODS {
                let responses = item[method]["responses"].as_object();
                for status in responses.into_iter().flat_map(|map| map.keys()) {
                    documented.insert((
                        method.to_uppercase(),
                        template.clone(),
                        status.parse().unwrap(),
                    ));
                }
            }
        }
        documented
    }
}

/// One line per failed keyword, looking inside `oneOf` and `anyOf` so that the
/// pointer reaches the offending field.
fn describe(error: &ValidationError, lines: &mut Vec<String>) {
    match error.kind() {
        ValidationErrorKind::OneOfNotValid { context } | ValidationErrorKind::AnyOf { context } => {
            for nested in context.iter().flatten() {
                describe(nested, lines);
            }
        }
        _ => {
            // A whole resource would bury the pointers.
            let message: String = error.to_string().chars().take(200).collect();
            lines.push(format!(
                "  at {} against {}: {message}",
                error.instance_path(),
                error.schema_path()
            ));
        }
    }
}

#[track_caller]
fn assert_matches(template: &str, uri: &str, context: &str) {
    let path = uri.split('?').next().unwrap();
    let segments: Vec<_> = path.split('/').collect();
    let expected: Vec<_> = template.split('/').collect();
    let matches = segments.len() == expected.len()
        && expected
            .iter()
            .zip(&segments)
            .all(|(expected, actual)| expected.starts_with('{') || expected == actual);
    assert!(matches, "{context}: the path is not of the template");
}

fn reserve() -> Value {
    json!({
        "name": "conformance_reserve",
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

fn daily(name: &str) -> Value {
    json!({
        "name": name, "frequency": "Daily", "end_type": "NoEnd",
        "business_day_adjustment": "AnyDay", "interval_expression": "1",
        "start_date_expression": "account.start_date", "end_date_expression": null,
        "number_of_repeats_expression": null
    })
}

fn flat_rate(rate: &str) -> Value {
    json!([{ "from": "0", "to": "1000000000000", "rate": rate }])
}

fn solve(from: &str, first_instalment: &str) -> Value {
    json!({
        "kind": "solve", "from": from,
        "fixed": { first_instalment: "3000" }, "adjust_final": true
    })
}

fn holiday_set_cases(api: &Api) {
    api.get(HOLIDAY_SETS, "/holiday-sets");
    api.get(HOLIDAY_SET, "/holiday-sets/us-federal-reserve");
    api.get(HOLIDAY_SET, "/holiday-sets/il-bank-of-israel?through=2030");
    api.call(HOLIDAY_SET, "/holiday-sets/target2?through=2024", &[], "", 422);
    api.call(HOLIDAY_SET, "/holiday-sets/nope", &[], "", 404);
    api.call(HOLIDAY_SETS, "/holiday-sets", &[], "", 405);
    api.call(HOLIDAY_SET, "/holiday-sets/target2", &[], "", 405);
}

#[test]
fn the_document_and_the_router_serve_the_same_operations() {
    let api = Api::new();
    let documented: BTreeSet<_> = api
        .documented()
        .into_iter()
        .map(|(method, template, _)| (method, template))
        .collect();
    let served: BTreeSet<_> = ROUTES
        .iter()
        .map(|(method, template)| (method.to_string(), template.to_string()))
        .collect();
    assert_eq!(served, documented);
}

#[test]
#[should_panic(expected = "/code")]
fn a_body_that_breaks_the_contract_is_reported() {
    let api = Api::new();
    let schema = json!({ "$ref": "#/components/schemas/Error" });
    api.validate(&schema, &json!({ "code": 1, "detail": "" }), "check");
}

#[test]
fn every_documented_response_conforms() {
    let api = Api::new();
    let configuration = json!({ "configuration": reserve() }).to_string();
    let rejected = r#"{ "configuration": {} }"#;
    let tiered: Value = serde_json::from_str(include_str!("../../fixtures/tiered-savings-v2.json")).unwrap();
    let from_tiered = json!({
        "configuration": tiered, "base_revision": "tiered-savings-v2", "note": "Edited"
    })
    .to_string();
    let from_missing =
        json!({ "configuration": reserve(), "base_revision": "missing" }).to_string();
    let bad_base = json!({ "configuration": reserve(), "base_revision": 3 }).to_string();
    let from_foreign =
        json!({ "configuration": reserve(), "base_revision": "tiered-savings-v2" }).to_string();
    let nameless = {
        let mut named = reserve();
        named["name"] = json!("");
        json!({ "configuration": named }).to_string()
    };
    let long_note = json!({ "configuration": reserve(), "note": "x".repeat(201) }).to_string();
    let text = [("content-type", "text/plain")];
    let opening = json!({
        "productRevision": "tiered-savings-v2",
        "inputs": { "mode": "live", "opened_on": "2027-01-01", "properties": { "margin": "0" } }
    });
    let unknown_type = json!({ "productRevision": "missing", "inputs": {} }).to_string();
    let bad_opening =
        json!({ "productRevision": "tiered-savings-v2", "inputs": { "mode": "live" } }).to_string();
    let not_a_document =
        json!({ "configuration": reserve(), "presentation": "document" }).to_string();
    let bad_document = json!({
        "configuration": reserve(),
        "presentation": { "presentation_version": 1, "positions": { "nope": {} } }
    })
    .to_string();
    let both = json!({
        "productRevision": "fixed-mortgage-v1", "inputs": {},
        "form": { "opened_on": "2025-01-15" }
    })
    .to_string();
    let empty_form = json!({
        "productRevision": "fixed-mortgage-v1",
        "form": { "opened_on": "2025-01-15", "values": {} }
    })
    .to_string();
    let good_form = json!({
        "productRevision": "fixed-mortgage-v1",
        "form": { "mode": "forecast", "opened_on": "2025-01-15", "values": { "loan_amount": "1000" } }
    })
    .to_string();
    let compared = json!({
        "left": "tiered-savings-v2", "right": "fixed-mortgage-v1", "through": "2027-01-31",
        "form": { "mode": "live", "opened_on": "2027-01-01", "values": { "initial_deposit": "20000", "margin_percent": "0" } }
    })
    .to_string();
    let compared_forecast = json!({
        "left": "fixed-mortgage-v1", "right": "calendar-mortgage-v1",
        "form": { "mode": "forecast", "opened_on": "2025-01-15", "values": { "loan_amount": "500000", "term_years": "30" } }
    })
    .to_string();
    let compared_unknown = json!({
        "left": "missing", "right": "tiered-savings-v2",
        "form": { "opened_on": "2027-01-01" }
    })
    .to_string();
    let compared_early = json!({
        "left": "tiered-savings-v2", "right": "tiered-savings-v2", "through": "2026-12-31",
        "form": { "opened_on": "2027-01-01" }
    })
    .to_string();
    let compared_draft = json!({
        "left": "tiered-savings-v2",
        "right": { "draft": { "configuration": serde_json::from_str::<Value>(include_str!("../../fixtures/tiered-savings-v2.json")).unwrap() } },
        "through": "2027-01-31",
        "form": { "mode": "live", "opened_on": "2027-01-01", "values": { "initial_deposit": "20000", "margin_percent": "0" } }
    })
    .to_string();
    let compared_bad_draft = json!({
        "left": "tiered-savings-v2", "right": { "draft": {} },
        "form": { "opened_on": "2027-01-01" }
    })
    .to_string();
    let compared_rejected_draft = json!({
        "left": "tiered-savings-v2", "right": { "draft": { "configuration": {} } },
        "form": { "mode": "live", "opened_on": "2027-01-01", "values": { "initial_deposit": "20000", "margin_percent": "0" } }
    })
    .to_string();
    let stale = [JSON, ("if-match", "\"9\"")];
    let current = [JSON, ("if-match", "\"1\"")];
    let post_deposit = json!({ "action": {
        "kind": "post", "transaction_type": "deposit", "amount": "5", "value_date": "2026-12-31"
    }})
    .to_string();

    let expression = |text: &str, place: &str| {
        json!({ "configuration": reserve(), "expression": text, "place": place }).to_string()
    };
    let expression_ok = expression("account.cash + 1", "scheduled_amount");
    let expression_wrong = expression("account.nope", "scheduled_amount");
    let mut duplicated = reserve();
    duplicated["positions"] = json!(["cash", "cash"]);
    let expression_unscoped = json!({
        "configuration": duplicated, "expression": "1", "place": "validation"
    })
    .to_string();
    let expression_malformed = json!({ "configuration": reserve(), "expression": "1" }).to_string();
    let vocabulary_ok = json!({ "configuration": reserve() }).to_string();
    let vocabulary_unscoped = json!({ "configuration": duplicated }).to_string();

    #[rustfmt::skip]
    let cases: &[Case] = &[
        (EXPRESSION, "/expression-validations", &[JSON], &expression_ok, 200),
        (EXPRESSION, "/expression-validations", &[JSON], &expression_wrong, 200),
        (EXPRESSION, "/expression-validations", &[JSON], &expression_malformed, 400),
        (EXPRESSION, "/expression-validations", &[], "", 405),
        (EXPRESSION, "/expression-validations", &text, "{}", 415),
        (EXPRESSION, "/expression-validations", &[JSON], &expression_unscoped, 422),
        (VOCABULARY, "/expression-vocabularies", &[JSON], &vocabulary_ok, 200),
        (VOCABULARY, "/expression-vocabularies", &[JSON], "{}", 400),
        (VOCABULARY, "/expression-vocabularies", &[], "", 405),
        (VOCABULARY, "/expression-vocabularies", &text, "{}", 415),
        (VOCABULARY, "/expression-vocabularies", &[JSON], &vocabulary_unscoped, 422),
        (VALIDATE, "/account-type-validations", &[JSON], &configuration, 200),
        (VALIDATE, "/account-type-validations", &[JSON], "[]", 400),
        (VALIDATE, "/account-type-validations", &[], "", 405),
        (VALIDATE, "/account-type-validations", &text, "{}", 415),
        (VALIDATE, "/account-type-validations", &[JSON], rejected, 422),
        (VALIDATE, "/account-type-validations", &[JSON], &not_a_document, 400),
        (VALIDATE, "/account-type-validations", &[JSON], &bad_document, 422),
        (TYPES, "/account-type-revisions", &[], "", 200),
        (PUBLISH, "/account-type-revisions", &[JSON], &configuration, 201),
        (PUBLISH, "/account-type-revisions", &[JSON], "nonsense", 400),
        (PUBLISH, "/account-type-revisions", &[], "", 405),
        (PUBLISH, "/account-type-revisions", &text, "{}", 415),
        (PUBLISH, "/account-type-revisions", &[JSON], rejected, 422),
        (PUBLISH, "/account-type-revisions", &[JSON], &not_a_document, 400),
        (PUBLISH, "/account-type-revisions", &[JSON], &bad_document, 422),
        (PUBLISH, "/account-type-revisions", &[JSON], &from_tiered, 201),
        (PUBLISH, "/account-type-revisions", &[JSON], &from_tiered, 409),
        (PUBLISH, "/account-type-revisions", &[JSON], &from_missing, 404),
        (PUBLISH, "/account-type-revisions", &[JSON], &bad_base, 400),
        (PUBLISH, "/account-type-revisions", &[JSON], &from_foreign, 422),
        (PUBLISH, "/account-type-revisions", &[JSON], &long_note, 422),
        (PUBLISH, "/account-type-revisions", &[JSON], &nameless, 422),
        (VALIDATE, "/account-type-validations", &[JSON], &nameless, 422),
        (TYPES, "/account-type-revisions?lineage=tiered_savings", &[], "", 200),
        (TYPE, "/account-type-revisions/tiered-savings-v2", &[], "", 200),
        (TYPE, "/account-type-revisions/missing", &[], "", 404),
        (TYPE, "/account-type-revisions/missing", &[], "", 405),
        (OPENING, "/account-opening-previews", &[JSON], "{}", 400),
        (OPENING, "/account-opening-previews", &[JSON], &unknown_type, 404),
        (OPENING, "/account-opening-previews", &[], "", 405),
        (OPENING, "/account-opening-previews", &text, "{}", 415),
        (OPENING, "/account-opening-previews", &[JSON], &bad_opening, 422),
        (OPENING, "/account-opening-previews", &[JSON], &both, 400),
        (OPENING, "/account-opening-previews", &[JSON], &good_form, 201),
        (OPENING, "/account-opening-previews", &[JSON], &empty_form, 422),
        (COMPARE, "/account-type-comparisons", &[JSON], &compared, 200),
        (COMPARE, "/account-type-comparisons", &[JSON], &compared_forecast, 200),
        (COMPARE, "/account-type-comparisons", &[JSON], &compared_draft, 200),
        (COMPARE, "/account-type-comparisons", &[JSON], &compared_rejected_draft, 200),
        (COMPARE, "/account-type-comparisons", &[JSON], &compared_bad_draft, 400),
        (COMPARE, "/account-type-comparisons", &[JSON], "{}", 400),
        (COMPARE, "/account-type-comparisons", &[JSON], &compared_unknown, 404),
        (COMPARE, "/account-type-comparisons", &[], "", 405),
        (COMPARE, "/account-type-comparisons", &text, "{}", 415),
        (COMPARE, "/account-type-comparisons", &[JSON], &compared_early, 422),
        (ACCOUNTS, "/accounts", &[], "", 200),
        (OPEN, "/accounts", &[JSON], "{}", 400),
        (OPEN, "/accounts", &[JSON], r#"{"label":"a","previewId":"missing"}"#, 404),
        (OPEN, "/accounts", &[], "", 405),
        (OPEN, "/accounts", &text, "{}", 415),
        (ACCOUNT, "/accounts/tiered-savings", &[], "", 200),
        (ACCOUNT, "/accounts/missing", &[], "", 404),
        (ACCOUNT, "/accounts/missing", &[], "", 405),
        (TERMS, "/accounts/tiered-savings/terms?asOf=2027-01-04", &[], "", 200),
        (TERMS, "/accounts/tiered-savings/terms", &[], "", 400),
        (TERMS, "/accounts/missing/terms?asOf=2027-01-04", &[], "", 404),
        (TERMS, "/accounts/tiered-savings/terms", &[], "", 405),
        (TERMS, "/accounts/tiered-savings/terms?asOf=2020-01-01", &[], "", 422),
        (COMPARISON, "/accounts/credit-card/comparison?with=credit-card-twin", &[], "", 200),
        (COMPARISON, "/accounts/credit-card/comparison", &[], "", 400),
        (COMPARISON, "/accounts/missing/comparison?with=credit-card", &[], "", 404),
        (COMPARISON, "/accounts/credit-card/comparison?with=missing", &[], "", 404),
        (COMPARISON, "/accounts/credit-card/comparison?with=credit-card", &[], "", 422),
        (COMPARISON, "/accounts/credit-card/comparison?with=tiered-savings", &[], "", 422),
        (COMPARISON, "/accounts/credit-card/comparison?with=credit-card-twin", &[], "", 405),
        (CHART, "/accounts/fixed-mortgage/chart", &[], "", 200),
        (CHART, "/accounts/fixed-mortgage-forecast/chart", &[], "", 200),
        (CHART, "/accounts/fixed-mortgage/chart", &[], "", 405),
        (POSTINGS, "/accounts/tiered-savings/postings?offset=1&limit=2", &[], "", 200),
        (POSTINGS, "/accounts/tiered-savings/postings?limit=0", &[], "", 400),
        (POSTINGS, "/accounts/missing/postings", &[], "", 404),
        (POSTINGS, "/accounts/missing/postings", &[], "", 405),
        (PREVIEW, "/accounts/tiered-savings/previews", &current, "{}", 400),
        (PREVIEW, "/accounts/missing/previews", &current, &post_deposit, 404),
        (PREVIEW, "/accounts/tiered-savings/previews", &[], "", 405),
        (PREVIEW, "/accounts/tiered-savings/previews", &stale, &post_deposit, 412),
        (PREVIEW, "/accounts/tiered-savings/previews", &[("if-match", "\"1\"")], "{}", 415),
        (PREVIEW, "/accounts/fixed-mortgage/previews", &current, &post_deposit, 422),
        (PREVIEW, "/accounts/tiered-savings/previews", &[JSON], &post_deposit, 428),
        (APPLY, "/accounts/tiered-savings/previews/missing/apply", &[("if-match", "1")], "", 400),
        (APPLY, "/accounts/tiered-savings/previews/missing/apply", &current, "", 404),
        (APPLY, "/accounts/tiered-savings/previews/missing/apply", &[], "", 405),
        (APPLY, "/accounts/tiered-savings/previews/missing/apply", &[], "", 428),
        (EXPORT, "/workspace/export", &[], "", 405),
        (IMPORT, "/workspace/import", &[], "", 405),
        (IMPORT, "/workspace/import", &text, "{}", 415),
        (IMPORT, "/workspace/import", &[JSON], r#"{"format":"other"}"#, 422),
        (RESET, "/workspace/reset", &[], "", 405),
        (RESET, "/workspace/reset", &[], "", 204),
    ];
    for &(operation, uri, headers, body, status) in cases {
        api.call(operation, uri, headers, body, status);
    }

    let missing = api.call(CHART, "/accounts/missing/chart", &[], "", 404).body;
    assert_eq!(missing["code"], "account_not_found");

    // The answers that need an id the service chose.
    let preview = api.post(OPENING, "/account-opening-previews", opening);
    let body = json!({ "label": "Savings", "previewId": preview["id"] }).to_string();
    let opened = api.call(OPEN, "/accounts", &[JSON], &body, 201);
    api.get(
        ACCOUNT,
        opened.headers["location"]
            .to_str()
            .unwrap()
            .trim_start_matches("/api/v1"),
    );

    let uri = "/accounts/tiered-savings/previews";
    let preview = api.call(PREVIEW, uri, &current, &post_deposit, 201).body;
    let apply = format!("{uri}/{}/apply", preview["id"].as_str().unwrap());
    api.call(APPLY, &apply, &[("if-match", "\"3\"")], "", 412);
    api.call(APPLY, &apply, &[("if-match", "\"1\"")], "", 200);

    let exported = api.call(EXPORT, "/workspace/export", &[], "", 200).body;
    api.call(IMPORT, "/workspace/import", &[JSON], "not json", 400);
    api.call(IMPORT, "/workspace/import", &[JSON], &exported.to_string(), 204);

    calendar_cases(&api, &text);
    holiday_set_cases(&api);
    tour_cases(&api);

    assert_eq!(*api.covered.borrow(), api.documented());
}

/// The tour routes and the deletion of the account a tour opens.
fn tour_cases(api: &Api) {
    let tour = "/tours/tiered-savings-backdate";
    api.call(TOURS, "/tours", &[], "", 200);
    api.call(TOURS, "/tours", &[], "", 405);
    api.call(TOUR, tour, &[], "", 200);
    api.call(TOUR, "/tours/nope", &[], "", 404);
    api.call(TOUR, tour, &[], "", 405);
    for studio in ["build-simple-savings", "build-term-loan"] {
        api.call(TOUR, &format!("/tours/{studio}"), &[], "", 200);
        api.call(OPEN_TOUR, &format!("/tours/{studio}/accounts"), &[], "", 409);
    }
    let opened = api.call(OPEN_TOUR, &format!("{tour}/accounts"), &[], "", 201);
    api.call(OPEN_TOUR, "/tours/nope/accounts", &[], "", 404);
    api.call(OPEN_TOUR, &format!("{tour}/accounts"), &[], "", 405);

    let uri = format!("/accounts/{}", opened.body["id"].as_str().unwrap());
    api.call(DELETE_ACCOUNT, &uri, &[], "", 428);
    api.call(DELETE_ACCOUNT, &uri, &[("if-match", "x")], "", 400);
    api.call(DELETE_ACCOUNT, &uri, &[("if-match", "\"9\"")], "", 412);
    api.call(DELETE_ACCOUNT, &uri, &[("if-match", "\"1\"")], "", 204);
    api.call(DELETE_ACCOUNT, &uri, &[("if-match", "\"1\"")], "", 404);
}

/// The calendar routes; the ids are the ones the service chose.
fn calendar_cases(api: &Api, text: &[(&str, &str)]) {
    let listed = api.get(CALENDARS, "/calendar-revisions");
    let bank = listed.as_array().unwrap()[0].clone();
    let id = bank["revision"].as_str().unwrap();
    api.get(CALENDARS, "/calendar-revisions?lineage=bank_fixture");
    api.get(CALENDAR, &format!("/calendar-revisions/{id}"));
    let published = api.call(
        PUBLISH_CALENDAR,
        "/calendar-revisions",
        &[JSON],
        &json!({ "calendar": bank["calendar"], "base_revision": id }).to_string(),
        201,
    );
    assert_eq!(
        published.headers["location"],
        format!(
            "/api/v1/calendar-revisions/{}",
            published.body["revision"].as_str().unwrap()
        )
    );
    let stale = json!({ "calendar": bank["calendar"], "base_revision": id }).to_string();
    let missing = json!({ "calendar": bank["calendar"], "base_revision": "missing" }).to_string();
    let foreign = json!({
        "calendar": { "name": "other", "is_default": false, "holidays": [] }, "base_revision": id
    })
    .to_string();
    let invalid = json!({ "calendar": { "name": "x", "holidays": 3 } }).to_string();
    #[rustfmt::skip]
    let cases: &[Case] = &[
        (PUBLISH_CALENDAR, "/calendar-revisions", &[JSON], &stale, 409),
        (PUBLISH_CALENDAR, "/calendar-revisions", &[JSON], &missing, 404),
        (PUBLISH_CALENDAR, "/calendar-revisions", &[JSON], &foreign, 422),
        (PUBLISH_CALENDAR, "/calendar-revisions", &[JSON], &invalid, 422),
        (PUBLISH_CALENDAR, "/calendar-revisions", &[JSON], "nonsense", 400),
        (PUBLISH_CALENDAR, "/calendar-revisions", &[JSON], "{}", 400),
        (PUBLISH_CALENDAR, "/calendar-revisions", &[], "", 405),
        (PUBLISH_CALENDAR, "/calendar-revisions", text, "{}", 415),
        (CALENDAR, "/calendar-revisions/missing", &[], "", 404),
        (CALENDAR, "/calendar-revisions/missing", &[], "", 405),
    ];
    for &(operation, uri, headers, body, status) in cases {
        api.call(operation, uri, headers, body, status);
    }
}

#[test]
fn live_savings_views_and_terms_conform() {
    let api = Api::new();
    let id = "tiered-savings";
    api.terms(id, "2026-12-31");
    api.get(POSTINGS, &format!("/accounts/{id}/postings"));
    let backdated = api.act(
        id,
        json!({
            "kind": "post", "transaction_type": "deposit",
            "amount": "10000", "value_date": "2026-12-29"
        }),
    );
    let operations = backdated["operations"].as_array().unwrap();
    let adjustments = &operations.last().unwrap()["adjustments"];
    assert!(!adjustments.as_object().unwrap().is_empty());
    api.act(
        id,
        json!({ "kind": "property", "name": "margin", "from": "2026-12-29", "value": "0.0365" }),
    );
    api.act(id, json!({ "kind": "advance", "to": "2027-01-01" }));

    let (from, to) = ("2026-12-29", Some("2026-12-31"));
    api.change(
        id,
        from,
        to,
        json!({ "type": "rate", "name": "interest", "tiers": flat_rate("0.0365") }),
    );
    api.change(
        id,
        from,
        to,
        json!({
            "type": "replace_amount", "kind": "ScheduledTransaction",
            "name": "interest", "amount_expression": "2"
        }),
    );
    api.change(
        id,
        "2026-12-31",
        Some("2027-01-01"),
        json!({ "type": "suppress", "kind": "ScheduledTransaction", "name": "interest" }),
    );
    api.change(
        id,
        from,
        to,
        json!({ "type": "add_rate", "name": "bonus", "tiers": flat_rate("0.01") }),
    );
    api.change(
        id,
        from,
        to,
        json!({ "type": "add_schedule", "definition": daily("spare") }),
    );
    api.change(
        id,
        from,
        to,
        json!({
            "type": "add_scheduled_transaction", "name": "spare_fee", "schedule": "account:spare",
            "timing": "EndOfDay", "transaction_type": "withdrawal", "amount_expression": "1"
        }),
    );
    let terms = api.change(
        id,
        from,
        None,
        json!({
            "type": "add_scheduled_transaction", "name": "account_fee",
            "new_schedule": daily("own"), "timing": "EndOfDay",
            "transaction_type": "withdrawal", "amount_expression": "1"
        }),
    );
    assert!(terms["overrides"].as_array().unwrap().iter().any(|rule| {
        rule["id"].as_str().unwrap().ends_with(":schedule") && rule["to"].is_null()
    }));
    api.change(
        id,
        "2027-01-01",
        None,
        json!({
            "type": "add_trigger", "name": "deposit_fee", "trigger": "deposit",
            "generated": "withdrawal", "amount_expression": "1"
        }),
    );
    let triggered = api.act(
        id,
        json!({
            "kind": "post", "transaction_type": "deposit",
            "amount": "100", "value_date": "2027-01-01"
        }),
    );
    let postings = triggered["postings"].as_array().unwrap();
    assert!(postings.iter().any(|row| !row["parent"].is_null()));
    for date in ["2026-12-28", "2026-12-29", "2026-12-31", "2027-01-01"] {
        api.terms(id, date);
    }
    api.get(ACCOUNTS, "/accounts");
    api.get(POSTINGS, &format!("/accounts/{id}/postings?limit=200"));

    // A date change needs a type with a date, so it runs on a published type.
    let mut configuration = reserve();
    configuration["dates"] = json!(["review_date"]);
    let published = api.post(
        PUBLISH,
        "/account-type-revisions",
        json!({ "configuration": configuration }),
    );
    let revision = published["product_revision"].as_str().unwrap();
    let (_, dated) = api.open(
        revision,
        json!({
            "mode": "live", "opened_on": "2027-01-03",
            "dates": { "review_date": "2027-06-01" }
        }),
    );
    let changed = api.act(
        dated["id"].as_str().unwrap(),
        json!({ "kind": "date", "name": "review_date", "from": "2027-01-03", "value": "2027-09-01" }),
    );
    assert_eq!(changed["operations"].as_array().unwrap().len(), 1);

    // Every kind a live account takes, and every override type, was previewed.
    let (kinds, types) = api.previewed.borrow().clone();
    let schemas = &api.spec["components"]["schemas"];
    let mapping = schemas["AccountAction"]["discriminator"]["mapping"].as_object();
    let live: BTreeSet<_> = mapping
        .unwrap()
        .keys()
        .filter(|kind| !matches!(kind.as_str(), "solve" | "forecast"))
        .cloned()
        .collect();
    assert_eq!(kinds, live);
    let declared: BTreeSet<_> = schemas["AccountOverride"]["oneOf"]
        .as_array()
        .unwrap()
        .iter()
        .map(|variant| variant["properties"]["type"]["const"].as_str().unwrap())
        .map(str::to_owned)
        .collect();
    assert_eq!(types, declared);
}

#[test]
fn forecast_views_and_terms_conform() {
    let api = Api::new();
    let (opened, account) = api.open(
        "tiered-savings-v2",
        json!({
            "mode": "forecast", "opened_on": "2027-01-01", "currency": "CAD",
            "properties": { "margin": "0.01" }, "dates": {}
        }),
    );
    assert_eq!(opened["mode"], "forecast");
    let savings = account["id"].as_str().unwrap();
    api.terms(savings, "2027-01-01");
    api.change(
        savings,
        "2027-01-01",
        None,
        json!({
            "type": "add_scheduled_transaction", "name": "saving", "schedule": "daily",
            "timing": "StartOfDay", "transaction_type": "deposit", "amount_expression": "100"
        }),
    );
    let projected = api.act(savings, json!({ "kind": "forecast", "to": "2027-02-01" }));
    let rows = projected["projection"]["postings"].as_array().unwrap();
    assert!(!rows.is_empty());
    let page = api.get(POSTINGS, &format!("/accounts/{savings}/postings"));
    assert_eq!(page["total"], 0);

    // The forecast twin, and the live calendar mortgage at its business date 2026-12-31.
    for (mortgage, terms, from, first, to, changed) in [
        ("fixed-mortgage-forecast", "2026-02-01", "2025-01-15", "2026-02-15", "2026-04-15", "2026-03-15"),
        ("calendar-mortgage", "2027-01-01", "2027-01-01", "2027-01-15", "2027-04-15", "2027-03-15"),
    ] {
        api.terms(mortgage, terms);
        let solved = api.act(mortgage, solve(from, first));
        assert!(solved["projection"]["payment"].is_string());
        let projected = api.act(mortgage, json!({ "kind": "forecast", "to": to }));
        let rows = projected["projection"]["postings"].as_array().unwrap();
        assert!(!rows.is_empty());
        api.change(
            mortgage,
            changed,
            None,
            json!({ "type": "rate", "name": "interest", "tiers": flat_rate("0.04") }),
        );
        api.change(
            mortgage,
            changed,
            None,
            json!({
                "type": "add_scheduled_transaction", "name": "overpayment",
                "schedule": "interest", "timing": "EndOfDay",
                "transaction_type": "redemption", "amount_expression": "100"
            }),
        );
    }
    let mut schedule = daily("review");
    schedule["frequency"] = "Monthly".into();
    schedule["business_day_adjustment"] = "NextBusinessDay".into();
    schedule["calendar_names"] = json!(["bank_fixture"]);
    let terms = api.change(
        "calendar-mortgage",
        "2027-01-01",
        None,
        json!({ "type": "add_schedule", "definition": schedule }),
    );
    let schedules = terms["calendars"]["schedules"].as_array().unwrap();
    assert!(schedules.iter().any(|row| row["source"] == "account"));
    api.get(ACCOUNTS, "/accounts");

    let kinds = api.previewed.borrow().0.clone();
    assert!(kinds.contains("solve") && kinds.contains("forecast"));
}

/// A live instalment account's list row and its solve and forecast previews.
#[test]
fn a_live_instalment_account_conforms_in_the_list_and_its_previews() {
    let api = Api::new();
    let preview = api.post(
        OPENING,
        "/account-opening-previews",
        json!({
            "productRevision": "fixed-mortgage-v1",
            "form": {
                "mode": "live", "opened_on": "2026-01-15",
                "values": { "loan_amount": "500000", "term_years": "30" }
            }
        }),
    );
    assert_eq!(preview["snapshot"]["mode"], "live");
    let account = api.post(
        OPEN,
        "/accounts",
        json!({ "label": "Conformance", "previewId": preview["id"] }),
    );
    let id = account["id"].as_str().unwrap();
    api.act(id, json!({ "kind": "advance", "to": "2026-04-16" }));
    let solved = api.act(
        id,
        json!({
            "kind": "solve", "from": "2026-04-16",
            "fixed": { "2026-07-15": "3000" }, "adjust_final": true
        }),
    );
    assert!(solved["projection"]["payment"].is_string());
    let forecast = api.act(id, json!({ "kind": "forecast", "to": "2026-09-15" }));
    assert!(forecast["projection"]["postings"].is_array());

    let list = api.get(ACCOUNTS, "/accounts");
    let row = list
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["id"] == id)
        .expect("the live mortgage is listed");
    assert!(
        row["snapshot"]["instalments"].is_array(),
        "the list row keeps the schedule"
    );
}

/// The nullable and empty shapes the demo accounts do not reach.
#[test]
fn a_published_type_conforms() {
    let api = Api::new();
    let mut configuration = reserve();
    configuration["dates"] = json!(["review_date"]);
    configuration["rates"] = json!([{ "name": "unset", "tiers": {} }]);
    configuration["calendars"] =
        json!([{ "name": "empty_fixture", "is_default": false, "holidays": [] }]);
    let published = api.post(
        PUBLISH,
        "/account-type-revisions",
        json!({ "configuration": configuration }),
    );
    let revision = published["product_revision"].as_str().unwrap();
    api.get(TYPE, &format!("/account-type-revisions/{revision}"));
    api.get(TYPES, "/account-type-revisions");

    let (_, account) = api.open(
        revision,
        json!({
            "mode": "live", "opened_on": "2027-01-03", "currency": "EUR",
            "dates": { "review_date": "2027-06-01" }, "calendars": ["empty_fixture"]
        }),
    );
    let id = account["id"].as_str().unwrap();
    let terms = api.terms(id, "2027-01-03");
    assert!(terms["overrideOptions"]["rates"][0]["tiers"].is_null());
    assert!(terms["calendars"]["registered"][0]["from"].is_null());
    api.get(POSTINGS, &format!("/accounts/{id}/postings"));
    // Published without a document, the type declares no chart.
    let chart = api.call(CHART, &format!("/accounts/{id}/chart"), &[], "", 404).body;
    assert_eq!(chart["code"], "no_chart");
    api.act(
        id,
        json!({
            "kind": "post", "transaction_type": "receive",
            "amount": "1", "value_date": "2027-01-03"
        }),
    );
}

/// A document using every member a document has.
fn every_member() -> Value {
    let text =
        |label: &str| json!({ "label": label, "description": "About it.", "unit": "currency" });
    let field = |id: &str| json!({ "source": "field", "field": id });
    let fixed = |value: &str| json!({ "source": "fixed", "value": value });
    json!({
        "presentation_version": 1,
        "account_type": text("Savings"),
        "positions": { "balance": { "label": "Balance", "description": "About it." } },
        "properties": { "margin": text("Margin") },
        "dates": { "review_date": text("Review") },
        "transaction_types": {
            "daily_interest": { "label": "Accrued", "description": "Daily.", "accrual": true }
        },
        "opening": {
            "modes": ["live", "forecast"],
            "currency": { "default": "USD", "fixed": "USD" },
            "opened_on_default": "today",
            "fields": [
                { "id": "amount", "label": "Amount", "type": "decimal", "unit": "currency",
                  "required": true, "default": "1000", "min": "1", "max": "100000",
                  "help": "Paid in." },
                { "id": "term", "label": "Term", "type": "integer", "unit": "years",
                  "default": "30" },
                { "id": "share", "label": "Payment", "type": "decimal", "unit": "percent",
                  "fixed": "0" },
                { "id": "kind", "label": "Kind", "type": "choice", "default": "deposit",
                  "options": [{ "value": "deposit", "label": "Deposit" }] },
                { "id": "through", "label": "Run through", "type": "date" }
            ],
            "layout": [{ "title": "Loan", "fields": ["amount", "term"] }, { "fields": ["share"] }],
            "properties": {
                "margin": { "source": "percent", "of": field("share") }
            },
            "dates": { "review_date": {
                "source": "date_offset", "from": { "source": "opened_on" },
                "years": field("term"), "months": fixed("0"), "days": fixed("0")
            } },
            "opening_transaction": { "transaction_type": field("kind"), "amount": field("amount") },
            "steps": [
                { "kind": "solve", "from": { "source": "opened_on" }, "adjust_final": true },
                { "kind": "advance", "to": field("through") }
            ],
            "calendars": { "default": ["branch_fixture"] }
        },
        "overview": {
            "featured_positions": ["balance"],
            "summary_position": "balance",
            "chart": { "lines": [{ "id": "balance", "label": "Balance", "positions": ["balance"] }], "scales": "shared" }
        },
        "actions": [
            { "id": "repay", "kind": "post", "label": "Repay", "placement": "header",
              "transaction_type": "deposit",
              "inputs": { "amount": {
                  "label": "Amount", "help": "Paid in.", "default": "1", "type": "decimal",
                  "unit": "percent", "convert": "percent"
              } } },
            { "id": "day_end", "kind": "advance" },
            { "id": "forecast", "kind": "forecast" },
            { "id": "solve", "kind": "solve" },
            { "id": "loan", "kind": "property", "property": "margin", "placement": "terms" },
            { "id": "override", "kind": "override" }
        ],
        "ledger": {
            "columns": ["value_date", "amount", "running:balance"],
            "default_filters": {
                "origins": ["external", "engine", "adjustment"], "show_accruals": false
            }
        },
        "schedule": { "columns": ["due_date", "status", "amount"], "fixable": true }
    })
}

#[test]
fn documents_and_opening_forms_conform() {
    let api = Api::new();
    // Savings with a date and a calendar, to have something to bind to each.
    let mut configuration: Value =
        serde_json::from_str(include_str!("../../fixtures/tiered-savings-v2.json")).unwrap();
    configuration["dates"] = json!(["review_date"]);
    configuration["calendars"] =
        json!([{ "name": "branch_fixture", "is_default": false, "holidays": [] }]);
    let mut document = every_member();
    let schema = json!({ "$ref": "#/components/schemas/AccountTypePresentation" });
    api.validate(&schema, &document, "a document with every member");
    // Savings has no instalments; the bundled mortgages publish the solve members.
    let without_solve = |list: &mut Value| {
        list.as_array_mut()
            .unwrap()
            .retain(|item| item["kind"] != "solve");
    };
    without_solve(&mut document["opening"]["steps"]);
    without_solve(&mut document["actions"]);

    let submitted = json!({ "configuration": configuration, "presentation": document });
    let body = submitted.to_string();
    let uri = "/account-type-validations";
    let checked = api.call(VALIDATE, uri, &[JSON], &body, 200).body;
    assert_eq!(checked["display"]["account_type"]["label"], "Savings");
    let published = api.post(PUBLISH, "/account-type-revisions", submitted.clone());
    assert_eq!(published["presentation"], document);
    let revision = published["product_revision"].as_str().unwrap();
    api.get(TYPE, &format!("/account-type-revisions/{revision}"));

    // Without a document everything comes from the descriptor.
    let bare = api.post(
        PUBLISH,
        "/account-type-revisions",
        json!({ "configuration": configuration }),
    );
    assert!(bare["presentation"].is_null());
    api.get(TYPES, "/account-type-revisions");

    let open = |form: Value| {
        let body = json!({ "productRevision": revision, "form": form });
        api.post(OPENING, "/account-opening-previews", body)
    };
    let live = open(json!({
        "mode": "live", "opened_on": "2027-01-01", "currency": "USD",
        "values": { "through": "2027-01-05" }
    }));
    assert_eq!(live["opening"]["steps"][0]["kind"], "advance");
    let calendars = &live["opening"]["inputs"]["calendars"];
    assert_eq!(*calendars, json!(["branch_fixture"]));
    let body = json!({ "label": "From a form", "previewId": live["id"] });
    let opened = api.post(OPEN, "/accounts", body);
    // The document's chart is open-ended: it stops at the business date.
    let chart = api.get(CHART, &format!("/accounts/{}/chart", opened["id"].as_str().unwrap()));
    assert_eq!(chart["points"].as_array().unwrap().last().unwrap()["date"], "2027-01-05");
    let forecast = open(json!({ "mode": "forecast", "opened_on": "2027-01-01", "calendars": [] }));
    assert!(forecast["opening"]["inputs"].get("calendars").is_none());
    // A mortgage forecast solves its instalment, and takes a calendar by choice.
    let mortgage = api.post(
        OPENING,
        "/account-opening-previews",
        json!({ "productRevision": "calendar-mortgage-v1", "form": {
            "mode": "forecast", "opened_on": "2025-01-15", "calendars": ["branch_fixture"],
            "values": { "loan_amount": "1000" }
        } }),
    );
    assert_eq!(mortgage["opening"]["steps"][0]["kind"], "solve");
    // A preview of the engine's own inputs has no expansion to echo.
    let raw = api.post(
        OPENING,
        "/account-opening-previews",
        json!({ "productRevision": revision, "inputs": forecast["opening"]["inputs"] }),
    );
    assert!(raw.get("opening").is_none());

    let refused = |operation, uri, body: Value| {
        api.call(operation, uri, &[JSON], &body.to_string(), 422)
            .body
    };
    let problem = refused(
        PUBLISH,
        "/account-type-revisions",
        json!({
            "configuration": configuration,
            "presentation": { "presentation_version": 1, "positions": { "nope": {} } }
        }),
    );
    assert_eq!(problem["code"], "presentation_invalid");
    assert_eq!(problem["diagnostics"][0]["code"], "unknown_position");
    for (action, path, code) in [
        (
            json!({ "id": "a", "kind": "advance", "inputs": { "to": { "default": "tomorrow" } } }),
            "/actions/0/inputs/to/default",
            "invalid_value",
        ),
        (
            json!({ "id": "a", "kind": "property", "inputs": { "value": { "unit": "percent" } } }),
            "/actions/0/inputs/value/unit",
            "percent_unconverted",
        ),
    ] {
        let problem = refused(
            PUBLISH,
            "/account-type-revisions",
            json!({
                "configuration": configuration,
                "presentation": { "presentation_version": 1, "actions": [action] }
            }),
        );
        assert_eq!(problem["code"], "presentation_invalid");
        assert_eq!(problem["diagnostics"][0]["path"], path);
        assert_eq!(problem["diagnostics"][0]["code"], code);
    }
    let problem = refused(
        OPENING,
        "/account-opening-previews",
        json!({
            "productRevision": revision,
            "form": { "opened_on": "2025-01-15", "calendars": ["nope"] }
        }),
    );
    assert_eq!(problem["code"], "opening_invalid");
    assert_eq!(problem["diagnostics"][0]["code"], "unknown_calendar");
}

#[test]
fn a_comparison_with_differences_conforms() {
    let api = Api::new();
    api.act(
        "credit-card",
        json!({
            "kind": "override", "from": "2026-12-31", "to": "2027-02-01",
            "change": { "type": "suppress", "kind": "ScheduledTransaction", "name": "late_fee" }
        }),
    );
    for id in ["credit-card", "credit-card-twin"] {
        api.act(id, json!({ "kind": "advance", "to": "2027-01-18" }));
    }
    let uri = "/accounts/credit-card/comparison?with=credit-card-twin";
    let report = api.get(COMPARISON, uri);
    assert_eq!(report["overrides"][0]["side"], "left");
    // The cards' 2026 histories differ, so the last posting only the twin has is the January late fee.
    let postings = report["postings"].as_array().unwrap();
    let january = postings.iter().find(|p| p["valueDate"] == "2027-01-15" && p["type"] == "late_fee").unwrap();
    assert_eq!(january["side"], "right");
    let mirrored = api.get(
        COMPARISON,
        "/accounts/credit-card-twin/comparison?with=credit-card",
    );
    assert_eq!(mirrored["overrides"][0]["side"], "right");
    let january = mirrored["postings"].as_array().unwrap().iter()
        .find(|p| p["valueDate"] == "2027-01-15" && p["type"] == "late_fee").unwrap();
    assert_eq!(january["side"], "left");
}
