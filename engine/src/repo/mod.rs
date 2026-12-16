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
    /// Calendar revision ids, in configuration order.
    pub calendar_bindings: Vec<String>,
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
    /// The calendars of the configuration, in order.
    pub calendars: Vec<CalendarRef>,
}
#[derive(Debug, Clone, PartialEq)]
pub struct CalendarRecord {
    pub revision: String,
    pub lineage: String,
    pub number: i64,
    pub base_revision: Option<String>,
    pub body: Value,
}
#[derive(Debug, Clone)]
pub struct NewCalendar {
    pub lineage: String,
    pub base_revision: Option<String>,
    pub body: Value,
}
/// How an Account Type revision names one of its calendars.
#[derive(Debug, Clone)]
pub enum CalendarRef {
    Revision(String),
    Body(Value),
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
    Calendar,
}
#[derive(Debug, PartialEq)]
pub enum RepoError {
    NotFound(Missing),
    Conflict,
    Stale,
    Storage(String),
    /// A workspace dump that cannot be loaded.
    Invalid(String),
}
pub type RepoResult<T> = Result<T, RepoError>;

#[async_trait]
pub trait AccountTypes: Send + Sync {
    async fn insert_account_type(&self, new: NewAccountType) -> RepoResult<AccountTypeRecord>;
    async fn account_type(&self, revision: &str) -> RepoResult<Option<AccountTypeRecord>>;
    async fn account_types(&self) -> RepoResult<Vec<AccountTypeRecord>>; // insertion order
    /// Stores `presentation` on a revision whose stored configuration, ignoring its
    /// `calendars` (bundled calendars change by new calendar revisions), equals
    /// `configuration` (as JSON values) and whose stored document is missing or
    /// different. A revision with another configuration, or none, is left alone.
    /// Returns whether a row changed.
    async fn refresh_presentation(
        &self,
        revision: &str,
        configuration: &Value,
        presentation: Value,
    ) -> RepoResult<bool>;
    /// Gives rows written before lineages existed their lineage (`configuration.name`)
    /// and number, in publish order. Returns how many rows changed.
    async fn backfill_lineage(&self) -> RepoResult<u64>;
    /// The revision with the highest number in a lineage.
    async fn latest_in_lineage(&self, lineage: &str) -> RepoResult<Option<AccountTypeRecord>>;
}
#[async_trait]
pub trait Calendars: Send + Sync {
    async fn insert_calendar(&self, new: NewCalendar) -> RepoResult<CalendarRecord>;
    async fn calendar(&self, revision: &str) -> RepoResult<Option<CalendarRecord>>;
    async fn calendars(&self) -> RepoResult<Vec<CalendarRecord>>; // publish order
    /// The revision id of a calendar revision in `body["name"]`'s lineage whose body equals
    /// `body`; stores one, based on the lineage's latest, when there is none.
    async fn ensure_calendar(&self, body: Value) -> RepoResult<String>;
    /// Binds the calendars of rows whose bindings are NULL, from `configuration.calendars`.
    /// `normalise` turns a stored body into its normalised form; bodies it rejects are not bound.
    async fn backfill_calendar_bindings(
        &self,
        normalise: &(dyn for<'a> Fn(&'a Value) -> Option<Value> + Sync),
    ) -> RepoResult<u64>;
}
#[async_trait]
pub trait Accounts: Send + Sync {
    async fn account(&self, id: &str) -> RepoResult<Option<AccountRecord>>;
    async fn accounts(&self) -> RepoResult<Vec<AccountRecord>>; // insertion order
    async fn postings(&self, id: &str, page: Page) -> RepoResult<Paged<Value>>;
    async fn operations(&self, id: &str) -> RepoResult<Vec<Value>>;
    /// Removes an account and everything stored under it, when it is still at `revision`.
    async fn delete_account(&self, id: &str, revision: i64) -> RepoResult<()>;
}
#[async_trait]
pub trait Previews: Send + Sync {
    async fn store_preview(&self, new: NewPreview) -> RepoResult<String>;
    async fn commit_preview(&self, id: &str, commit: Commit) -> RepoResult<Committed>;
}
/// The generation of the seeded demo data, stored as the `seeded` marker. Bump it when
/// stored data from the previous release can no longer be read: a workspace marked with
/// an older generation reads as not seeded and starts clean on the new demo data.
pub(crate) const SEED_GENERATION: &str = "2";

#[async_trait]
pub trait Workspace: Send + Sync {
    async fn is_seeded(&self) -> RepoResult<bool>;
    async fn mark_seeded(&self) -> RepoResult<()>;
    async fn reset(&self) -> RepoResult<()>;
    async fn export_workspace(&self) -> RepoResult<WorkspaceDump>;
    /// Replaces every exported table and clears previews, atomically.
    async fn import_workspace(&self, dump: WorkspaceDump) -> RepoResult<()>;
}
/// Rows of the persistent tables, by table name, in insert order.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct WorkspaceDump {
    pub schema: i64,
    /// Each value is an array of row objects.
    pub tables: serde_json::Map<String, Value>,
}
pub trait Store: AccountTypes + Accounts + Previews + Workspace + Calendars {}
impl<T: AccountTypes + Accounts + Previews + Workspace + Calendars> Store for T {}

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
