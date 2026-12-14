//! The account operations of `src/account-rest-backend.ts`, over the repository traits.

use crate::api_error::{ApiError, ApiResult};
use crate::presentation::recipe::{Expansion, OpeningForm, expand};
use crate::presentation::resolve::resolve;
use crate::presentation::validate::validate;
use crate::presentation::{Diagnostic, Display, EngineNames, Presentation};
use crate::repo::{
    AccountRecord, AccountTypeRecord, Commit, Missing, NewAccountType, NewPreview, Page,
    PreviewKind, RepoError, Store,
};
use crate::{currencies, engine_call, seed};
use http::StatusCode;
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;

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

fn describe(configuration: &Value) -> Result<Value, String> {
    engine_call(json!({ "operation": "describe_account_type", "configuration": configuration }))
}

/// The lineage of a configuration is its engine name.
fn lineage_of(configuration: &Value) -> String {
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

/// The stored document was validated when it was published, so one that does not
/// parse is a fault of the service.
fn display_of(kind: &AccountTypeRecord, descriptor: &Value) -> ApiResult<Display> {
    let presentation = kind
        .presentation
        .as_ref()
        .map(Presentation::deserialize)
        .transpose()
        .map_err(|_| ApiError::internal())?;
    let names = EngineNames::new(&kind.configuration, descriptor);
    Ok(resolve(presentation.as_ref(), &names))
}

fn published(record: &AccountTypeRecord) -> ApiResult<Value> {
    let descriptor = descriptor_of(record)?;
    let display = display_of(record, &descriptor)?;
    Ok(json!({
        "product_revision": record.revision,
        "configuration": record.configuration,
        "descriptor": descriptor,
        "presentation": record.presentation,
        "display": display,
        "lineage": record.lineage,
        "number": record.number,
        "base_revision": record.base_revision,
        "note": record.note,
    }))
}

/// The engine's description of a submitted type, and its document if it has one.
/// Both are checked.
fn checked(
    configuration: &Value,
    presentation: Option<&Value>,
) -> ApiResult<(Value, Option<Presentation>)> {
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

/// What a publish request carries.
pub struct Publication {
    pub configuration: Value,
    pub presentation: Option<Value>,
    pub base_revision: Option<String>,
    pub note: Option<String>,
}

impl Service {
    pub fn new(store: Arc<dyn Store>) -> Self {
        Self { store }
    }

    /// Fills an unseeded workspace with the demo catalog. The marker is written
    /// last, so a failed attempt starts over.
    pub async fn ensure_seeded(&self) -> ApiResult<()> {
        if self.store.is_seeded().await? {
            self.store.backfill_lineage().await?;
            return self.backfill().await;
        }
        self.reset().await?;
        for bundle in &seed::BUNDLES {
            self.seed(bundle).await?;
        }
        Ok(self.store.mark_seeded().await?)
    }

    /// Gives the bundled types of an older workspace their documents. A stored
    /// document is never replaced.
    async fn backfill(&self) -> ApiResult<()> {
        for bundle in &seed::BUNDLES {
            let revision = bundle.seed()?.product_revision;
            self.store
                .backfill_presentation(&revision, bundle.presentation()?)
                .await?;
        }
        Ok(())
    }

    async fn seed(&self, bundle: &seed::Bundle) -> ApiResult<()> {
        let configuration: Value =
            serde_json::from_str(bundle.configuration).map_err(|_| ApiError::internal())?;
        let seed = bundle.seed()?;
        let descriptor = describe(&configuration).map_err(|_| ApiError::internal())?;
        let lineage = lineage_of(&configuration);
        let kind = self
            .store
            .insert_account_type(NewAccountType {
                revision: Some(seed.product_revision),
                configuration,
                descriptor,
                presentation: Some(bundle.presentation()?),
                lineage,
                base_revision: None,
                note: None,
                calendars: vec![],
            })
            .await?;
        // The seed actions are part of the opening: a demo account starts at revision 1.
        let (mut view, _) =
            candidate(&kind, OpeningRequest::Form(seed.form)).map_err(|_| ApiError::internal())?;
        for action in &seed.actions {
            view = act(&kind, &view["state"], action).map_err(|_| ApiError::internal())?;
        }
        let preview = self.store_opening(&kind, view).await?;
        self.store
            .commit_preview(
                &preview,
                Commit::Opening {
                    label: seed.label,
                    account_id: Some(seed.id),
                },
            )
            .await?;
        Ok(())
    }

    pub async fn reset(&self) -> ApiResult<()> {
        Ok(self.store.reset().await?)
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

    /// The document is stored as submitted. A base revision must be the latest
    /// of its lineage; the store refuses a stale one.
    pub async fn publish_type(&self, publication: Publication) -> ApiResult<Value> {
        let Publication {
            configuration,
            presentation,
            base_revision,
            note,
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
                calendars: vec![],
            })
            .await?;
        published(&kind)
    }

    pub async fn list_types(&self, lineage: Option<&str>) -> ApiResult<Vec<Value>> {
        let kinds = self.store.account_types().await?;
        kinds
            .iter()
            .filter(|kind| lineage.is_none_or(|lineage| kind.lineage == lineage))
            .map(published)
            .collect()
    }

    pub async fn get_type(&self, revision: &str) -> ApiResult<Value> {
        published(&self.account_type(revision).await?)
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
            "product": published(&kind)?,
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
