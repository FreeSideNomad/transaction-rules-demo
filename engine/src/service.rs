//! The account operations of `src/account-rest-backend.ts`, over the repository traits.

use crate::api_error::{ApiError, ApiResult};
use crate::repo::{
    AccountRecord, AccountTypeRecord, Commit, Missing, NewAccountType, NewPreview, Page,
    PreviewKind, RepoError, Store,
};
use crate::{currencies, engine_call, seed};
use http::StatusCode;
use serde_json::{Value, json};
use std::sync::Arc;

pub struct Service {
    store: Arc<dyn Store>,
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

/// The descriptor is derived from the configuration on every read, so it always
/// matches the running engine. A stored configuration that no longer describes is
/// a fault of the service, not of the request.
fn published(kind: AccountTypeRecord) -> ApiResult<Value> {
    let descriptor = describe(&kind.configuration).map_err(|_| ApiError::internal())?;
    Ok(published_as(kind, descriptor))
}

fn published_as(kind: AccountTypeRecord, descriptor: Value) -> Value {
    json!({
        "product_revision": kind.revision,
        "configuration": kind.configuration,
        "descriptor": descriptor,
    })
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

impl Service {
    pub fn new(store: Arc<dyn Store>) -> Self {
        Self { store }
    }

    /// Fills an unseeded workspace with the demo catalog. The marker is written
    /// last, so a failed attempt starts over.
    pub async fn ensure_seeded(&self) -> ApiResult<()> {
        if self.store.is_seeded().await? {
            return Ok(());
        }
        self.reset().await?;
        for bundle in &seed::BUNDLES {
            self.seed(bundle).await?;
        }
        Ok(self.store.mark_seeded().await?)
    }

    async fn seed(&self, bundle: &seed::Bundle) -> ApiResult<()> {
        let configuration: Value =
            serde_json::from_str(bundle.configuration).map_err(|_| ApiError::internal())?;
        let seed: seed::Seed =
            serde_json::from_str(bundle.seed).map_err(|_| ApiError::internal())?;
        let descriptor = describe(&configuration).map_err(|_| ApiError::internal())?;
        let kind = self
            .store
            .insert_account_type(NewAccountType {
                revision: Some(seed.product_revision),
                configuration,
                descriptor,
                presentation: None,
            })
            .await?;
        // The seed actions are part of the opening: a demo account starts at revision 1.
        let mut view = on_type("open_account", &kind, json!({ "inputs": seed.inputs }))
            .map_err(|_| ApiError::internal())?;
        for action in seed.actions {
            let arguments = json!({ "state": view["state"], "action": action });
            view =
                on_type("preview_account", &kind, arguments).map_err(|_| ApiError::internal())?;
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

    pub async fn validate_type(&self, configuration: Value) -> ApiResult<Value> {
        describe(&configuration).map_err(rejected)
    }

    pub async fn publish_type(&self, configuration: Value) -> ApiResult<Value> {
        let descriptor = describe(&configuration).map_err(rejected)?;
        let kind = self
            .store
            .insert_account_type(NewAccountType {
                revision: None,
                configuration,
                descriptor: descriptor.clone(),
                presentation: None,
            })
            .await?;
        Ok(published_as(kind, descriptor))
    }

    pub async fn list_types(&self) -> ApiResult<Vec<Value>> {
        let kinds = self.store.account_types().await?;
        kinds.into_iter().map(published).collect()
    }

    pub async fn get_type(&self, revision: &str) -> ApiResult<Value> {
        published(self.account_type(revision).await?)
    }

    pub async fn preview_opening(&self, revision: &str, inputs: Value) -> ApiResult<Value> {
        let kind = self.account_type(revision).await?;
        if let Some(currency) = inputs.get("currency")
            && !currency.as_str().is_some_and(currencies::is_supported)
        {
            return Err(ApiError::new(
                StatusCode::UNPROCESSABLE_ENTITY,
                "invalid_currency",
                "Select a supported ISO currency code.",
            ));
        }
        let view = on_type("open_account", &kind, json!({ "inputs": inputs })).map_err(rejected)?;
        let id = self.store_opening(&kind, view.clone()).await?;
        Ok(json!({ "id": id, "snapshot": without(view, &["state"]) }))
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
            "product": published(kind)?,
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
        let arguments = json!({ "state": account.state, "action": action });
        let view = on_type("preview_account", &kind, arguments).map_err(rejected)?;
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
