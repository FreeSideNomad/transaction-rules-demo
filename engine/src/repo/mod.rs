use async_trait::async_trait;
use serde_json::Value;

#[derive(Debug, Clone, PartialEq)]
pub struct AccountTypeRecord {
    pub revision: String,
    pub configuration: Value,
    pub descriptor: Value,
    pub presentation: Option<Value>,
    pub lineage: String,
    pub number: i64,
    pub base_revision: Option<String>,
    pub note: Option<String>,
}
#[derive(Debug, Clone)]
pub struct NewAccountType {
    pub revision: Option<String>,
    pub configuration: Value,
    pub descriptor: Value,
    pub presentation: Option<Value>,
    pub lineage: String,
    pub base_revision: Option<String>,
    pub note: Option<String>,
}
#[derive(Debug, Clone, PartialEq)]
pub struct AccountRecord {
    pub id: String,
    pub label: String,
    pub revision: i64,
    pub product_revision: String,
    pub state: String,
    pub summary: Value,
}
#[derive(Debug, Clone, Copy)]
pub struct Page {
    pub offset: u64,
    pub limit: u64,
}
#[derive(Debug, Clone, PartialEq)]
pub struct Paged<T> {
    pub items: Vec<T>,
    pub offset: u64,
    pub total: u64,
}
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum PreviewKind {
    Opening,
    Action,
}
#[derive(Debug, Clone)]
pub struct NewPreview {
    pub kind: PreviewKind,
    pub account_id: Option<String>,
    pub base_revision: Option<i64>,
    pub product_revision: String,
    pub view: Value, // full engine view, including "state"
}
#[derive(Debug, Clone)]
pub enum Commit {
    Opening {
        label: String,
        account_id: Option<String>,
    },
    Action {
        account_id: String,
        revision: i64,
    },
}
#[derive(Debug, Clone, PartialEq)]
pub struct Committed {
    pub account: AccountRecord,
    pub view: Value,
}
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Missing {
    AccountType,
    Account,
    Preview,
}
#[derive(Debug, PartialEq)]
pub enum RepoError {
    NotFound(Missing),
    Conflict,
    Stale,
    Storage(String),
}
pub type RepoResult<T> = Result<T, RepoError>;

#[async_trait]
pub trait AccountTypes: Send + Sync {
    async fn insert_account_type(&self, new: NewAccountType) -> RepoResult<AccountTypeRecord>;
    async fn account_type(&self, revision: &str) -> RepoResult<Option<AccountTypeRecord>>;
    async fn account_types(&self) -> RepoResult<Vec<AccountTypeRecord>>; // insertion order
    /// Sets the document only when the stored column is NULL. Returns whether a row changed.
    async fn backfill_presentation(&self, revision: &str, presentation: Value) -> RepoResult<bool>;
    /// Gives rows written before lineages existed their lineage (`configuration.name`)
    /// and number, in publish order. Returns how many rows changed.
    async fn backfill_lineage(&self) -> RepoResult<u64>;
    /// The revision with the highest number in a lineage.
    async fn latest_in_lineage(&self, lineage: &str) -> RepoResult<Option<AccountTypeRecord>>;
}
#[async_trait]
pub trait Accounts: Send + Sync {
    async fn account(&self, id: &str) -> RepoResult<Option<AccountRecord>>;
    async fn accounts(&self) -> RepoResult<Vec<AccountRecord>>; // insertion order
    async fn postings(&self, id: &str, page: Page) -> RepoResult<Paged<Value>>;
    async fn operations(&self, id: &str) -> RepoResult<Vec<Value>>;
}
#[async_trait]
pub trait Previews: Send + Sync {
    async fn store_preview(&self, new: NewPreview) -> RepoResult<String>;
    async fn commit_preview(&self, id: &str, commit: Commit) -> RepoResult<Committed>;
}
#[async_trait]
pub trait Workspace: Send + Sync {
    async fn is_seeded(&self) -> RepoResult<bool>;
    async fn mark_seeded(&self) -> RepoResult<()>;
    async fn reset(&self) -> RepoResult<()>;
}
pub trait Store: AccountTypes + Accounts + Previews + Workspace {}
impl<T: AccountTypes + Accounts + Previews + Workspace> Store for T {}

/// Fields of a view that are not stored in the account summary.
pub fn summary_of(view: &Value) -> Value {
    let mut summary = view.clone();
    if let Some(map) = summary.as_object_mut() {
        for key in ["state", "postings", "operations", "projection"] {
            map.remove(key);
        }
    }
    summary
}
#[cfg(test)]
pub mod contract;
pub mod sqlite;
