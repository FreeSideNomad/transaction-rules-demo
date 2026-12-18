//! The account operations of `src/account-rest-backend.ts`, over the repository traits.

use crate::api_error::{ApiError, ApiResult};
use crate::configuration::check::check;
use crate::configuration::expressions::{Place, Scope};
use crate::configuration::vocabulary::vocabulary;
use crate::presentation::recipe::{Expansion, OpeningForm, expand};
use crate::presentation::resolve::resolve;
use crate::presentation::validate::validate;
use crate::presentation::{Diagnostic, Display, EngineNames, Presentation};
use crate::repo::{
    AccountRecord, AccountTypeRecord, CalendarRecord, CalendarRef, Commit, Missing, NewAccountType,
    NewCalendar, NewPreview, Page, PreviewKind, RepoError, Store, WorkspaceDump,
};
use crate::{chart, currencies, engine_call, holidays, seed};
use http::StatusCode;
use rust_decimal::Decimal;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use std::str::FromStr;
use std::sync::Arc;
use transaction_rules::Date;

pub struct Service {
    store: Arc<dyn Store>,
}

/// How an opening is asked for.
#[derive(Debug, Clone)]
pub enum OpeningRequest {
    /// The engine's opening inputs, used as they are.
    Inputs(Value),
    /// The form of the Account Type's recipe.
    Form(OpeningForm),
}

fn tour_not_found() -> ApiError {
    ApiError::new(
        StatusCode::NOT_FOUND,
        "tour_not_found",
        "This tour is unavailable.",
    )
}

fn rejected(message: String) -> ApiError {
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, "engine_rejected", message)
}

/// Runs an engine operation against an Account Type. `arguments` adds the
/// operation's own fields. The error is the engine's message.
fn on_type(operation: &str, kind: &AccountTypeRecord, arguments: Value) -> Result<Value, String> {
    let mut request = arguments;
    request["operation"] = operation.into();
    request["configuration"] = kind.configuration.clone();
    request["product_revision"] = kind.revision.as_str().into();
    engine_call(request)
}

const WORKSPACE_FORMAT: &str = "transaction-rules-demo.workspace";

pub(crate) fn describe(configuration: &Value) -> Result<Value, String> {
    engine_call(json!({ "operation": "describe_account_type", "configuration": configuration }))
}

/// The lineage of a configuration is its engine name.
pub(crate) fn lineage_of(configuration: &Value) -> String {
    configuration["name"]
        .as_str()
        .unwrap_or_default()
        .to_owned()
}

/// The descriptor is derived from the configuration on every read, so it always
/// matches the running engine. A stored configuration that no longer describes is
/// a fault of the service, not of the request.
fn descriptor_of(kind: &AccountTypeRecord) -> ApiResult<Value> {
    describe(&kind.configuration).map_err(|_| ApiError::internal())
}

/// A document stored when a position could carry a unit has it dropped on reading.
/// A document stored before charts became lines and areas still carries
/// `overview.chart.series`. Reading upgrades it to one line per series item, and a
/// series with no positions to no chart; publishing a document in that shape is
/// still refused.
pub(crate) fn upgraded_presentation(mut document: Value) -> Value {
    // A position is always an amount in the account's currency: a unit stored on one is dropped.
    if let Some(positions) = document.get_mut("positions").and_then(Value::as_object_mut) {
        for label in positions.values_mut() {
            if let Some(label) = label.as_object_mut() {
                label.remove("unit");
            }
        }
    }
    let Some(series) = document
        .pointer("/overview/chart/series")
        .and_then(Value::as_array)
        .cloned()
    else {
        return document;
    };
    let mut lines: Vec<Value> = Vec::new();
    for item in &series {
        let Some(position) = item.get("position").and_then(Value::as_str) else {
            continue;
        };
        if lines.iter().any(|line| line["id"] == position) {
            continue;
        }
        let label = item
            .get("label")
            .and_then(Value::as_str)
            .unwrap_or(position);
        lines.push(json!({ "id": position, "label": label, "positions": [position] }));
    }
    if lines.is_empty() {
        if let Some(overview) = document["overview"].as_object_mut() {
            overview.remove("chart");
        }
    } else {
        document["overview"]["chart"] = json!({ "lines": lines, "scales": "shared" });
    }
    document
}

/// What the engine computes for an account's chart, on a copy it never stores.
fn chart_engine(
    kind: &AccountTypeRecord,
    account: &AccountRecord,
    chart: &crate::presentation::model::Chart,
) -> ApiResult<Value> {
    let until = chart.future.as_ref().map(|future| future.until.as_str());
    let arguments = json!({ "state": account.state, "until": until, "limit": chart.limit });
    // The account and its chart were both accepted when stored, so an engine failure
    // here is a fault of the service, as it is when an account is read.
    on_type("chart_account", kind, arguments).map_err(|_| ApiError::internal())
}

/// The chart an Account Type's resolved display declares, if any.
fn chart_of(kind: &AccountTypeRecord) -> ApiResult<Option<crate::presentation::model::Chart>> {
    Ok(display_of(kind, &descriptor_of(kind)?)?.overview.chart)
}

/// The stored document was validated when it was published, so one that does not
/// parse is a fault of the service.
fn display_of(kind: &AccountTypeRecord, descriptor: &Value) -> ApiResult<Display> {
    let presentation = kind
        .presentation
        .clone()
        .map(upgraded_presentation)
        .as_ref()
        .map(Presentation::deserialize)
        .transpose()
        .map_err(|_| ApiError::internal())?;
    let names = EngineNames::new(&kind.configuration, descriptor);
    Ok(resolve(presentation.as_ref(), &names))
}

/// The engine's form of a calendar, or why it is not one.
pub(crate) fn normalised(body: &Value) -> Result<Value, String> {
    let calendar: transaction_rules::Calendar =
        serde_json::from_value(body.clone()).map_err(|e| e.to_string())?;
    serde_json::to_value(calendar).map_err(|e| e.to_string())
}

fn calendar_resource(record: &CalendarRecord) -> Value {
    json!({
        "revision": record.revision,
        "lineage": record.lineage,
        "number": record.number,
        "base_revision": record.base_revision,
        "calendar": record.body,
    })
}

fn holiday_set_summary(set: &holidays::HolidaySet) -> Value {
    let mut summary = json!({ "id": set.id, "label": set.label });
    if let Some(weekends) = set.weekends {
        summary["weekends"] = json!(weekends);
    }
    summary
}

/// The holiday sets the engine ships, in their own order. They are computed
/// from rules, so no store is involved.
pub fn list_holiday_sets() -> Vec<Value> {
    holidays::sets().iter().map(holiday_set_summary).collect()
}

/// One holiday set's dates from 2025 through `through` (default 2066).
pub fn holiday_set(id: &str, through: Option<&str>) -> ApiResult<Value> {
    let set = holidays::set(id).ok_or_else(|| {
        ApiError::new(
            StatusCode::NOT_FOUND,
            "holiday_set_not_found",
            "This holiday set is unavailable.",
        )
    })?;
    let year = match through {
        None => holidays::DEFAULT_THROUGH,
        Some(text) => Some(text)
            .filter(|text| !text.is_empty() && text.bytes().all(|byte| byte.is_ascii_digit()))
            .and_then(|text| text.parse::<i16>().ok())
            .filter(|year| (holidays::FIRST_YEAR..=holidays::LAST_YEAR).contains(year))
            .ok_or_else(|| {
                calendar_diagnostic(
                    "invalid_parameter",
                    "/through".to_owned(),
                    "Choose a year from 2025 to 2099.",
                )
            })?,
    };
    let mut resource = holiday_set_summary(set);
    resource["from"] = json!(format!("{}-01-01", holidays::FIRST_YEAR));
    resource["through"] = json!(format!("{year}-12-31"));
    resource["holidays"] = set
        .holidays(year)
        .iter()
        .map(|holiday| json!({ "description": holiday.description, "value": holiday.value.to_string() }))
        .collect();
    Ok(resource)
}

fn calendar_diagnostic(code: &'static str, path: String, detail: &str) -> ApiError {
    ApiError::invalid(code, detail, vec![Diagnostic::new(path, code, detail)])
}

fn published(
    record: &AccountTypeRecord,
    calendars: &HashMap<String, CalendarRecord>,
) -> ApiResult<Value> {
    let calendars = record
        .calendar_bindings
        .iter()
        .map(|id| {
            // Calendar revisions are immutable and never deleted, so a binding
            // without a record means the store is corrupt, not that the request is wrong.
            let bound = calendars.get(id).ok_or_else(ApiError::internal)?;
            Ok(json!({
                "name": bound.lineage,
                "revision": bound.revision,
                "number": bound.number,
            }))
        })
        .collect::<ApiResult<Vec<Value>>>()?;
    let descriptor = descriptor_of(record)?;
    let display = display_of(record, &descriptor)?;
    // The Studio edits and compares this document, so it is served in the shape
    // `display` was resolved from. A workspace export copies stored rows as they are.
    let presentation = record.presentation.clone().map(upgraded_presentation);
    Ok(json!({
        "product_revision": record.revision,
        "configuration": record.configuration,
        "descriptor": descriptor,
        "presentation": presentation,
        "display": display,
        "lineage": record.lineage,
        "number": record.number,
        "base_revision": record.base_revision,
        "note": record.note,
        "calendars": calendars,
    }))
}

/// The engine's description of a submitted type, and its document if it has one.
/// Both are checked.
fn checked(
    configuration: &Value,
    presentation: Option<&Value>,
) -> ApiResult<(Value, Option<Presentation>)> {
    let found = check(configuration);
    if !found.is_empty() {
        let detail = format!("The configuration has {} problem(s).", found.len());
        return Err(ApiError::invalid("configuration_invalid", detail, found));
    }
    let descriptor = describe(configuration).map_err(rejected)?;
    if lineage_of(configuration).trim().is_empty() {
        let detail = "Give the Account Type a name.";
        return Err(ApiError::invalid(
            "name_required",
            detail,
            vec![Diagnostic::new("/configuration/name", "required", detail)],
        ));
    }
    let presentation = presentation
        .map(|document| validate(document, &EngineNames::new(configuration, &descriptor)))
        .transpose()
        .map_err(|found| {
            let detail = format!("The presentation document has {} problem(s).", found.len());
            ApiError::invalid("presentation_invalid", detail, found)
        })?;
    Ok((descriptor, presentation))
}

/// The product of a configuration whose names build a scope, and that scope.
/// Only the problems that stop a scope from being built are reported here; the
/// rest of `check` is the business of validating the whole configuration.
fn scoped(configuration: &Value) -> ApiResult<(transaction_rules::AccountType, Scope)> {
    const SCOPE_CODES: [&str; 7] = [
        "required",
        "duplicate_name",
        "shadowed_name",
        "reserved_name",
        "invalid_name",
        "invalid_shape",
        "engine_rejected",
    ];
    let unscoped = |found: Vec<Diagnostic>| {
        let detail = format!("The configuration has {} problem(s).", found.len());
        ApiError::invalid("configuration_invalid", detail, found)
    };
    let found: Vec<Diagnostic> = check(configuration)
        .into_iter()
        .filter(|d| {
            SCOPE_CODES.contains(&d.code.as_str())
                && (d.code != "required" || is_name_path(&d.path))
        })
        .collect();
    if !found.is_empty() {
        return Err(unscoped(found));
    }
    let product: transaction_rules::AccountType = serde_json::from_value(configuration.clone())
        .map_err(|e| {
            unscoped(vec![Diagnostic::new(
                "/configuration",
                "invalid_shape",
                e.to_string(),
            )])
        })?;
    match Scope::new(&product) {
        Ok(scope) => Ok((product, scope)),
        Err(message) => Err(unscoped(vec![Diagnostic::new(
            "/configuration",
            "engine_rejected",
            message,
        )])),
    }
}

/// Whether the path is that of a name, as `check` reports a missing one.
fn is_name_path(path: &str) -> bool {
    let parts: Vec<&str> = path.trim_start_matches('/').split('/').collect();
    match parts.as_slice() {
        ["configuration", "positions" | "properties" | "dates", _] => true,
        ["configuration", _, _, "name"] => true,
        _ => false,
    }
}

/// Checks the form against the recipe and expands it. The recipe leaves the
/// choice of currency to the service.
fn expanded(display: &Display, form: &OpeningForm) -> ApiResult<Expansion> {
    let opening = &display.opening;
    let currency = opening
        .currency_fixed
        .as_ref()
        .or(form.currency.as_ref())
        .unwrap_or(&opening.currency_default);
    let (expansion, mut found) = match expand(display, form) {
        Ok(expansion) => (Some(expansion), Vec::new()),
        Err(found) => (None, found),
    };
    if !currencies::is_supported(currency) && !found.iter().any(|d| d.path == "/form/currency") {
        found.push(Diagnostic::new(
            "/form/currency",
            "invalid_value",
            "Select a supported ISO currency code.",
        ));
    }
    match expansion {
        Some(expansion) if found.is_empty() => Ok(expansion),
        _ => Err(ApiError::invalid(
            "opening_invalid",
            "Check the highlighted fields.",
            found,
        )),
    }
}

fn open_engine(kind: &AccountTypeRecord, inputs: &Value) -> ApiResult<Value> {
    on_type("open_account", kind, json!({ "inputs": inputs })).map_err(rejected)
}

/// The engine view of the account as it would open, and the recipe expansion of a
/// form. Nothing is stored.
fn candidate(
    kind: &AccountTypeRecord,
    request: OpeningRequest,
) -> ApiResult<(Value, Option<Expansion>)> {
    match request {
        OpeningRequest::Inputs(inputs) => {
            if let Some(currency) = inputs.get("currency")
                && !currency.as_str().is_some_and(currencies::is_supported)
            {
                return Err(ApiError::new(
                    StatusCode::UNPROCESSABLE_ENTITY,
                    "invalid_currency",
                    "Select a supported ISO currency code.",
                ));
            }
            Ok((open_engine(kind, &inputs)?, None))
        }
        OpeningRequest::Form(form) => {
            let display = display_of(kind, &descriptor_of(kind)?)?;
            let expansion = expanded(&display, &form)?;
            let mut view = open_engine(kind, &expansion.inputs)?;
            for step in &expansion.steps {
                view = act(kind, &view["state"], step).map_err(rejected)?;
            }
            Ok((view, Some(expansion)))
        }
    }
}

/// The engine view after one action on a state.
fn act(kind: &AccountTypeRecord, state: &Value, action: &Value) -> Result<Value, String> {
    let arguments = json!({ "state": state, "action": action });
    on_type("preview_account", kind, arguments)
}

fn without(mut view: Value, keys: &[&str]) -> Value {
    if let Some(map) = view.as_object_mut() {
        for key in keys {
            map.remove(*key);
        }
    }
    view
}

fn resource(account: &AccountRecord, snapshot: Value) -> Value {
    json!({
        "id": account.id,
        "label": account.label,
        "revision": account.revision,
        "snapshot": snapshot,
    })
}

/// The configuration's own calendars as the references a new revision binds: the
/// ones that are calendars. The engine rejects the rest when the type is checked.
/// A calendar without a name is refused here as it is by `publish_calendar`.
pub(crate) fn embedded_calendars(configuration: &Value) -> ApiResult<Vec<CalendarRef>> {
    let mut refs = Vec::new();
    let bodies = configuration["calendars"].as_array().into_iter().flatten();
    for (index, body) in bodies.enumerate() {
        let Ok(body) = normalised(body) else { continue };
        if body["name"].as_str().unwrap_or_default().trim().is_empty() {
            return Err(calendar_diagnostic(
                "calendar_invalid",
                format!("/configuration/calendars/{index}/name"),
                "Give the calendar a name.",
            ));
        }
        refs.push(CalendarRef::Body(body));
    }
    Ok(refs)
}

/// One side of a comparison: a published revision, or a draft opened in memory.
#[derive(Debug, Clone)]
pub enum ComparisonTarget {
    Revision(String),
    Draft {
        configuration: Value,
        presentation: Option<Value>,
    },
}

/// A side as the comparison holds it: a record to open, or the error a draft was
/// rejected with. `draft` marks a record that was never stored.
enum ComparisonSource {
    Record {
        record: AccountTypeRecord,
        draft: bool,
    },
    Rejected(ApiError),
}

/// A draft as an unsaved record: checked like a publish, never stored.
fn draft_record(configuration: Value, presentation: Option<Value>) -> ApiResult<AccountTypeRecord> {
    let (descriptor, _) = checked(&configuration, presentation.as_ref())?;
    Ok(AccountTypeRecord {
        revision: String::new(),
        lineage: lineage_of(&configuration),
        configuration,
        descriptor,
        presentation,
        number: 0,
        base_revision: None,
        note: None,
        calendar_bindings: Vec::new(),
    })
}

/// The identity a side reports: null for a draft.
fn side_identity(record: Option<&AccountTypeRecord>, draft: bool) -> Value {
    match record {
        Some(record) if !draft => {
            json!({ "product_revision": record.revision, "number": record.number })
        }
        _ => json!({ "product_revision": Value::Null, "number": Value::Null }),
    }
}

/// One side of a comparison: the account as it would open, run through `through`
/// when it is live, or the reason it could not be.
fn comparison_side(
    kind: &AccountTypeRecord,
    draft: bool,
    form: &OpeningForm,
    through: Option<&str>,
) -> (Value, Option<Value>) {
    let mut side = side_identity(Some(kind), draft);
    let run = || -> ApiResult<Value> {
        let (mut view, _) = candidate(kind, OpeningRequest::Form(form.clone()))?;
        if let Some(to) = through
            && view["mode"] == "live"
        {
            view = act(
                kind,
                &view["state"],
                &json!({ "kind": "advance", "to": to }),
            )
            .map_err(rejected)?;
        }
        Ok(without(view, &["state"]))
    };
    match run() {
        Ok(snapshot) => {
            side["snapshot"] = snapshot.clone();
            (side, Some(snapshot))
        }
        Err(error) => {
            side["error"] = error.body();
            (side, None)
        }
    }
}

fn amount_of(value: &Value) -> Option<Decimal> {
    value.as_str().and_then(|text| Decimal::from_str(text).ok())
}

fn outcome_row(kind: &str, name: &str, left: Option<Decimal>, right: Option<Decimal>) -> Value {
    // `right - left` keeps the larger scale of its operands; null on overflow.
    let difference = left
        .zip(right)
        .and_then(|(left, right)| right.checked_sub(left));
    json!({
        "kind": kind,
        "name": name,
        "left": left.map(|amount| amount.to_string()),
        "right": right.map(|amount| amount.to_string()),
        "difference": difference.map(|amount| amount.to_string()),
    })
}

/// Positions by name in order of first appearance, then the payments of two forecasts.
pub(crate) fn comparison_outcomes(left: &Value, right: &Value) -> Vec<Value> {
    let positions = |view: &Value| -> Vec<(String, Option<Decimal>)> {
        view["positions"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|row| {
                let name = row["name"].as_str().unwrap_or_default().to_owned();
                (name, amount_of(&row["amount"]))
            })
            .collect()
    };
    let (left_positions, right_positions) = (positions(left), positions(right));
    let mut names: Vec<&String> = Vec::new();
    for (name, _) in left_positions.iter().chain(&right_positions) {
        if !names.contains(&name) {
            names.push(name);
        }
    }
    let amount = |rows: &[(String, Option<Decimal>)], name: &String| {
        rows.iter()
            .find(|(found, _)| found == name)
            .and_then(|(_, amount)| *amount)
    };
    let mut rows: Vec<Value> = names
        .into_iter()
        .map(|name| {
            let (l, r) = (
                amount(&left_positions, name),
                amount(&right_positions, name),
            );
            outcome_row("position", name, l, r)
        })
        .collect();
    let payments = |view: &Value| -> Vec<Decimal> {
        view["instalments"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|row| row["posted"] != true)
            .filter_map(|row| amount_of(&row["amount"]))
            .collect()
    };
    let (left_payments, right_payments) = (payments(left), payments(right));
    if !left_payments.is_empty() || !right_payments.is_empty() {
        let first = |payments: &[Decimal]| payments.first().copied();
        // A side with nothing left to pay has no total, not a total of zero.
        let total = |payments: &[Decimal]| {
            if payments.is_empty() {
                return None;
            }
            payments
                .iter()
                .try_fold(Decimal::ZERO, |sum, amount| sum.checked_add(*amount))
        };
        rows.push(outcome_row(
            "first_payment",
            "payment",
            first(&left_payments),
            first(&right_payments),
        ));
        rows.push(outcome_row(
            "total_payments",
            "payment",
            total(&left_payments),
            total(&right_payments),
        ));
    }
    rows
}

fn override_row(rule: &Value, side: &str) -> Value {
    json!({
        "id": rule["id"], "name": rule["name"], "kind": rule["kind"],
        "from": rule["from"], "to": rule["to"], "side": side,
    })
}

/// Calendars keyed by name and holidays keyed by date, so a diff reads per date.
fn keyed_calendars(configuration: &Value) -> Value {
    let mut configuration = configuration.clone();
    if let Some(calendars) = configuration["calendars"].as_array() {
        let keyed: serde_json::Map<String, Value> = calendars
            .iter()
            .map(|calendar| {
                let mut body = calendar.clone();
                if let Some(holidays) = calendar["holidays"].as_array() {
                    body["holidays"] = Value::Object(
                        holidays
                            .iter()
                            .map(|h| {
                                (
                                    h["value"].as_str().unwrap_or_default().to_owned(),
                                    h["description"].clone(),
                                )
                            })
                            .collect(),
                    );
                }
                if let Some(o) = body.as_object_mut() {
                    o.remove("name");
                }
                (
                    calendar["name"].as_str().unwrap_or_default().to_owned(),
                    body,
                )
            })
            .collect();
        configuration["calendars"] = Value::Object(keyed);
    }
    configuration
}

/// The parts of a published revision that a comparison diffs.
fn comparable(published: &Value) -> Value {
    json!({
        "configuration": keyed_calendars(&published["configuration"]),
        "presentation": published["presentation"],
        "calendars": published["calendars"],
    })
}

/// What a publish request carries.
pub struct Publication {
    pub configuration: Value,
    pub presentation: Option<Value>,
    pub base_revision: Option<String>,
    pub note: Option<String>,
    /// Calendar revision ids to bind, in order. `None` binds the configuration's own.
    pub calendars: Option<Vec<String>>,
}

impl Service {
    pub fn new(store: Arc<dyn Store>) -> Self {
        Self { store }
    }

    #[cfg(test)]
    pub(crate) fn store_for_tests(&self) -> &dyn Store {
        &*self.store
    }

    /// Fills an unseeded workspace with the demo catalog. The marker is written
    /// last, so a failed attempt starts over.
    pub async fn ensure_seeded(&self) -> ApiResult<()> {
        if self.store.is_seeded().await? {
            self.store.backfill_lineage().await?;
            self.store
                .backfill_calendar_bindings(&|body| normalised(body).ok())
                .await?;
            self.refresh_presentations().await?;
            self.top_up_calendars().await?;
            return self.top_up().await;
        }
        self.reset().await?;
        for bundle in seed::BUNDLES {
            self.seed(bundle).await?;
        }
        Ok(self.store.mark_seeded().await?)
    }

    /// Seeds the bundles an older release did not have. A bundle whose revision exists is
    /// left alone. Otherwise its revision is added, with those of its accounts that do not
    /// exist: an account an older release seeded on another revision keeps that revision.
    async fn top_up(&self) -> ApiResult<()> {
        for bundle in seed::BUNDLES {
            let seeds = bundle.seeds()?;
            if self
                .store
                .account_type(&revision_of(&seeds)?)
                .await?
                .is_some()
            {
                continue;
            }
            let mut absent = Vec::new();
            for seed in seeds {
                if self.store.account(&seed.id).await?.is_none() {
                    absent.push(seed);
                }
            }
            self.seed_with(bundle, absent).await?;
        }
        Ok(())
    }

    /// Adds each bundled calendar body to its lineage when no revision has that body, so a
    /// workspace seeded by an older release sees the bundled holidays. Bound revisions and
    /// their accounts are left alone: an account refuses calendars it was not opened with.
    async fn top_up_calendars(&self) -> ApiResult<()> {
        for bundle in seed::BUNDLES {
            let configuration: Value =
                serde_json::from_str(bundle.configuration).map_err(|_| ApiError::internal())?;
            for body in configuration["calendars"].as_array().into_iter().flatten() {
                let body = normalised(body).map_err(|_| ApiError::internal())?;
                self.store.ensure_calendar(body).await?;
            }
        }
        Ok(())
    }

    /// Brings the stored document of each bundled type up to the bundled one.
    /// A revision's document changes only by publishing a new revision, so a
    /// stored bundled revision can only hold an older copy of the bundled
    /// document. A revision whose configuration differs from the bundle is not
    /// ours to touch and keeps its document.
    async fn refresh_presentations(&self) -> ApiResult<()> {
        for bundle in seed::BUNDLES {
            let revision = revision_of(&bundle.seeds()?)?;
            let configuration: Value =
                serde_json::from_str(bundle.configuration).map_err(|_| ApiError::internal())?;
            self.store
                .refresh_presentation(&revision, &configuration, bundle.presentation()?)
                .await?;
        }
        Ok(())
    }

    async fn seed(&self, bundle: &seed::Bundle) -> ApiResult<()> {
        self.seed_with(bundle, bundle.seeds()?).await
    }

    /// Adds a bundle's revision and opens the given seeds on it.
    async fn seed_with(&self, bundle: &seed::Bundle, seeds: Vec<seed::Seed>) -> ApiResult<()> {
        let configuration: Value =
            serde_json::from_str(bundle.configuration).map_err(|_| ApiError::internal())?;
        let revision = revision_of(&bundle.seeds()?)?;
        let descriptor = describe(&configuration).map_err(|_| ApiError::internal())?;
        let lineage = lineage_of(&configuration);
        let calendars = embedded_calendars(&configuration)?;
        let kind = self
            .store
            .insert_account_type(NewAccountType {
                revision: Some(revision),
                configuration,
                descriptor,
                presentation: Some(bundle.presentation()?),
                lineage,
                base_revision: None,
                note: None,
                calendars,
            })
            .await?;
        for seed in seeds {
            // The seed actions are part of the opening: a demo account starts at revision 1.
            self.open_seeded(&kind, seed.form, seed.actions, seed.label, Some(seed.id))
                .await
                .map_err(|_| ApiError::internal())?;
        }
        Ok(())
    }

    /// Opens an account from an opening form and the actions that follow it, as one
    /// revision-1 commit: nothing is stored when any step fails.
    async fn open_seeded(
        &self,
        kind: &AccountTypeRecord,
        form: OpeningForm,
        actions: Vec<Value>,
        label: String,
        account_id: Option<String>,
    ) -> ApiResult<Value> {
        let (mut view, _) = candidate(kind, OpeningRequest::Form(form))?;
        if !actions.is_empty() {
            let arguments = json!({ "state": view["state"], "actions": actions });
            view = on_type("preview_account_actions", kind, arguments).map_err(rejected)?;
        }
        let preview = self.store_opening(kind, view).await?;
        self.commit(&preview, Commit::Opening { label, account_id })
            .await
    }

    pub fn list_tours(&self) -> Vec<Value> {
        crate::tours::all()
            .iter()
            .map(|tour| {
                json!({
                    "id": tour.id, "title": tour.title, "summary": tour.summary,
                    "order": tour.order, "steps": tour.steps.len(), "kind": tour.kind,
                })
            })
            .collect()
    }

    pub fn get_tour(&self, id: &str) -> ApiResult<Value> {
        let tour = crate::tours::find(id).ok_or_else(tour_not_found)?;
        serde_json::to_value(tour).map_err(|_| ApiError::internal())
    }

    pub async fn open_tour_account(&self, id: &str) -> ApiResult<Value> {
        let tour = crate::tours::find(id).ok_or_else(tour_not_found)?;
        if tour.kind == crate::tours::Kind::Studio {
            return Err(ApiError::new(
                StatusCode::CONFLICT,
                "tour_kind",
                "This tour builds its account in the Product Studio.",
            ));
        }
        let seed_id = tour.seed.as_deref().ok_or_else(ApiError::internal)?;
        let (_, seed) = seed::find_seed(seed_id).ok_or_else(ApiError::internal)?;
        let kind = self.account_type(&seed.product_revision).await?;
        let prefix = format!("Tour · {} · ", tour.title);
        // One more than the highest number in use, so a deleted account's number
        // is never reused while a higher one exists.
        let highest = self
            .store
            .accounts()
            .await?
            .iter()
            .filter_map(|account| account.label.strip_prefix(&prefix)?.parse::<u32>().ok())
            .max()
            .unwrap_or(0);
        let label = format!("{prefix}{}", highest + 1);
        self.open_seeded(&kind, seed.form, seed.actions, label, None)
            .await
    }

    pub async fn delete_account(&self, id: &str, revision: i64) -> ApiResult<()> {
        Ok(self.store.delete_account(id, revision).await?)
    }

    pub async fn reset(&self) -> ApiResult<()> {
        Ok(self.store.reset().await?)
    }

    /// The workspace tables as a document. It carries no timestamp: this crate has
    /// no clock on wasm32, so the browser client adds `exported_at`.
    pub async fn export_workspace(&self) -> ApiResult<Value> {
        let dump = self.store.export_workspace().await?;
        Ok(json!({
            "format": WORKSPACE_FORMAT,
            "version": 1,
            "schema": dump.schema,
            "tables": dump.tables,
        }))
    }

    /// Replaces the workspace with a document from `export_workspace`, or changes nothing.
    pub async fn import_workspace(&self, document: Value) -> ApiResult<()> {
        let invalid = |detail: &str| {
            ApiError::new(
                StatusCode::UNPROCESSABLE_ENTITY,
                "invalid_workspace",
                detail,
            )
        };
        if document["format"] != WORKSPACE_FORMAT {
            return Err(invalid("This file is not a workspace export."));
        }
        if document["version"] != 1 {
            return Err(invalid("This workspace export has an unsupported version."));
        }
        let schema = document["schema"]
            .as_i64()
            .ok_or_else(|| invalid("The export has no schema number."))?;
        let tables = document["tables"]
            .as_object()
            .cloned()
            .ok_or_else(|| invalid("The export has no tables."))?;
        // An export from an earlier release cannot be read by this engine: say so before
        // any other check, so the visitor learns why rather than seeing a configuration error.
        let current_generation = tables
            .get("workspace")
            .and_then(Value::as_array)
            .is_some_and(|rows| {
                rows.iter().any(|row| {
                    row["name"] == "seeded" && row["value"] == crate::repo::SEED_GENERATION
                })
            });
        if !current_generation {
            return Err(invalid(
                "This workspace was exported by an earlier version of the demo, and transaction-rules 0.4.0 cannot read it.",
            ));
        }
        // Every stored configuration must describe before the store is touched, so a bad
        // document is refused whole and the store's own transaction does the rest.
        if let Some(rows) = tables.get("account_types").and_then(Value::as_array) {
            for row in rows {
                let readable = row["configuration"]
                    .as_str()
                    .and_then(|text| serde_json::from_str::<Value>(text).ok())
                    .is_some_and(|configuration| describe(&configuration).is_ok());
                if !readable {
                    return Err(invalid(
                        "A configuration in the file cannot be read by the engine.",
                    ));
                }
            }
        }
        self.store
            .import_workspace(WorkspaceDump { schema, tables })
            .await?;
        Ok(())
    }

    pub async fn validate_type(
        &self,
        configuration: Value,
        presentation: Option<Value>,
    ) -> ApiResult<Value> {
        let (descriptor, document) = checked(&configuration, presentation.as_ref())?;
        let names = EngineNames::new(&configuration, &descriptor);
        let display = resolve(document.as_ref(), &names);
        Ok(json!({ "descriptor": descriptor, "display": display }))
    }

    /// Checks one expression in the scope of a draft configuration.
    pub async fn validate_expression(
        &self,
        configuration: Value,
        expression: String,
        place: Place,
    ) -> ApiResult<Value> {
        let (_, scope) = scoped(&configuration)?;
        let diagnostics = scope.check(&expression, place, "");
        let valid = diagnostics.is_empty();
        let mut answer = json!({ "valid": valid, "diagnostics": diagnostics });
        if let Some(kind) = valid
            .then(|| scope.reported_type(&expression, place))
            .flatten()
        {
            answer["type"] = json!(kind);
        }
        Ok(answer)
    }

    /// What an expression editor may offer for a draft configuration.
    pub async fn expression_vocabulary(&self, configuration: Value) -> ApiResult<Value> {
        let (product, _) = scoped(&configuration)?;
        Ok(json!(vocabulary(&product)))
    }

    /// The document is stored as submitted. A base revision must be the latest
    /// of its lineage; the store refuses a stale one.
    pub async fn publish_type(&self, publication: Publication) -> ApiResult<Value> {
        let Publication {
            configuration,
            presentation,
            base_revision,
            note,
            calendars,
        } = publication;
        let note = note
            .map(|note| note.trim().to_owned())
            .filter(|note| !note.is_empty());
        if note.as_ref().is_some_and(|note| note.chars().count() > 200) {
            let detail = "Keep the note to 200 characters.";
            return Err(ApiError::invalid(
                "note_too_long",
                detail,
                vec![Diagnostic::new("/note", "too_long", detail)],
            ));
        }
        let mut configuration = configuration;
        let refs = match calendars {
            Some(ids) => {
                let bound = self.bound_calendars(&ids).await?;
                configuration["calendars"] =
                    Value::Array(bound.into_iter().map(|record| record.body).collect());
                ids.into_iter().map(CalendarRef::Revision).collect()
            }
            None => embedded_calendars(&configuration)?,
        };
        let (descriptor, _) = checked(&configuration, presentation.as_ref())?;
        let lineage = lineage_of(&configuration);
        if let Some(base) = &base_revision {
            let base = self.account_type(base).await?;
            if base.lineage != lineage {
                return Err(ApiError::invalid(
                    "lineage_mismatch",
                    "The base revision belongs to another Account Type.",
                    vec![Diagnostic::new(
                        "/base_revision",
                        "lineage_mismatch",
                        format!(
                            "The base revision belongs to {}, not {}.",
                            base.lineage, lineage
                        ),
                    )],
                ));
            }
        }
        let kind = self
            .store
            .insert_account_type(NewAccountType {
                revision: None,
                configuration,
                descriptor,
                presentation,
                lineage,
                base_revision,
                note,
                calendars: refs,
            })
            .await?;
        self.published(&kind).await
    }

    /// The calendar revisions named, in order. Each id and each name may appear once.
    async fn bound_calendars(&self, ids: &[String]) -> ApiResult<Vec<CalendarRecord>> {
        let mut seen_ids = HashSet::new();
        let mut seen_names = HashSet::new();
        let mut bound = Vec::new();
        for (index, id) in ids.iter().enumerate() {
            let path = format!("/calendars/{index}");
            if !seen_ids.insert(id.as_str()) {
                return Err(calendar_diagnostic(
                    "calendar_duplicate",
                    path,
                    "This calendar revision is listed twice.",
                ));
            }
            let Some(record) = self.store.calendar(id).await? else {
                return Err(calendar_diagnostic(
                    "calendar_unknown",
                    path,
                    "This calendar revision is unavailable.",
                ));
            };
            if !seen_names.insert(record.lineage.clone()) {
                return Err(calendar_diagnostic(
                    "calendar_duplicate",
                    path,
                    "Another revision of this calendar is already listed.",
                ));
            }
            bound.push(record);
        }
        Ok(bound)
    }

    /// The Account Type as published, with the calendar revisions it is bound to.
    async fn published(&self, record: &AccountTypeRecord) -> ApiResult<Value> {
        published(record, &self.calendars_by_revision().await?)
    }

    async fn calendars_by_revision(&self) -> ApiResult<HashMap<String, CalendarRecord>> {
        let records = self.store.calendars().await?;
        Ok(records
            .into_iter()
            .map(|record| (record.revision.clone(), record))
            .collect())
    }

    /// A calendar is stored as the engine reads it. A base revision must be the
    /// latest of its lineage; the store refuses a stale one.
    pub async fn publish_calendar(
        &self,
        calendar: Value,
        base_revision: Option<String>,
    ) -> ApiResult<Value> {
        let body = normalised(&calendar).map_err(|message| {
            calendar_diagnostic("calendar_invalid", "/calendar".into(), &message)
        })?;
        let lineage = body["name"].as_str().unwrap_or_default().to_owned();
        if lineage.trim().is_empty() {
            return Err(calendar_diagnostic(
                "calendar_invalid",
                "/calendar/name".into(),
                "Give the calendar a name.",
            ));
        }
        if let Some(base) = &base_revision {
            let base = self.store.calendar(base).await?;
            let base = base.ok_or(RepoError::NotFound(Missing::Calendar))?;
            if base.lineage != lineage {
                let detail = format!(
                    "The base revision belongs to {}, not {}.",
                    base.lineage, lineage
                );
                return Err(calendar_diagnostic(
                    "lineage_mismatch",
                    "/base_revision".into(),
                    &detail,
                ));
            }
        }
        let record = self
            .store
            .insert_calendar(NewCalendar {
                lineage,
                base_revision,
                body,
            })
            .await
            .map_err(|failure| match failure {
                RepoError::Stale => ApiError::new(
                    StatusCode::CONFLICT,
                    "revision_conflict",
                    "Another revision of this calendar was published first. Start again from the latest revision.",
                ),
                other => other.into(),
            })?;
        Ok(calendar_resource(&record))
    }

    pub async fn list_calendars(&self, lineage: Option<&str>) -> ApiResult<Vec<Value>> {
        let records = self.store.calendars().await?;
        Ok(records
            .iter()
            .filter(|record| lineage.is_none_or(|lineage| record.lineage == lineage))
            .map(calendar_resource)
            .collect())
    }

    pub async fn get_calendar(&self, revision: &str) -> ApiResult<Value> {
        let record = self.store.calendar(revision).await?;
        let record = record.ok_or(RepoError::NotFound(Missing::Calendar))?;
        Ok(calendar_resource(&record))
    }

    pub async fn list_types(&self, lineage: Option<&str>) -> ApiResult<Vec<Value>> {
        let kinds = self.store.account_types().await?;
        let calendars = self.calendars_by_revision().await?;
        kinds
            .iter()
            .filter(|kind| lineage.is_none_or(|lineage| kind.lineage == lineage))
            .map(|kind| published(kind, &calendars))
            .collect()
    }

    pub async fn get_type(&self, revision: &str) -> ApiResult<Value> {
        self.published(&self.account_type(revision).await?).await
    }

    /// A form's preview also echoes what the recipe made of it, as `opening`.
    pub async fn preview_opening(
        &self,
        revision: &str,
        request: OpeningRequest,
    ) -> ApiResult<Value> {
        let kind = self.account_type(revision).await?;
        let (view, expansion) = candidate(&kind, request)?;
        let id = self.store_opening(&kind, view.clone()).await?;
        let mut preview = json!({ "id": id, "snapshot": without(view, &["state"]) });
        if let Some(expansion) = expansion {
            preview["opening"] = json!(expansion);
        }
        Ok(preview)
    }

    /// `account_id` is chosen by the store unless given.
    pub async fn open_account(
        &self,
        label: &str,
        preview_id: &str,
        account_id: Option<String>,
    ) -> ApiResult<Value> {
        let commit = Commit::Opening {
            label: label.to_owned(),
            account_id,
        };
        self.commit(preview_id, commit).await
    }

    /// Opens the same form on two revisions, without storing anything, and reports
    /// what differs in their outcomes and in their documents. A live side runs through
    /// `through`; a side the engine or its recipe rejects carries its `error` instead.
    pub async fn compare(
        &self,
        left: ComparisonTarget,
        right: ComparisonTarget,
        form: OpeningForm,
        through: Option<String>,
    ) -> ApiResult<Value> {
        // An unknown revision is a 404 before anything else; an invalid draft is a side error.
        let (left_source, left_raw) = self.comparison_source(left).await?;
        let (right_source, right_raw) = self.comparison_source(right).await?;
        if let Some(through) = &through {
            let date = |text: &str| serde_json::from_value::<transaction_rules::Date>(json!(text));
            // An unreadable opening date is reported by the sides.
            let valid = match (date(through), date(&form.opened_on)) {
                (Ok(through), Ok(opened)) => through >= opened,
                (Ok(_), Err(_)) => true,
                (Err(_), _) => false,
            };
            // Both dates are canonical YYYY-MM-DD here, so text order is date order.
            let year = form.opened_on.get(..4).and_then(|y| y.parse::<u32>().ok());
            let too_far = valid
                && year.is_some_and(|year| {
                    let limit = format!("{:04}{}", year + 50, &form.opened_on[4..]);
                    through.as_str() > limit.as_str()
                });
            if !valid || too_far {
                let detail = if valid {
                    "Run through a date within 50 years of the opening date."
                } else {
                    "Run through a date on or after the opening date."
                };
                return Err(ApiError::invalid(
                    "through_invalid",
                    detail,
                    vec![Diagnostic::new("/through", "through_invalid", detail)],
                ));
            }
        }
        let calendars = self.calendars_by_revision().await?;
        let side = |source: &ComparisonSource| match source {
            ComparisonSource::Record { record, draft } => {
                comparison_side(record, *draft, &form, through.as_deref())
            }
            ComparisonSource::Rejected(error) => {
                let mut side = side_identity(None, true);
                side["error"] = error.body();
                (side, None)
            }
        };
        let (left_side, left_view) = side(&left_source);
        let (right_side, right_view) = side(&right_source);
        let outcomes = match (&left_view, &right_view) {
            (Some(left), Some(right)) => comparison_outcomes(left, right),
            _ => Vec::new(),
        };
        // A draft is bound to no calendar revisions; its calendars are the bodies in its
        // configuration, which are compared. So bindings are not compared when a side is a draft.
        let drafted = [&left_source, &right_source].iter().any(|source| {
            matches!(
                source,
                ComparisonSource::Record { draft: true, .. } | ComparisonSource::Rejected(_)
            )
        });
        let document = |source: &ComparisonSource, raw: &Value| -> ApiResult<Value> {
            let mut document = match source {
                ComparisonSource::Record { record, .. } => {
                    comparable(&published(record, &calendars)?)
                }
                ComparisonSource::Rejected(_) => comparable(raw),
            };
            if drafted {
                document["calendars"] = Value::Null;
            }
            Ok(document)
        };
        let changes = crate::diff::changes(
            &document(&left_source, &left_raw)?,
            &document(&right_source, &right_raw)?,
        );
        Ok(json!({
            "left": left_side,
            "right": right_side,
            "outcomes": outcomes,
            "changes": changes,
        }))
    }

    /// A revision's record, or a checked draft. A draft the engine rejects is kept
    /// with its error, and its submitted documents for the diff; a missing revision is a 404.
    async fn comparison_source(
        &self,
        target: ComparisonTarget,
    ) -> ApiResult<(ComparisonSource, Value)> {
        match target {
            ComparisonTarget::Revision(id) => Ok((
                ComparisonSource::Record {
                    record: self.account_type(&id).await?,
                    draft: false,
                },
                Value::Null,
            )),
            ComparisonTarget::Draft {
                configuration,
                presentation,
            } => {
                let raw = json!({
                    "configuration": configuration,
                    "presentation": presentation,
                    "calendars": [],
                });
                let source = match draft_record(configuration, presentation) {
                    Ok(record) => ComparisonSource::Record {
                        record,
                        draft: true,
                    },
                    Err(error) => ComparisonSource::Rejected(error),
                };
                Ok((source, raw))
            }
        }
    }

    /// Compares two live accounts on one Account Type revision: positions side by
    /// side, the account rules each carries, and the postings only one has.
    pub async fn compare_accounts(&self, left: &str, right: &str) -> ApiResult<Value> {
        let (left_account, right_account) = (self.account(left).await?, self.account(right).await?);
        let unavailable = |detail: &str| {
            ApiError::new(
                StatusCode::UNPROCESSABLE_ENTITY,
                "comparison_unavailable",
                detail,
            )
        };
        if left_account.id == right_account.id {
            return Err(unavailable("Choose a different account to compare with."));
        }
        if left_account.product_revision != right_account.product_revision {
            return Err(unavailable(
                "Accounts compare only on the same Account Type revision.",
            ));
        }
        let kind = self.account_type(&left_account.product_revision).await?;
        let inspect = |account: &AccountRecord| {
            on_type("inspect_account", &kind, json!({ "state": account.state }))
                .map_err(|_| ApiError::internal())
        };
        let (left_view, right_view) = (inspect(&left_account)?, inspect(&right_account)?);
        if left_view["mode"] != "live" || right_view["mode"] != "live" {
            return Err(unavailable("Only live accounts can be compared."));
        }
        let side = |account: &AccountRecord, view: &Value| {
            json!({
                "id": account.id,
                "label": account.label,
                "businessDate": view["businessDate"],
                "productRevision": account.product_revision,
            })
        };
        let positions = comparison_outcomes(&left_view, &right_view)
            .into_iter()
            .map(|mut row| {
                if let Some(map) = row.as_object_mut() {
                    map.remove("kind");
                    for key in ["left", "right", "difference"] {
                        if let Some(amount) = amount_of(&map[key]) {
                            map[key] = amount.normalize().to_string().into();
                        }
                    }
                }
                row
            })
            .collect::<Vec<_>>();
        let mut overrides: Vec<Value> = Vec::new();
        let mut rules = Vec::new();
        for (account, view) in [(&left_account, &left_view), (&right_account, &right_view)] {
            let date = view["businessDate"].clone();
            let terms = on_type(
                "inspect_account_terms",
                &kind,
                json!({ "state": account.state, "date": date }),
            )
            .map_err(|_| ApiError::internal())?;
            rules.push(terms["overrides"].as_array().cloned().unwrap_or_default());
        }
        // Override ids are per account, so a rule matches by what it does, not by id,
        // and each rule on one side matches at most one on the other.
        let same = |a: &Value, b: &Value| {
            ["name", "kind", "from", "to"]
                .iter()
                .all(|key| a[*key] == b[*key])
        };
        let mut matched = vec![false; rules[1].len()];
        for rule in &rules[0] {
            let found = (0..rules[1].len()).find(|&i| !matched[i] && same(rule, &rules[1][i]));
            if let Some(i) = found {
                matched[i] = true;
            }
            overrides.push(override_row(
                rule,
                if found.is_some() { "both" } else { "left" },
            ));
        }
        for (i, rule) in rules[1].iter().enumerate() {
            if !matched[i] {
                overrides.push(override_row(rule, "right"));
            }
        }
        let postings = self.unmatched_postings(left, right).await?;
        Ok(json!({
            "left": side(&left_account, &left_view),
            "right": side(&right_account, &right_view),
            "positions": positions,
            "overrides": overrides,
            "postings": postings,
        }))
    }

    /// The account's chart: posted rows up to the business date, then the rows a forecast
    /// on a copy makes through the chart's `future.until` date. Nothing is stored.
    pub async fn account_chart(&self, id: &str) -> ApiResult<Value> {
        let account = self.account(id).await?;
        let kind = self.account_type(&account.product_revision).await?;
        let Some(chart) = chart_of(&kind)? else {
            return Err(ApiError::new(
                StatusCode::NOT_FOUND,
                "no_chart",
                "This account type has no chart.",
            ));
        };
        let engine = chart_engine(&kind, &account, &chart)?;
        let date = |value: &Value| -> ApiResult<Option<Date>> {
            match value.as_str() {
                None => Ok(None),
                Some(text) => text.parse().map(Some).map_err(|_| ApiError::internal()),
            }
        };
        let opened = date(&engine["openedOn"])?.ok_or_else(ApiError::internal)?;
        let business = date(&engine["businessDate"])?;
        let through = date(&engine["through"])?;
        let posted = match business {
            Some(_) => self.all_postings(id).await?,
            None => Vec::new(),
        };
        let now = business.unwrap_or(opened);
        let last = through.map_or(now, |through| through.max(now));
        let projected = engine["postings"].as_array().cloned().unwrap_or_default();
        Ok(chart::build(chart::Inputs {
            chart: &chart,
            posted: &posted,
            projected: &projected,
            opened,
            business,
            last,
            limit: engine["limit"].as_str().map(str::to_owned),
        }))
    }

    /// The value the chart's engine operation reads for a date the account has no value for.
    #[cfg(test)]
    pub(crate) async fn unset_date_value(&self, id: &str) -> ApiResult<Option<Date>> {
        let account = self.account(id).await?;
        let kind = self.account_type(&account.product_revision).await?;
        let configuration =
            serde_json::from_value(kind.configuration.clone()).map_err(|_| ApiError::internal())?;
        crate::accounts::value_of_an_unset_date(
            configuration,
            kind.revision.as_str(),
            &account.state,
        )
        .map_err(|_| ApiError::internal())
    }

    /// The chart an account's type declares, as `account_chart` resolves it.
    #[cfg(test)]
    pub(crate) async fn chart_config(
        &self,
        id: &str,
    ) -> ApiResult<Option<crate::presentation::model::Chart>> {
        let account = self.account(id).await?;
        chart_of(&self.account_type(&account.product_revision).await?)
    }

    /// Every stored posting row of an account, in posting order.
    async fn all_postings(&self, id: &str) -> ApiResult<Vec<Value>> {
        let mut rows = Vec::new();
        loop {
            let page = self
                .store
                .postings(
                    id,
                    Page {
                        offset: rows.len() as u64,
                        limit: 500,
                    },
                )
                .await?;
            let fetched = page.items.len();
            rows.extend(page.items);
            if fetched == 0 || rows.len() as u64 >= page.total {
                return Ok(rows);
            }
        }
    }

    /// The postings of each account that the other has no match for, by value date,
    /// type and amount, in value date then side order.
    async fn unmatched_postings(&self, left: &str, right: &str) -> ApiResult<Vec<Value>> {
        let mut keyed: Vec<(Vec<(String, String, Decimal)>, Vec<Value>)> = Vec::new();
        for id in [left, right] {
            let rows = self.all_postings(id).await?;
            let keys = rows
                .iter()
                .map(|row| {
                    let date = row["valueDate"].as_str().unwrap_or_default().to_owned();
                    let kind = row["type"].as_str().unwrap_or_default().to_owned();
                    let amount = amount_of(&row["amount"]).unwrap_or_default().normalize();
                    (date, kind, amount)
                })
                .collect();
            keyed.push((keys, rows));
        }
        let mut found = Vec::new();
        for (index, side) in ["left", "right"].into_iter().enumerate() {
            let mut other = keyed[1 - index].0.clone();
            for (key, row) in keyed[index].0.iter().zip(&keyed[index].1) {
                if let Some(at) = other.iter().position(|candidate| candidate == key) {
                    other.swap_remove(at);
                } else {
                    found.push((
                        key.0.clone(),
                        index,
                        json!({
                            "valueDate": row["valueDate"],
                            "type": row["type"],
                            "amount": row["amount"],
                            "side": side,
                        }),
                    ));
                }
            }
        }
        found.sort_by(|a, b| (&a.0, a.1).cmp(&(&b.0, b.1)));
        Ok(found.into_iter().map(|(_, _, row)| row).collect())
    }

    pub async fn list_accounts(&self) -> ApiResult<Vec<Value>> {
        let accounts = self.store.accounts().await?;
        Ok(accounts
            .iter()
            .map(|account| resource(account, account.summary.clone()))
            .collect())
    }

    pub async fn get_account(&self, id: &str) -> ApiResult<Value> {
        let account = self.account(id).await?;
        let kind = self.account_type(&account.product_revision).await?;
        let view = on_type("inspect_account", &kind, json!({ "state": account.state }))
            .map_err(|_| ApiError::internal())?;
        Ok(json!({
            "record": resource(&account, without(view, &["state"])),
            "product": self.published(&kind).await?,
        }))
    }

    pub async fn terms(&self, id: &str, as_of: &str) -> ApiResult<Value> {
        let account = self.account(id).await?;
        let kind = self.account_type(&account.product_revision).await?;
        let arguments = json!({ "state": account.state, "date": as_of });
        on_type("inspect_account_terms", &kind, arguments).map_err(rejected)
    }

    pub async fn postings(&self, id: &str, offset: u64, limit: u64) -> ApiResult<Value> {
        let page = self.store.postings(id, Page { offset, limit }).await?;
        Ok(json!({ "items": page.items, "offset": page.offset, "total": page.total }))
    }

    pub async fn preview_action(
        &self,
        id: &str,
        revision: i64,
        mut action: Value,
    ) -> ApiResult<Value> {
        let account = self.account(id).await?;
        if account.revision != revision {
            return Err(RepoError::Conflict.into());
        }
        // One action is applied per revision, so this names each override once.
        if action["kind"] == "override" {
            action["id"] = format!("override-r{revision}").into();
        }
        let kind = self.account_type(&account.product_revision).await?;
        let view = act(&kind, &json!(account.state), &action).map_err(rejected)?;
        let preview = self
            .store
            .store_preview(NewPreview {
                kind: PreviewKind::Action,
                account_id: Some(account.id),
                base_revision: Some(revision),
                product_revision: account.product_revision,
                view: view.clone(),
            })
            .await?;
        Ok(json!({ "id": preview, "snapshot": without(view, &["state"]) }))
    }

    pub async fn apply_action(
        &self,
        id: &str,
        revision: i64,
        preview_id: &str,
    ) -> ApiResult<Value> {
        let commit = Commit::Action {
            account_id: id.to_owned(),
            revision,
        };
        self.commit(preview_id, commit).await
    }

    async fn account_type(&self, revision: &str) -> ApiResult<AccountTypeRecord> {
        let kind = self.store.account_type(revision).await?;
        Ok(kind.ok_or(RepoError::NotFound(Missing::AccountType))?)
    }

    /// The stored engine state of an account, for tests that inspect its schedules.
    #[cfg(test)]
    pub(crate) async fn stored_state(&self, id: &str) -> ApiResult<String> {
        Ok(self.account(id).await?.state)
    }

    async fn account(&self, id: &str) -> ApiResult<AccountRecord> {
        let account = self.store.account(id).await?;
        Ok(account.ok_or(RepoError::NotFound(Missing::Account))?)
    }

    async fn store_opening(&self, kind: &AccountTypeRecord, view: Value) -> ApiResult<String> {
        Ok(self
            .store
            .store_preview(NewPreview {
                kind: PreviewKind::Opening,
                account_id: None,
                base_revision: None,
                product_revision: kind.revision.clone(),
                view,
            })
            .await?)
    }

    async fn commit(&self, preview_id: &str, commit: Commit) -> ApiResult<Value> {
        let committed = self.store.commit_preview(preview_id, commit).await?;
        let snapshot = without(committed.view, &["state", "projection"]);
        Ok(resource(&committed.account, snapshot))
    }
}

/// Every seed of a bundle opens on the bundle's one revision.
pub(crate) fn revision_of(seeds: &[seed::Seed]) -> ApiResult<String> {
    let first = seeds.first().ok_or_else(ApiError::internal)?;
    if seeds
        .iter()
        .any(|seed| seed.product_revision != first.product_revision)
    {
        return Err(ApiError::internal());
    }
    Ok(first.product_revision.clone())
}
