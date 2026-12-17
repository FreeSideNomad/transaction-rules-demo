//! The REST surface of `src/account-rest.ts`, described by `api/openapi.yaml`.

use crate::api_error::{ApiError, ApiResult};
use crate::configuration::expressions::Place;
use crate::service::{self, ComparisonTarget, OpeningRequest, Publication, Service};
use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, Path, Query, Request, State};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{MethodRouter, get, post};
use axum::{Json, Router};
use http::{HeaderMap, HeaderValue, StatusCode, header};
use serde_json::{Map, Value};
use std::sync::Arc;

const BASE: &str = "/api/v1";

/// Every method and path the API serves. Paths are relative to `/api/v1`, and
/// their order here is the order `Allow` lists their methods in.
pub const ROUTES: &[(&str, &str)] = &[
    ("POST", "/account-type-validations"),
    ("POST", "/expression-validations"),
    ("POST", "/expression-vocabularies"),
    ("GET", "/account-type-revisions"),
    ("POST", "/account-type-revisions"),
    ("GET", "/account-type-revisions/{revision}"),
    ("POST", "/account-opening-previews"),
    ("POST", "/account-type-comparisons"),
    ("GET", "/accounts"),
    ("POST", "/accounts"),
    ("GET", "/accounts/{id}"),
    ("DELETE", "/accounts/{id}"),
    ("GET", "/accounts/{id}/terms"),
    ("GET", "/accounts/{id}/postings"),
    ("GET", "/accounts/{id}/comparison"),
    ("GET", "/accounts/{id}/chart"),
    ("POST", "/accounts/{id}/previews"),
    ("POST", "/accounts/{id}/previews/{previewId}/apply"),
    ("GET", "/calendar-revisions"),
    ("POST", "/calendar-revisions"),
    ("GET", "/calendar-revisions/{revision}"),
    ("GET", "/holiday-sets"),
    ("GET", "/holiday-sets/{id}"),
    ("POST", "/workspace/reset"),
    ("GET", "/workspace/export"),
    ("POST", "/workspace/import"),
    ("GET", "/tours"),
    ("GET", "/tours/{id}"),
    ("POST", "/tours/{id}/accounts"),
];

type Shared = State<Arc<Service>>;
type Reply = ApiResult<Response>;
type Parameters = Query<Vec<(String, String)>>;

/// The whole API under `/api/v1`. It does not seed the workspace; the host does
/// that with `Service::ensure_seeded` before serving requests.
pub fn router(service: Arc<Service>) -> Router {
    let resources = [
        ("/account-type-validations", post(validate_type)),
        ("/expression-validations", post(validate_expression)),
        ("/expression-vocabularies", post(expression_vocabulary)),
        (
            "/account-type-revisions",
            get(list_types).post(publish_type),
        ),
        ("/account-type-revisions/{revision}", get(get_type)),
        ("/account-opening-previews", post(preview_opening)),
        ("/account-type-comparisons", post(compare_types)),
        ("/accounts", get(list_accounts).post(open_account)),
        ("/accounts/{id}", get(get_account).delete(delete_account)),
        ("/accounts/{id}/terms", get(terms)),
        ("/accounts/{id}/postings", get(postings)),
        ("/accounts/{id}/comparison", get(compare_accounts)),
        ("/accounts/{id}/chart", get(account_chart)),
        ("/accounts/{id}/previews", post(preview_action)),
        (
            "/accounts/{id}/previews/{previewId}/apply",
            post(apply_action),
        ),
        (
            "/calendar-revisions",
            get(list_calendars).post(publish_calendar),
        ),
        ("/calendar-revisions/{revision}", get(get_calendar)),
        ("/holiday-sets", get(list_holiday_sets)),
        ("/holiday-sets/{id}", get(get_holiday_set)),
        ("/workspace/reset", post(reset)),
        ("/workspace/export", get(export_workspace)),
        ("/workspace/import", post(import_workspace)),
        ("/tours", get(list_tours)),
        ("/tours/{id}", get(get_tour)),
        ("/tours/{id}/accounts", post(open_tour_account)),
    ];
    let api = resources
        .into_iter()
        .fold(Router::new(), |api, (path, methods)| {
            api.route(path, refusing_others(path, methods))
        });
    Router::new()
        .nest(BASE, api)
        .fallback(|| async { not_found() })
        .layer(DefaultBodyLimit::disable())
        .layer(middleware::from_fn(envelope))
        .with_state(service)
}

/// Answers every other method, HEAD included, with 405 and the path's methods.
fn refusing_others(path: &str, methods: MethodRouter<Arc<Service>>) -> MethodRouter<Arc<Service>> {
    let allow = ROUTES
        .iter()
        .filter(|(_, served)| *served == path)
        .map(|(method, _)| *method)
        .collect::<Vec<_>>()
        .join(", ");
    let refuse = move || async move { method_not_allowed(allow) };
    // Without its own handler, HEAD would be answered by the GET one.
    methods.head(refuse.clone()).fallback(refuse)
}

/// What applies to every request: the path must decode, no id may be empty, and
/// nothing is cached.
async fn envelope(request: Request, next: Next) -> Response {
    let mut response = match refused_path(request.uri().path()) {
        Some(error) => error.into_response(),
        None => next.run(request).await,
    };
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

fn refused_path(path: &str) -> Option<ApiError> {
    let relative = path.strip_prefix(BASE)?.strip_prefix('/')?;
    if !relative.split('/').all(decodes) {
        return Some(ApiError::new(
            StatusCode::BAD_REQUEST,
            "invalid_path",
            "The request path is malformed.",
        ));
    }
    // The route matcher would accept an empty `{id}` between two slashes.
    relative.split('/').any(str::is_empty).then(not_found)
}

/// Whether `decodeURIComponent` accepts the segment. The `Path` extractor alone
/// would let an incomplete escape through as literal text.
fn decodes(segment: &str) -> bool {
    let mut bytes = segment.bytes();
    let mut decoded = Vec::with_capacity(segment.len());
    while let Some(byte) = bytes.next() {
        if byte != b'%' {
            decoded.push(byte);
            continue;
        }
        let mut digit = || bytes.next().and_then(|next| char::from(next).to_digit(16));
        let (Some(high), Some(low)) = (digit(), digit()) else {
            return false;
        };
        decoded.push((high * 16 + low) as u8);
    }
    std::str::from_utf8(&decoded).is_ok()
}

fn not_found() -> ApiError {
    ApiError::new(
        StatusCode::NOT_FOUND,
        "not_found",
        "No such account API resource.",
    )
}

fn method_not_allowed(allow: String) -> Response {
    let error = ApiError::new(
        StatusCode::METHOD_NOT_ALLOWED,
        "method_not_allowed",
        "This method is unavailable for the resource.",
    );
    ([(header::ALLOW, allow)], error).into_response()
}

fn json_object(headers: &HeaderMap, body: &[u8]) -> ApiResult<Map<String, Value>> {
    let is_json = headers
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .is_some_and(|media| media.trim().eq_ignore_ascii_case("application/json"));
    if !is_json {
        return Err(ApiError::new(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "unsupported_media_type",
            "Send a JSON request body.",
        ));
    }
    // A byte order mark is accepted, as `Request.json()` does.
    let body = body.strip_prefix(b"\xef\xbb\xbf").unwrap_or(body);
    let data = serde_json::from_slice(body).map_err(|_| {
        ApiError::new(
            StatusCode::BAD_REQUEST,
            "invalid_json",
            "The request body is not valid JSON.",
        )
    })?;
    match data {
        Value::Object(fields) => Ok(fields),
        _ => Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "invalid_body",
            "Send a JSON object.",
        )),
    }
}

fn invalid_field(name: &str) -> ApiError {
    ApiError::new(
        StatusCode::BAD_REQUEST,
        "invalid_field",
        format!("Provide a valid {name}."),
    )
}

/// The string as sent; only the check for blankness trims it.
fn field_string<'a>(data: &'a Map<String, Value>, name: &str) -> ApiResult<&'a str> {
    data.get(name)
        .and_then(Value::as_str)
        .filter(|text| !text.trim().is_empty())
        .ok_or_else(|| invalid_field(name))
}

fn optional_text(data: &Map<String, Value>, name: &str) -> ApiResult<Option<String>> {
    data.get(name)
        .map(|value| {
            value
                .as_str()
                .map(str::to_owned)
                .ok_or_else(|| invalid_field(name))
        })
        .transpose()
}

fn field_object(data: &mut Map<String, Value>, name: &str) -> ApiResult<Value> {
    data.remove(name)
        .filter(Value::is_object)
        .ok_or_else(|| invalid_field(name))
}

fn expected_revision(headers: &HeaderMap) -> ApiResult<i64> {
    let mut values = headers.get_all(header::IF_MATCH).iter();
    let value = values.next().ok_or_else(|| {
        ApiError::new(
            StatusCode::PRECONDITION_REQUIRED,
            "revision_required",
            "Supply the account revision in If-Match.",
        )
    })?;
    value
        .to_str()
        .ok()
        .filter(|_| values.next().is_none())
        .and_then(|text| text.strip_prefix('"')?.strip_suffix('"'))
        .filter(|digits| !digits.starts_with('0') && is_digits(digits))
        .and_then(|digits| digits.parse().ok())
        .ok_or_else(|| {
            ApiError::new(
                StatusCode::BAD_REQUEST,
                "invalid_revision",
                "If-Match must contain a quoted account revision.",
            )
        })
}

fn is_digits(text: &str) -> bool {
    text.bytes().all(|byte| byte.is_ascii_digit())
}

fn parameter<'a>(query: &'a [(String, String)], key: &str) -> Option<&'a str> {
    query
        .iter()
        .find(|(name, _)| name == key)
        .map(|(_, value)| value.as_str())
}

/// A postings window bound. The store counts rows in `i64`.
fn window_value(
    query: &[(String, String)],
    key: &str,
    fallback: u64,
    range: std::ops::RangeInclusive<u64>,
) -> ApiResult<u64> {
    let Some(text) = parameter(query, key) else {
        return Ok(fallback);
    };
    Some(text)
        .filter(|text| is_digits(text))
        .and_then(|text| text.parse().ok())
        .filter(|value| range.contains(value))
        .ok_or_else(|| {
            ApiError::new(
                StatusCode::BAD_REQUEST,
                "invalid_pagination",
                format!("Invalid {key} for the postings page."),
            )
        })
}

fn is_date(text: &str) -> bool {
    text.len() == 10
        && text.bytes().enumerate().all(|(index, byte)| match index {
            4 | 7 => byte == b'-',
            _ => byte.is_ascii_digit(),
        })
}

/// `encodeURIComponent`, for the ids placed in `Location`.
fn encoded(segment: &str) -> String {
    segment
        .bytes()
        .map(|byte| {
            if byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte) {
                char::from(byte).to_string()
            } else {
                format!("%{byte:02X}")
            }
        })
        .collect()
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

/// The `ETag` of an account resource.
fn etag(account: &Value) -> String {
    format!("\"{}\"", account["revision"])
}

fn ok(body: impl serde::Serialize) -> Response {
    Json(body).into_response()
}

fn created(body: Value) -> Response {
    (StatusCode::CREATED, Json(body)).into_response()
}

/// The body of the two Account Type routes: a configuration and, optionally, its
/// presentation document, the revision it was edited from and a note.
fn submitted_type(headers: &HeaderMap, body: &[u8]) -> ApiResult<Publication> {
    let mut data = json_object(headers, body)?;
    let configuration = field_object(&mut data, "configuration")?;
    let presentation = data
        .contains_key("presentation")
        .then(|| field_object(&mut data, "presentation"))
        .transpose()?;
    let base_revision = optional_text(&data, "base_revision")?;
    let note = optional_text(&data, "note")?;
    let calendars = data
        .get("calendars")
        .map(|value| {
            value
                .as_array()
                .and_then(|ids| {
                    ids.iter()
                        .map(|id| id.as_str().map(str::to_owned))
                        .collect::<Option<Vec<_>>>()
                })
                .ok_or_else(|| {
                    ApiError::new(
                        StatusCode::BAD_REQUEST,
                        "invalid_body",
                        "Provide calendars as a list of calendar revision ids.",
                    )
                })
        })
        .transpose()?;
    Ok(Publication {
        configuration,
        presentation,
        base_revision,
        note,
        calendars,
    })
}

/// `inputs` or `form`, whichever one was sent.
fn opening_request(data: &mut Map<String, Value>) -> ApiResult<OpeningRequest> {
    match (data.contains_key("inputs"), data.contains_key("form")) {
        (true, false) => Ok(OpeningRequest::Inputs(field_object(data, "inputs")?)),
        (false, true) => {
            // serde would also read a struct from an array.
            let form = field_object(data, "form")?;
            let form = serde_json::from_value(form).map_err(|_| invalid_field("form"))?;
            Ok(OpeningRequest::Form(form))
        }
        _ => Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "invalid_body",
            "Provide either inputs or form.",
        )),
    }
}

async fn validate_type(State(service): Shared, headers: HeaderMap, body: Bytes) -> Reply {
    let submitted = submitted_type(&headers, &body)?;
    Ok(ok(service
        .validate_type(submitted.configuration, submitted.presentation)
        .await?))
}

async fn validate_expression(State(service): Shared, headers: HeaderMap, body: Bytes) -> Reply {
    let mut data = json_object(&headers, &body)?;
    let configuration = field_object(&mut data, "configuration")?;
    let expression = data
        .get("expression")
        .and_then(Value::as_str)
        .ok_or_else(|| invalid_field("expression"))?
        .to_owned();
    let place = data
        .remove("place")
        .and_then(|place| serde_json::from_value::<Place>(place).ok())
        .ok_or_else(|| invalid_field("place"))?;
    Ok(ok(service
        .validate_expression(configuration, expression, place)
        .await?))
}

async fn expression_vocabulary(State(service): Shared, headers: HeaderMap, body: Bytes) -> Reply {
    let mut data = json_object(&headers, &body)?;
    let configuration = field_object(&mut data, "configuration")?;
    Ok(ok(service.expression_vocabulary(configuration).await?))
}

async fn list_types(State(service): Shared, Query(query): Parameters) -> Reply {
    let lineage = parameter(&query, "lineage");
    Ok(ok(service.list_types(lineage).await?))
}

async fn publish_type(State(service): Shared, headers: HeaderMap, body: Bytes) -> Reply {
    let published = service
        .publish_type(submitted_type(&headers, &body)?)
        .await?;
    let revision = encoded(text(&published["product_revision"]));
    let location = format!("{BASE}/account-type-revisions/{revision}");
    Ok(([(header::LOCATION, location)], created(published)).into_response())
}

async fn get_type(State(service): Shared, Path(revision): Path<String>) -> Reply {
    Ok(ok(service.get_type(&revision).await?))
}

async fn preview_opening(State(service): Shared, headers: HeaderMap, body: Bytes) -> Reply {
    let mut data = json_object(&headers, &body)?;
    let revision = field_string(&data, "productRevision")?.to_owned();
    let request = opening_request(&mut data)?;
    Ok(created(service.preview_opening(&revision, request).await?))
}

/// A revision id, or `{ "draft": { "configuration", "presentation"? } }`.
fn comparison_target(data: &mut Map<String, Value>, field: &str) -> ApiResult<ComparisonTarget> {
    match data.remove(field) {
        Some(Value::String(id)) if !id.trim().is_empty() => Ok(ComparisonTarget::Revision(id)),
        Some(Value::Object(mut side)) => {
            let Some(Value::Object(mut draft)) = side.remove("draft") else {
                return Err(invalid_field(field));
            };
            let configuration = match draft.remove("configuration") {
                Some(value @ Value::Object(_)) => value,
                _ => return Err(invalid_field(field)),
            };
            let presentation = match draft.remove("presentation") {
                None | Some(Value::Null) => None,
                Some(value @ Value::Object(_)) => Some(value),
                Some(_) => return Err(invalid_field(field)),
            };
            if !side.is_empty() || !draft.is_empty() {
                return Err(invalid_field(field));
            }
            Ok(ComparisonTarget::Draft {
                configuration,
                presentation,
            })
        }
        _ => Err(invalid_field(field)),
    }
}

async fn compare_types(State(service): Shared, headers: HeaderMap, body: Bytes) -> Reply {
    let mut data = json_object(&headers, &body)?;
    let left = comparison_target(&mut data, "left")?;
    let right = comparison_target(&mut data, "right")?;
    let form = field_object(&mut data, "form")?;
    let form = serde_json::from_value(form).map_err(|_| invalid_field("form"))?;
    let through = optional_text(&data, "through")?;
    Ok(ok(service.compare(left, right, form, through).await?))
}

async fn list_accounts(State(service): Shared) -> Reply {
    Ok(ok(service.list_accounts().await?))
}

async fn open_account(State(service): Shared, headers: HeaderMap, body: Bytes) -> Reply {
    let data = json_object(&headers, &body)?;
    let label = field_string(&data, "label")?.trim();
    let preview = field_string(&data, "previewId")?;
    let account = service.open_account(label, preview, None).await?;
    let location = format!("{BASE}/accounts/{}", encoded(text(&account["id"])));
    let headers = [(header::LOCATION, location), (header::ETAG, etag(&account))];
    Ok((headers, created(account)).into_response())
}

async fn get_account(State(service): Shared, Path(id): Path<String>) -> Reply {
    let detail = service.get_account(&id).await?;
    Ok(([(header::ETAG, etag(&detail["record"]))], ok(detail)).into_response())
}

async fn delete_account(
    State(service): Shared,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Reply {
    let revision = expected_revision(&headers)?;
    service.delete_account(&id, revision).await?;
    Ok(StatusCode::NO_CONTENT.into_response())
}

async fn list_tours(State(service): Shared) -> Reply {
    Ok(ok(service.list_tours()))
}

async fn get_tour(State(service): Shared, Path(id): Path<String>) -> Reply {
    Ok(ok(service.get_tour(&id)?))
}

/// Takes no body: the tour names the seed the account opens from.
async fn open_tour_account(State(service): Shared, Path(id): Path<String>) -> Reply {
    let account = service.open_tour_account(&id).await?;
    let location = format!("{BASE}/accounts/{}", encoded(text(&account["id"])));
    let headers = [(header::LOCATION, location), (header::ETAG, etag(&account))];
    Ok((headers, created(account)).into_response())
}

async fn terms(State(service): Shared, Path(id): Path<String>, Query(query): Parameters) -> Reply {
    let date = parameter(&query, "asOf")
        .filter(|date| is_date(date))
        .ok_or_else(|| {
            ApiError::new(
                StatusCode::BAD_REQUEST,
                "invalid_date",
                "Supply an asOf date in YYYY-MM-DD format.",
            )
        })?;
    Ok(ok(service.terms(&id, date).await?))
}

async fn account_chart(State(service): Shared, Path(id): Path<String>) -> Reply {
    Ok(ok(service.account_chart(&id).await?))
}

async fn compare_accounts(
    State(service): Shared,
    Path(id): Path<String>,
    Query(query): Parameters,
) -> Reply {
    let other = parameter(&query, "with")
        .filter(|other| !other.is_empty())
        .ok_or_else(|| {
            ApiError::new(
                StatusCode::BAD_REQUEST,
                "invalid_account",
                "Supply the id of the account to compare with.",
            )
        })?;
    Ok(ok(service.compare_accounts(&id, other).await?))
}

async fn postings(
    State(service): Shared,
    Path(id): Path<String>,
    Query(query): Parameters,
) -> Reply {
    let offset = window_value(&query, "offset", 0, 0..=i64::MAX as u64)?;
    let limit = window_value(&query, "limit", 50, 1..=200)?;
    Ok(ok(service.postings(&id, offset, limit).await?))
}

async fn preview_action(
    State(service): Shared,
    Path(id): Path<String>,
    headers: HeaderMap,
    body: Bytes,
) -> Reply {
    let revision = expected_revision(&headers)?;
    let mut data = json_object(&headers, &body)?;
    let action = field_object(&mut data, "action")?;
    Ok(created(
        service.preview_action(&id, revision, action).await?,
    ))
}

async fn apply_action(
    State(service): Shared,
    Path((id, preview)): Path<(String, String)>,
    headers: HeaderMap,
) -> Reply {
    let revision = expected_revision(&headers)?;
    let account = service.apply_action(&id, revision, &preview).await?;
    Ok(([(header::ETAG, etag(&account))], ok(account)).into_response())
}

async fn list_calendars(State(service): Shared, Query(query): Parameters) -> Reply {
    let lineage = parameter(&query, "lineage");
    Ok(ok(service.list_calendars(lineage).await?))
}

async fn publish_calendar(State(service): Shared, headers: HeaderMap, body: Bytes) -> Reply {
    let mut data = json_object(&headers, &body)?;
    let calendar = field_object(&mut data, "calendar")?;
    let base_revision = optional_text(&data, "base_revision")?;
    let published = service.publish_calendar(calendar, base_revision).await?;
    let revision = encoded(text(&published["revision"]));
    let location = format!("{BASE}/calendar-revisions/{revision}");
    Ok(([(header::LOCATION, location)], created(published)).into_response())
}

async fn get_calendar(State(service): Shared, Path(revision): Path<String>) -> Reply {
    Ok(ok(service.get_calendar(&revision).await?))
}

async fn list_holiday_sets() -> Reply {
    Ok(ok(service::list_holiday_sets()))
}

async fn get_holiday_set(Path(id): Path<String>, Query(query): Parameters) -> Reply {
    Ok(ok(service::holiday_set(&id, parameter(&query, "through"))?))
}

async fn reset(State(service): Shared) -> Reply {
    service.reset().await?;
    service.ensure_seeded().await?;
    Ok(StatusCode::NO_CONTENT.into_response())
}

async fn export_workspace(State(service): Shared) -> Reply {
    Ok(ok(service.export_workspace().await?))
}

async fn import_workspace(State(service): Shared, headers: HeaderMap, body: Bytes) -> Reply {
    let document = Value::Object(json_object(&headers, &body)?);
    service.import_workspace(document).await?;
    Ok(StatusCode::NO_CONTENT.into_response())
}
