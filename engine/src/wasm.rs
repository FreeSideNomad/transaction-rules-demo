//! The browser entry points: the dedicated worker calls `start` once, then
//! `handle` for each request, one at a time.

use crate::repo::sqlite::SqliteStore;
use crate::router::router;
use crate::service::Service;
use axum::Router;
use axum::body::{Body, to_bytes};
use serde::{Deserialize, Serialize};
use sqlite_wasm_rs::WasmOsCallback;
use sqlite_wasm_vfs::sahpool::{OpfsSAHPoolCfg, install};
use std::cell::RefCell;
use std::sync::Arc;
use tower::ServiceExt;
use wasm_bindgen::prelude::*;

const DATABASE: &str = "transaction-rules-workspace.sqlite3";
/// The seeded workspace as end-to-end tests saved it, beside the workspace in OPFS.
const SNAPSHOT: &str = "transaction-rules-snapshot.sqlite3";

thread_local! {
    static ROUTER: RefCell<Option<Router>> = const { RefCell::new(None) };
    static STORE: RefCell<Option<Arc<SqliteStore>>> = const { RefCell::new(None) };
}

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = console, js_name = error)]
    fn console_error(message: &str);
}

#[derive(Deserialize)]
struct WorkerRequest {
    method: String,
    path: String,
    headers: Vec<(String, String)>,
    body: Option<String>,
}

#[derive(Serialize)]
struct WorkerResponse {
    status: u16,
    headers: Vec<(String, String)>,
    body: String,
}

fn failure(error: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&error.to_string())
}

/// Opens the workspace in OPFS and seeds it when it is new. The caller holds
/// the workspace lock.
#[wasm_bindgen]
pub async fn start() -> Result<(), JsValue> {
    // A panic aborts the instance; log its message before the trap.
    std::panic::set_hook(Box::new(|info| console_error(&info.to_string())));
    install::<WasmOsCallback>(&OpfsSAHPoolCfg::default(), true)
        .await
        .map_err(|error| failure(format!("Could not open browser storage (OPFS): {error}")))?;
    let store = SqliteStore::open(DATABASE)
        .map_err(|error| failure(format!("Could not open the workspace database: {error:?}")))?;
    let store = Arc::new(store);
    STORE.with(|cell| *cell.borrow_mut() = Some(store.clone()));
    let service = Arc::new(Service::new(store));
    service.ensure_seeded().await.map_err(|error| {
        failure(format!(
            "Could not seed the workspace: {} ({})",
            error.detail, error.code
        ))
    })?;
    ROUTER.with(|cell| *cell.borrow_mut() = Some(router(service)));
    Ok(())
}

fn started_store() -> Result<Arc<SqliteStore>, JsValue> {
    STORE
        .with(|cell| cell.borrow().clone())
        .ok_or_else(|| failure("The workspace is not started."))
}

/// Saves the whole workspace as the snapshot. The worker offers this only to end-to-end
/// test builds, which snapshot the seeded workspace once per browser and restore it before
/// each test instead of seeding again.
#[wasm_bindgen]
pub fn snapshot() -> Result<(), JsValue> {
    started_store()?
        .save_snapshot(SNAPSHOT)
        .map_err(|error| failure(format!("Could not save the snapshot: {error:?}")))
}

/// Replaces the whole workspace with the snapshot when it was written since the snapshot, and answers
/// whether it did. Test builds only, as `snapshot`.
#[wasm_bindgen]
pub fn restore() -> Result<bool, JsValue> {
    started_store()?
        .restore_snapshot_if_changed(SNAPSHOT)
        .map_err(|error| failure(format!("Could not restore the snapshot: {error:?}")))
}

/// Marks the workspace as written since its snapshot before a request that may write. Test builds only.
#[wasm_bindgen]
pub fn mark_changed() -> Result<(), JsValue> {
    started_store()?
        .mark_changed()
        .map_err(|error| failure(format!("Could not mark the workspace as changed: {error:?}")))
}

/// Marks the workspace as written since its snapshot if a request wrote to it. Test builds call it after
/// every request, so that `restore` can skip a workspace no test changed.
#[wasm_bindgen]
pub fn note_changes() -> Result<(), JsValue> {
    started_store()?
        .note_changes()
        .map_err(|error| failure(format!("Could not mark the workspace as changed: {error:?}")))
}

/// Routes one request, as JSON `{method, path, headers, body}`, and answers
/// `{status, headers, body}`. `path` starts with `/api/v1/` and keeps its query.
#[wasm_bindgen]
pub async fn handle(request: String) -> Result<String, JsValue> {
    let request: WorkerRequest = serde_json::from_str(&request).map_err(failure)?;
    let app = ROUTER
        .with(|cell| cell.borrow().clone())
        .ok_or_else(|| failure("The workspace is not started."))?;
    let mut builder = http::Request::builder()
        .method(request.method.as_str())
        .uri(request.path.as_str());
    for (name, value) in &request.headers {
        builder = builder.header(name.as_str(), value.as_str());
    }
    let http_request = builder
        .body(Body::from(request.body.unwrap_or_default()))
        .map_err(failure)?;
    let response = app.oneshot(http_request).await.map_err(failure)?;
    let status = response.status().as_u16();
    let headers = response
        .headers()
        .iter()
        .filter_map(|(name, value)| Some((name.to_string(), value.to_str().ok()?.to_owned())))
        .collect();
    let bytes = to_bytes(response.into_body(), usize::MAX)
        .await
        .map_err(failure)?;
    let body = String::from_utf8(bytes.to_vec()).map_err(failure)?;
    serde_json::to_string(&WorkerResponse {
        status,
        headers,
        body,
    })
    .map_err(failure)
}
