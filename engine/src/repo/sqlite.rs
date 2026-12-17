use super::*;
use async_trait::async_trait;
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde_json::json;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};

const MIGRATIONS: &[(i64, &str)] = &[
    (1, include_str!("../../migrations/0001_init.sql")),
    (
        2,
        include_str!("../../migrations/0002_account_type_presentation.sql"),
    ),
    (
        3,
        include_str!("../../migrations/0003_account_type_lineage.sql"),
    ),
    (
        4,
        include_str!("../../migrations/0004_calendar_revisions.sql"),
    ),
];
const NEW_ID: &str = "lower(hex(randomblob(16)))";
/// Each preview holds a full journal, so only the newest few unapplied ones are kept.
const UNAPPLIED_PREVIEWS_KEPT: i64 = 8;

/// Applies each migration that `schema_migrations` does not record yet, in its own transaction.
fn migrate(db: &Connection, migrations: &[(i64, &str)]) -> RepoResult<()> {
    db.execute_batch("PRAGMA foreign_keys = ON; CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY);").map_err(storage)?;
    for (version, sql) in migrations {
        let applied: bool = db
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version = ?1)",
                [version],
                |r| r.get(0),
            )
            .map_err(storage)?;
        if !applied {
            let tx = db.unchecked_transaction().map_err(storage)?;
            tx.execute_batch(sql).map_err(storage)?;
            tx.execute(
                "INSERT INTO schema_migrations (version) VALUES (?1)",
                [version],
            )
            .map_err(storage)?;
            tx.commit().map_err(storage)?;
        }
    }
    Ok(())
}

pub struct SqliteStore {
    db: Mutex<Connection>,
    /// This connection's change count when the workspace last matched its snapshot (see `note_changes`).
    clean_at: AtomicU64,
}

/// End-to-end test builds mark a workspace written since its snapshot with this table, so that the
/// next page restores only a workspace that needs it.
const CHANGED: &str = "e2e_changed_since_snapshot";

/// Copies every page of `source` over `target` in one step.
fn backup(source: &Connection, target: &mut Connection) -> RepoResult<()> {
    rusqlite::backup::Backup::new(source, target)
        .and_then(|backup| backup.run_to_completion(i32::MAX, std::time::Duration::ZERO, None))
        .map_err(storage)
}

fn storage(error: impl std::fmt::Display) -> RepoError {
    RepoError::Storage(error.to_string())
}
fn json_text(value: &Value) -> String {
    value.to_string()
}
fn parse(text: String) -> RepoResult<Value> {
    serde_json::from_str(&text).map_err(storage)
}

impl SqliteStore {
    pub fn open(path: &str) -> RepoResult<Self> {
        Self::init(Connection::open(path).map_err(storage)?)
    }
    /// The database itself, for tests that look or reach behind the repository.
    #[cfg(test)]
    pub(crate) fn connection(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.db.lock().unwrap()
    }

    pub fn in_memory() -> RepoResult<Self> {
        Self::init(Connection::open_in_memory().map_err(storage)?)
    }

    /// A private in-memory copy of this database, made with SQLite's backup API.
    #[cfg(all(test, not(target_family = "wasm")))]
    pub fn copy(&self) -> RepoResult<Self> {
        let source = self.db.lock().map_err(storage)?;
        let mut copy = Connection::open_in_memory().map_err(storage)?;
        backup(&source, &mut copy)?;
        Ok(Self { db: Mutex::new(copy), clean_at: AtomicU64::new(0) })
    }

    /// Copies the whole database into the database at `path` (created if missing), with
    /// SQLite's backup API. End-to-end tests snapshot the seeded workspace once per browser.
    pub fn save_snapshot(&self, path: &str) -> RepoResult<()> {
        let source = self.db.lock().map_err(storage)?;
        source.execute_batch(&format!("DROP TABLE IF EXISTS {CHANGED}")).map_err(storage)?;
        let mut target = Connection::open(path).map_err(storage)?;
        backup(&source, &mut target)?;
        self.clean_at.store(source.total_changes(), Ordering::SeqCst);
        Ok(())
    }

    /// Marks the workspace as written since its snapshot once this connection has written to it since
    /// the snapshot was saved or restored. Test builds call it after every request.
    pub fn note_changes(&self) -> RepoResult<()> {
        let db = self.db.lock().map_err(storage)?;
        if db.total_changes() <= self.clean_at.load(Ordering::SeqCst) {
            return Ok(());
        }
        db.execute_batch(&format!("CREATE TABLE IF NOT EXISTS {CHANGED} (written INTEGER)")).map_err(storage)?;
        self.clean_at.store(u64::MAX, Ordering::SeqCst);
        Ok(())
    }

    /// Marks the workspace as written since its snapshot before a request that may write runs, so that a page closed
    /// while the write is in flight cannot leave a changed workspace unmarked.
    pub fn mark_changed(&self) -> RepoResult<()> {
        let db = self.db.lock().map_err(storage)?;
        db.execute_batch(&format!("CREATE TABLE IF NOT EXISTS {CHANGED} (written INTEGER)")).map_err(storage)?;
        self.clean_at.store(u64::MAX, Ordering::SeqCst);
        Ok(())
    }

    /// Whether the workspace was marked as written since its snapshot.
    pub fn changed_since_snapshot(&self) -> RepoResult<bool> {
        let db = self.db.lock().map_err(storage)?;
        db.query_row("SELECT 1 FROM sqlite_schema WHERE name = ?1", [CHANGED], |_| Ok(()))
            .optional()
            .map(|found| found.is_some())
            .map_err(storage)
    }

    /// Restores the snapshot when the workspace was written since it, and answers whether it did.
    pub fn restore_snapshot_if_changed(&self, path: &str) -> RepoResult<bool> {
        let changed = self.changed_since_snapshot()?;
        if changed {
            self.restore_snapshot(path)?;
        } else {
            let db = self.db.lock().map_err(storage)?;
            self.clean_at.store(db.total_changes(), Ordering::SeqCst);
        }
        Ok(changed)
    }

    /// Replaces the whole database with the one at `path`, as `save_snapshot` wrote it. Fails,
    /// changing nothing, when there is no snapshot.
    pub fn restore_snapshot(&self, path: &str) -> RepoResult<()> {
        let source = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(storage)?;
        let mut target = self.db.lock().map_err(storage)?;
        // A test build restores between pages, not against a power cut: syncing every page only slows the copy. The
        // rollback journal stays, so a page closed mid-restore leaves the workspace as it was, not half copied.
        let synchronous: i64 = target.query_row("PRAGMA synchronous", [], |row| row.get(0)).map_err(storage)?;
        target.execute_batch("PRAGMA synchronous = OFF").map_err(storage)?;
        let restored = backup(&source, &mut target);
        let reset = target.execute_batch(&format!("PRAGMA synchronous = {synchronous}")).map_err(storage);
        restored.and(reset)?;
        self.clean_at.store(target.total_changes(), Ordering::SeqCst);
        Ok(())
    }

    fn init(db: Connection) -> RepoResult<Self> {
        migrate(&db, MIGRATIONS)?;
        Ok(Self { db: Mutex::new(db), clean_at: AtomicU64::new(0) })
    }

    fn with<T>(&self, work: impl FnOnce(&mut Connection) -> RepoResult<T>) -> RepoResult<T> {
        let mut db = self.db.lock().map_err(storage)?;
        work(&mut db)
    }
}

const ACCOUNT_TYPES: &str = "SELECT revision, configuration, descriptor, presentation, COALESCE(lineage, ''), COALESCE(number, 0), base_revision, note, COALESCE(calendar_bindings, '[]') FROM account_types";

type AccountTypeRow = (
    String,
    String,
    String,
    Option<String>,
    String,
    i64,
    Option<String>,
    Option<String>,
    String,
);

fn account_type_row(row: &rusqlite::Row) -> rusqlite::Result<AccountTypeRow> {
    Ok((
        row.get(0)?,
        row.get(1)?,
        row.get(2)?,
        row.get(3)?,
        row.get(4)?,
        row.get(5)?,
        row.get(6)?,
        row.get(7)?,
        row.get(8)?,
    ))
}
fn to_account_type(
    (
        revision,
        configuration,
        descriptor,
        presentation,
        lineage,
        number,
        base_revision,
        note,
        bindings,
    ): AccountTypeRow,
) -> RepoResult<AccountTypeRecord> {
    Ok(AccountTypeRecord {
        revision,
        configuration: parse(configuration)?,
        descriptor: parse(descriptor)?,
        presentation: presentation.map(parse).transpose()?,
        lineage,
        number,
        base_revision,
        note,
        calendar_bindings: serde_json::from_str(&bindings).map_err(storage)?,
    })
}

#[async_trait]
impl AccountTypes for SqliteStore {
    async fn insert_account_type(&self, new: NewAccountType) -> RepoResult<AccountTypeRecord> {
        self.with(|db| {
            let tx = db
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(storage)?;
            let revision: String = match new.revision {
                Some(revision) => revision,
                None => tx
                    .query_row(&format!("SELECT {NEW_ID}"), [], |r| r.get(0))
                    .map_err(storage)?,
            };
            let (number, created_seq) =
                next_revision(&tx, "account_types", &new.lineage, new.base_revision.as_deref())?;
            let calendar_bindings = new
                .calendars
                .iter()
                .map(|calendar| resolve_calendar(&tx, calendar))
                .collect::<RepoResult<Vec<String>>>()?;
            let inserted = tx
                .execute(
                    "INSERT INTO account_types (revision, configuration, descriptor, presentation, lineage, number, base_revision, note, calendar_bindings, created_seq)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                 ON CONFLICT (revision) DO NOTHING",
                    params![
                        revision,
                        json_text(&new.configuration),
                        json_text(&new.descriptor),
                        new.presentation.as_ref().map(json_text),
                        new.lineage,
                        number,
                        new.base_revision,
                        new.note,
                        json_text(&json!(calendar_bindings)),
                        created_seq
                    ],
                )
                .map_err(storage)?;
            if inserted == 0 {
                return Err(RepoError::Conflict);
            }
            tx.commit().map_err(storage)?;
            Ok(AccountTypeRecord {
                revision,
                configuration: new.configuration,
                descriptor: new.descriptor,
                presentation: new.presentation,
                lineage: new.lineage,
                number,
                base_revision: new.base_revision,
                note: new.note,
                calendar_bindings,
            })
        })
    }
    async fn latest_in_lineage(&self, lineage: &str) -> RepoResult<Option<AccountTypeRecord>> {
        self.with(|db| {
            db.query_row(
                &format!("{ACCOUNT_TYPES} WHERE lineage = ?1 ORDER BY number DESC LIMIT 1"),
                [lineage],
                account_type_row,
            )
            .optional()
            .map_err(storage)?
            .map(to_account_type)
            .transpose()
        })
    }
    async fn backfill_lineage(&self) -> RepoResult<u64> {
        self.with(|db| {
            let tx = db
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(storage)?;
            let pending: Vec<(String, String)> = {
                let mut statement = tx
                    .prepare(
                        "SELECT revision, configuration FROM account_types
                         WHERE lineage IS NULL ORDER BY created_seq",
                    )
                    .map_err(storage)?;
                let rows = statement
                    .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
                    .map_err(storage)?;
                rows.collect::<Result<_, _>>().map_err(storage)?
            };
            let mut changed = 0;
            for (revision, configuration) in pending {
                let name = parse(configuration)?["name"]
                    .as_str()
                    .unwrap_or("")
                    .to_owned();
                let number: i64 = tx
                    .query_row(
                        "SELECT COALESCE(MAX(number), 0) + 1 FROM account_types WHERE lineage = ?1",
                        [&name],
                        |r| r.get(0),
                    )
                    .map_err(storage)?;
                changed += tx
                    .execute(
                        "UPDATE account_types SET lineage = ?1, number = ?2
                         WHERE revision = ?3 AND lineage IS NULL",
                        params![name, number, revision],
                    )
                    .map_err(storage)? as u64;
            }
            tx.commit().map_err(storage)?;
            Ok(changed)
        })
    }
    async fn account_type(&self, revision: &str) -> RepoResult<Option<AccountTypeRecord>> {
        self.with(|db| {
            db.query_row(
                &format!("{ACCOUNT_TYPES} WHERE revision = ?1"),
                [revision],
                account_type_row,
            )
            .optional()
            .map_err(storage)?
            .map(to_account_type)
            .transpose()
        })
    }
    async fn account_types(&self) -> RepoResult<Vec<AccountTypeRecord>> {
        self.with(|db| {
            let mut statement = db
                .prepare(&format!("{ACCOUNT_TYPES} ORDER BY created_seq"))
                .map_err(storage)?;
            let rows = statement.query_map([], account_type_row).map_err(storage)?;
            rows.map(|row| to_account_type(row.map_err(storage)?))
                .collect()
        })
    }
    async fn refresh_presentation(
        &self,
        revision: &str,
        configuration: &Value,
        presentation: Value,
    ) -> RepoResult<bool> {
        self.with(|db| {
            let tx = db
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(storage)?;
            let stored: Option<(String, Option<String>)> = tx
                .query_row(
                    "SELECT configuration, presentation FROM account_types WHERE revision = ?1",
                    params![revision],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()
                .map_err(storage)?;
            let Some((stored_configuration, stored_presentation)) = stored else {
                return Ok(false);
            };
            if without_calendars(parse(stored_configuration)?)
                != without_calendars(configuration.clone())
            {
                return Ok(false);
            }
            if let Some(text) = stored_presentation
                && parse(text)? == presentation
            {
                return Ok(false);
            }
            tx.execute(
                "UPDATE account_types SET presentation = ?1 WHERE revision = ?2",
                params![json_text(&presentation), revision],
            )
            .map_err(storage)?;
            tx.commit().map_err(storage)?;
            Ok(true)
        })
    }
}

const CALENDARS: &str =
    "SELECT revision, lineage, number, base_revision, body FROM calendar_revisions";

fn calendar_row(
    row: &rusqlite::Row,
) -> rusqlite::Result<(String, String, i64, Option<String>, String)> {
    Ok((
        row.get(0)?,
        row.get(1)?,
        row.get(2)?,
        row.get(3)?,
        row.get(4)?,
    ))
}
fn to_calendar(
    (revision, lineage, number, base_revision, body): (String, String, i64, Option<String>, String),
) -> RepoResult<CalendarRecord> {
    Ok(CalendarRecord {
        revision,
        lineage,
        number,
        base_revision,
        body: parse(body)?,
    })
}

/// Numbers and stores a calendar revision inside the caller's transaction.
fn insert_calendar_in(db: &Connection, new: NewCalendar) -> RepoResult<CalendarRecord> {
    let revision = new_id(db)?;
    let (number, created_seq) = next_revision(
        db,
        "calendar_revisions",
        &new.lineage,
        new.base_revision.as_deref(),
    )?;
    db.execute(
        "INSERT INTO calendar_revisions (revision, lineage, number, base_revision, body, created_seq)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            revision,
            new.lineage,
            number,
            new.base_revision,
            json_text(&new.body),
            created_seq
        ],
    )
    .map_err(storage)?;
    Ok(CalendarRecord {
        revision,
        lineage: new.lineage,
        number,
        base_revision: new.base_revision,
        body: new.body,
    })
}

fn without_calendars(mut value: Value) -> Value {
    if let Some(object) = value.as_object_mut() {
        object.remove("calendars");
    }
    value
}

/// The revision id a reference names, storing a new calendar revision when the body is new.
fn resolve_calendar(db: &Connection, calendar: &CalendarRef) -> RepoResult<String> {
    match calendar {
        CalendarRef::Revision(id) => db
            .query_row(
                "SELECT revision FROM calendar_revisions WHERE revision = ?1",
                [id],
                |r| r.get(0),
            )
            .optional()
            .map_err(storage)?
            .ok_or(RepoError::NotFound(Missing::Calendar)),
        CalendarRef::Body(body) => {
            let lineage = body["name"]
                .as_str()
                .ok_or_else(|| storage("calendar without a name"))?;
            let existing: Vec<CalendarRecord> = {
                let mut statement = db
                    .prepare(&format!(
                        "{CALENDARS} WHERE lineage = ?1 ORDER BY number DESC"
                    ))
                    .map_err(storage)?;
                let rows = statement
                    .query_map([lineage], calendar_row)
                    .map_err(storage)?;
                rows.map(|row| to_calendar(row.map_err(storage)?))
                    .collect::<RepoResult<_>>()?
            };
            if let Some(same) = existing.iter().find(|record| record.body == *body) {
                return Ok(same.revision.clone());
            }
            let latest = existing.first().map(|record| record.revision.clone());
            Ok(insert_calendar_in(
                db,
                NewCalendar {
                    lineage: lineage.to_owned(),
                    base_revision: latest,
                    body: body.clone(),
                },
            )?
            .revision)
        }
    }
}

#[async_trait]
impl Calendars for SqliteStore {
    async fn insert_calendar(&self, new: NewCalendar) -> RepoResult<CalendarRecord> {
        self.with(|db| {
            let tx = db
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(storage)?;
            let record = insert_calendar_in(&tx, new)?;
            tx.commit().map_err(storage)?;
            Ok(record)
        })
    }
    async fn ensure_calendar(&self, body: Value) -> RepoResult<String> {
        self.with(|db| {
            let tx = db
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(storage)?;
            let revision = resolve_calendar(&tx, &CalendarRef::Body(body))?;
            tx.commit().map_err(storage)?;
            Ok(revision)
        })
    }
    async fn calendar(&self, revision: &str) -> RepoResult<Option<CalendarRecord>> {
        self.with(|db| {
            db.query_row(
                &format!("{CALENDARS} WHERE revision = ?1"),
                [revision],
                calendar_row,
            )
            .optional()
            .map_err(storage)?
            .map(to_calendar)
            .transpose()
        })
    }
    async fn calendars(&self) -> RepoResult<Vec<CalendarRecord>> {
        self.with(|db| {
            let mut statement = db
                .prepare(&format!("{CALENDARS} ORDER BY created_seq"))
                .map_err(storage)?;
            let rows = statement.query_map([], calendar_row).map_err(storage)?;
            rows.map(|row| to_calendar(row.map_err(storage)?)).collect()
        })
    }
    async fn backfill_calendar_bindings(
        &self,
        normalise: &(dyn for<'a> Fn(&'a Value) -> Option<Value> + Sync),
    ) -> RepoResult<u64> {
        self.with(|db| {
            let tx = db
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(storage)?;
            let pending: Vec<(String, String)> = {
                let mut statement = tx
                    .prepare(
                        "SELECT revision, configuration FROM account_types
                         WHERE calendar_bindings IS NULL ORDER BY created_seq",
                    )
                    .map_err(storage)?;
                let rows = statement
                    .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
                    .map_err(storage)?;
                rows.collect::<Result<_, _>>().map_err(storage)?
            };
            let mut changed = 0;
            for (revision, configuration) in pending {
                let configuration = parse(configuration)?;
                let mut bindings = Vec::new();
                // Bodies the normaliser rejects are skipped, so the bindings can be
                // fewer than `configuration.calendars`.
                for body in configuration["calendars"].as_array().into_iter().flatten() {
                    if let Some(body) = normalise(body) {
                        bindings.push(resolve_calendar(&tx, &CalendarRef::Body(body))?);
                    }
                }
                changed += tx
                    .execute(
                        "UPDATE account_types SET calendar_bindings = ?1
                         WHERE revision = ?2 AND calendar_bindings IS NULL",
                        params![json_text(&json!(bindings)), revision],
                    )
                    .map_err(storage)? as u64;
            }
            tx.commit().map_err(storage)?;
            Ok(changed)
        })
    }
}

#[async_trait]
impl Workspace for SqliteStore {
    async fn is_seeded(&self) -> RepoResult<bool> {
        self.with(|db| {
            db.query_row(
                "SELECT EXISTS(SELECT 1 FROM workspace WHERE name = 'seeded' AND value = ?1)",
                [super::SEED_GENERATION],
                |r| r.get(0),
            )
            .map_err(storage)
        })
    }
    async fn mark_seeded(&self) -> RepoResult<()> {
        self.with(|db| {
            db.execute(
                "INSERT INTO workspace (name, value) VALUES ('seeded', ?1)
                 ON CONFLICT (name) DO UPDATE SET value = excluded.value",
                [super::SEED_GENERATION],
            )
            .map(|_| ())
            .map_err(storage)
        })
    }
    async fn reset(&self) -> RepoResult<()> {
        self.with(|db| {
            // Dropping the transaction on an early return rolls it back.
            let tx = db
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(storage)?;
            tx.execute_batch(
                "DELETE FROM previews; DELETE FROM operations; DELETE FROM postings;
                 DELETE FROM accounts; DELETE FROM account_types; DELETE FROM calendar_revisions; DELETE FROM workspace;",
            )
            .map_err(storage)?;
            tx.commit().map_err(storage)
        })
    }
    async fn export_workspace(&self) -> RepoResult<WorkspaceDump> {
        self.with(|db| {
            let tx = db.transaction().map_err(storage)?;
            let schema = current_schema(&tx)?;
            let mut tables = serde_json::Map::new();
            for table in EXPORTED {
                tables.insert(table.to_owned(), Value::Array(table_rows(&tx, table)?));
            }
            Ok(WorkspaceDump { schema, tables })
        })
    }
    async fn import_workspace(&self, dump: WorkspaceDump) -> RepoResult<()> {
        self.with(|db| {
            // Dropping the transaction on an early return rolls it back.
            let tx = db
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(storage)?;
            if dump.schema != current_schema(&tx)? {
                return Err(RepoError::Invalid(
                    "This workspace export was made by a different version of the demo.".into(),
                ));
            }
            if let Some(unknown) = dump.tables.keys().find(|k| !EXPORTED.contains(&k.as_str())) {
                return Err(RepoError::Invalid(format!("Unknown table {unknown}.")));
            }
            let mut loaded = Vec::new();
            for table in EXPORTED {
                let rows = dump
                    .tables
                    .get(table)
                    .and_then(Value::as_array)
                    .ok_or_else(|| {
                        RepoError::Invalid(format!("The export has no {table} rows."))
                    })?;
                loaded.push((table, rows));
            }
            tx.execute("DELETE FROM previews", []).map_err(storage)?;
            for table in EXPORTED.iter().rev() {
                tx.execute(&format!("DELETE FROM {table}"), [])
                    .map_err(storage)?;
            }
            for (table, rows) in loaded {
                insert_rows(&tx, table, rows)?;
            }
            tx.commit().map_err(storage)
        })
    }
}

/// The persistent tables, in insert order. Constants, never user input.
const EXPORTED: [&str; 6] = [
    "account_types",
    "calendar_revisions",
    "accounts",
    "postings",
    "operations",
    "workspace",
];

fn current_schema(db: &Connection) -> RepoResult<i64> {
    db.query_row("SELECT MAX(version) FROM schema_migrations", [], |r| {
        r.get(0)
    })
    .map_err(storage)
}

fn table_rows(db: &Connection, table: &str) -> RepoResult<Vec<Value>> {
    use rusqlite::types::ValueRef;
    let mut statement = db
        .prepare(&format!("SELECT * FROM {table} ORDER BY rowid"))
        .map_err(storage)?;
    let names: Vec<String> = statement
        .column_names()
        .into_iter()
        .map(str::to_owned)
        .collect();
    let mut rows = statement.query([]).map_err(storage)?;
    let mut out = Vec::new();
    while let Some(row) = rows.next().map_err(storage)? {
        let mut object = serde_json::Map::new();
        for (index, name) in names.iter().enumerate() {
            let value = match row.get_ref(index).map_err(storage)? {
                ValueRef::Null => Value::Null,
                ValueRef::Integer(n) => json!(n),
                ValueRef::Text(bytes) => Value::String(
                    String::from_utf8(bytes.to_vec())
                        .map_err(|e| RepoError::Invalid(e.to_string()))?,
                ),
                ValueRef::Real(_) | ValueRef::Blob(_) => {
                    return Err(RepoError::Invalid(format!(
                        "Column {name} of {table} holds a value the export cannot carry."
                    )));
                }
            };
            object.insert(name.clone(), value);
        }
        out.push(Value::Object(object));
    }
    Ok(out)
}

fn insert_rows(db: &Connection, table: &str, rows: &[Value]) -> RepoResult<()> {
    use rusqlite::types::Value as Sql;
    let mut known = Vec::new();
    let mut info = db
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(storage)?;
    let names = info
        .query_map([], |r| r.get::<_, String>(1))
        .map_err(storage)?;
    for name in names {
        known.push(name.map_err(storage)?);
    }
    for row in rows {
        let object = row
            .as_object()
            .ok_or_else(|| RepoError::Invalid(format!("A row of {table} is not an object.")))?;
        if object.is_empty() {
            return Err(RepoError::Invalid(format!("A row of {table} is empty.")));
        }
        let mut columns = Vec::new();
        let mut values = Vec::new();
        for (column, value) in object {
            if !known.contains(column) {
                return Err(RepoError::Invalid(format!(
                    "{table} has no column {column}."
                )));
            }
            values.push(match value {
                Value::Null => Sql::Null,
                Value::String(s) => Sql::Text(s.clone()),
                Value::Number(n) => Sql::Integer(n.as_i64().ok_or_else(|| {
                    RepoError::Invalid(format!("{column} of {table} is not an integer."))
                })?),
                _ => {
                    return Err(RepoError::Invalid(format!(
                        "{column} of {table} is not text, a number or null."
                    )));
                }
            });
            columns.push(column.as_str());
        }
        let marks = (1..=columns.len())
            .map(|i| format!("?{i}"))
            .collect::<Vec<_>>()
            .join(", ");
        db.execute(
            &format!(
                "INSERT INTO {table} ({}) VALUES ({marks})",
                columns.join(", ")
            ),
            rusqlite::params_from_iter(values),
        )
        .map_err(|e| RepoError::Invalid(e.to_string()))?;
    }
    Ok(())
}

/// Checks `base` is the latest revision of the lineage in `table` and returns
/// the number and creation sequence for the next one. `table` is a constant of
/// this module, never user input.
fn next_revision(
    db: &Connection,
    table: &'static str,
    lineage: &str,
    base: Option<&str>,
) -> RepoResult<(i64, i64)> {
    let latest: Option<String> = db
        .query_row(
            &format!(
                "SELECT revision FROM {table} WHERE lineage = ?1 ORDER BY number DESC LIMIT 1"
            ),
            [lineage],
            |r| r.get(0),
        )
        .optional()
        .map_err(storage)?;
    if let Some(base) = base
        && latest.as_deref() != Some(base)
    {
        return Err(RepoError::Stale);
    }
    let number = db
        .query_row(
            &format!("SELECT COALESCE(MAX(number), 0) + 1 FROM {table} WHERE lineage = ?1"),
            [lineage],
            |r| r.get(0),
        )
        .map_err(storage)?;
    let created_seq = db
        .query_row(
            &format!("SELECT COALESCE(MAX(created_seq), 0) + 1 FROM {table}"),
            [],
            |r| r.get(0),
        )
        .map_err(storage)?;
    Ok((number, created_seq))
}
fn new_id(db: &Connection) -> RepoResult<String> {
    db.query_row(&format!("SELECT {NEW_ID}"), [], |r| r.get(0))
        .map_err(storage)
}
fn text<'a>(value: &'a Value, key: &str) -> RepoResult<&'a str> {
    value[key]
        .as_str()
        .ok_or_else(|| storage(format!("view is missing `{key}`")))
}
/// Forecast views have no journal, so a missing array has no rows.
fn rows<'a>(view: &'a Value, key: &str) -> &'a [Value] {
    view[key].as_array().map_or(&[], Vec::as_slice)
}

const ACCOUNTS: &str = "SELECT id, label, revision, product_revision, state, summary FROM accounts";

fn account_row(row: &rusqlite::Row) -> rusqlite::Result<(AccountRecord, String)> {
    let record = AccountRecord {
        id: row.get(0)?,
        label: row.get(1)?,
        revision: row.get(2)?,
        product_revision: row.get(3)?,
        state: row.get(4)?,
        summary: Value::Null,
    };
    Ok((record, row.get(5)?))
}
fn to_account((record, summary): (AccountRecord, String)) -> RepoResult<AccountRecord> {
    Ok(AccountRecord {
        summary: parse(summary)?,
        ..record
    })
}
fn find_account(db: &Connection, id: &str) -> RepoResult<Option<AccountRecord>> {
    db.query_row(&format!("{ACCOUNTS} WHERE id = ?1"), [id], account_row)
        .optional()
        .map_err(storage)?
        .map(to_account)
        .transpose()
}
fn committed(db: &Connection, id: &str, view: Value) -> RepoResult<Committed> {
    let account = find_account(db, id)?.ok_or(RepoError::NotFound(Missing::Account))?;
    Ok(Committed { account, view })
}

const OPERATIONS: &str = "SELECT body FROM operations WHERE account_id = ?1 ORDER BY ordinal";

/// A replayed commit: the view is rebuilt from the account as stored now.
/// A projection is not stored, so it is not restored.
fn replayed(db: &Connection, id: &str) -> RepoResult<Committed> {
    let account = find_account(db, id)?.ok_or(RepoError::NotFound(Missing::Account))?;
    let mut view = account.summary.clone();
    view["state"] = Value::String(account.state.clone());
    // Only live views have a journal; a forecast view has neither array.
    if view["mode"] == "live" {
        view["postings"] = bodies(
            db,
            "SELECT body FROM postings WHERE account_id = ?1 ORDER BY ordinal",
            [id],
        )?
        .into();
        view["operations"] = bodies(db, OPERATIONS, [id])?.into();
    }
    Ok(Committed { account, view })
}

/// Replaces the account's postings and operations with those of the view.
fn write_journal(db: &Connection, account_id: &str, view: &Value) -> RepoResult<()> {
    for table in ["postings", "operations"] {
        db.execute(
            &format!("DELETE FROM {table} WHERE account_id = ?1"),
            [account_id],
        )
        .map_err(storage)?;
    }
    let mut insert = db
        .prepare(
            "INSERT INTO postings (account_id, ordinal, sequence, transaction_type, value_date, body)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        )
        .map_err(storage)?;
    for (ordinal, posting) in (0_i64..).zip(rows(view, "postings")) {
        insert
            .execute(params![
                account_id,
                ordinal,
                text(posting, "sequence")?,
                text(posting, "type")?,
                text(posting, "valueDate")?,
                json_text(posting)
            ])
            .map_err(storage)?;
    }
    let mut insert = db
        .prepare(
            "INSERT INTO operations (account_id, ordinal, kind, value_date, action_date, body)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        )
        .map_err(storage)?;
    for (ordinal, operation) in (0_i64..).zip(rows(view, "operations")) {
        insert
            .execute(params![
                account_id,
                ordinal,
                text(operation, "kind")?,
                text(operation, "valueDate")?,
                text(operation, "actionDate")?,
                json_text(operation)
            ])
            .map_err(storage)?;
    }
    Ok(())
}

fn bodies(db: &Connection, sql: &str, parameters: impl rusqlite::Params) -> RepoResult<Vec<Value>> {
    let mut statement = db.prepare(sql).map_err(storage)?;
    let rows = statement
        .query_map(parameters, |r| r.get::<_, String>(0))
        .map_err(storage)?;
    rows.map(|row| parse(row.map_err(storage)?)).collect()
}

#[async_trait]
impl Accounts for SqliteStore {
    async fn delete_account(&self, id: &str, revision: i64) -> RepoResult<()> {
        let id = id.to_owned();
        self.with(move |db| {
            // Dropping the transaction on an early return rolls it back.
            let tx = db
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(storage)?;
            let stored: Option<i64> = tx
                .query_row(
                    "SELECT revision FROM accounts WHERE id = ?1",
                    [&id],
                    |row| row.get(0),
                )
                .optional()
                .map_err(storage)?;
            match stored {
                None => return Err(RepoError::NotFound(Missing::Account)),
                Some(current) if current != revision => return Err(RepoError::Conflict),
                Some(_) => {}
            }
            // An applied opening preview names the account only in applied_account_id, which the cascade misses.
            tx.execute("DELETE FROM previews WHERE applied_account_id = ?1", [&id])
                .map_err(storage)?;
            // postings, operations and the account's action previews cascade (foreign_keys is ON).
            tx.execute("DELETE FROM accounts WHERE id = ?1", [&id])
                .map_err(storage)?;
            tx.commit().map_err(storage)
        })
    }
    async fn account(&self, id: &str) -> RepoResult<Option<AccountRecord>> {
        self.with(|db| find_account(db, id))
    }
    async fn accounts(&self) -> RepoResult<Vec<AccountRecord>> {
        self.with(|db| {
            let mut statement = db
                .prepare(&format!("{ACCOUNTS} ORDER BY created_seq"))
                .map_err(storage)?;
            let rows = statement.query_map([], account_row).map_err(storage)?;
            rows.map(|row| to_account(row.map_err(storage)?)).collect()
        })
    }
    async fn postings(&self, id: &str, page: Page) -> RepoResult<Paged<Value>> {
        self.with(|db| {
            if find_account(db, id)?.is_none() {
                return Err(RepoError::NotFound(Missing::Account));
            }
            let total: i64 = db
                .query_row(
                    "SELECT COUNT(*) FROM postings WHERE account_id = ?1",
                    [id],
                    |r| r.get(0),
                )
                .map_err(storage)?;
            // A negative LIMIT means "no limit" in SQLite, so clamp rather than wrap.
            let clamp = |n: u64| i64::try_from(n).unwrap_or(i64::MAX);
            let items = bodies(
                db,
                "SELECT body FROM postings WHERE account_id = ?1 ORDER BY ordinal LIMIT ?2 OFFSET ?3",
                params![id, clamp(page.limit), clamp(page.offset)],
            )?;
            Ok(Paged {
                items,
                offset: page.offset,
                total: u64::try_from(total).map_err(storage)?,
            })
        })
    }
    async fn operations(&self, id: &str) -> RepoResult<Vec<Value>> {
        self.with(|db| bodies(db, OPERATIONS, [id]))
    }
}

struct StoredPreview {
    kind: String,
    account_id: Option<String>,
    base_revision: Option<i64>,
    view: String,
    applied_account_id: Option<String>,
    applied_revision: Option<i64>,
}

fn mark_applied(db: &Connection, preview: &str, account_id: &str, revision: i64) -> RepoResult<()> {
    db.execute(
        // Once applied, a preview is only a receipt; keeping views would grow quadratically.
        "UPDATE previews SET view = '', applied_account_id = ?1, applied_revision = ?2
         WHERE id = ?3",
        params![account_id, revision, preview],
    )
    .map(|_| ())
    .map_err(storage)
}

fn open_account(
    db: &Connection,
    preview_id: &str,
    preview: StoredPreview,
    label: String,
    account_id: Option<String>,
) -> RepoResult<Committed> {
    if preview.kind != "opening" {
        return Err(RepoError::NotFound(Missing::Preview));
    }
    if let Some(id) = preview.applied_account_id {
        return replayed(db, &id);
    }
    let view = parse(preview.view)?;
    let id = match account_id {
        Some(id) => id,
        None => new_id(db)?,
    };
    let inserted = db
        .execute(
            "INSERT INTO accounts (id, label, revision, product_revision, state, summary, created_seq)
             SELECT ?1, ?2, 1, product_revision, ?3, ?4,
                    (SELECT COALESCE(MAX(created_seq), 0) + 1 FROM accounts)
             FROM previews WHERE id = ?5
             ON CONFLICT (id) DO NOTHING",
            params![
                id,
                label,
                text(&view, "state")?,
                json_text(&summary_of(&view)),
                preview_id
            ],
        )
        .map_err(storage)?;
    if inserted == 0 {
        return Err(RepoError::Conflict);
    }
    write_journal(db, &id, &view)?;
    mark_applied(db, preview_id, &id, 1)?;
    committed(db, &id, view)
}

fn apply_action(
    db: &Connection,
    preview_id: &str,
    preview: StoredPreview,
    account_id: &str,
    revision: i64,
) -> RepoResult<Committed> {
    if preview.kind != "action" || preview.account_id.as_deref() != Some(account_id) {
        return Err(RepoError::NotFound(Missing::Preview));
    }
    let next = revision.checked_add(1).ok_or(RepoError::Conflict)?;
    if let Some(applied) = preview.applied_revision {
        // A replay of the commit succeeds only while nothing has changed since.
        let result = replayed(db, account_id)?;
        return if applied == next && result.account.revision == applied {
            Ok(result)
        } else {
            Err(RepoError::Conflict)
        };
    }
    if preview.base_revision != Some(revision) {
        return Err(RepoError::Conflict);
    }
    let view = parse(preview.view)?;
    let updated = db
        .execute(
            "UPDATE accounts SET state = ?1, summary = ?2, revision = revision + 1
             WHERE id = ?3 AND revision = ?4",
            params![
                text(&view, "state")?,
                json_text(&summary_of(&view)),
                account_id,
                revision
            ],
        )
        .map_err(storage)?;
    if updated == 0 {
        return Err(RepoError::Conflict);
    }
    write_journal(db, account_id, &view)?;
    mark_applied(db, preview_id, account_id, next)?;
    committed(db, account_id, view)
}

#[async_trait]
impl Previews for SqliteStore {
    async fn store_preview(&self, new: NewPreview) -> RepoResult<String> {
        self.with(|db| {
            let tx = db
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(storage)?;
            let id = new_id(&tx)?;
            let kind = match new.kind {
                PreviewKind::Opening => "opening",
                PreviewKind::Action => "action",
            };
            tx.execute(
                "INSERT INTO previews (id, kind, account_id, base_revision, product_revision, view)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    id,
                    kind,
                    new.account_id,
                    new.base_revision,
                    new.product_revision,
                    json_text(&new.view)
                ],
            )
            .map_err(storage)?;
            // Openings have no account, so `IS` groups their NULLs together.
            tx.execute(
                "DELETE FROM previews WHERE rowid IN (
                     SELECT rowid FROM previews
                     WHERE account_id IS ?1 AND applied_account_id IS NULL
                     ORDER BY rowid DESC LIMIT -1 OFFSET ?2)",
                params![new.account_id, UNAPPLIED_PREVIEWS_KEPT],
            )
            .map_err(storage)?;
            tx.commit().map_err(storage)?;
            Ok(id)
        })
    }
    async fn commit_preview(&self, id: &str, commit: Commit) -> RepoResult<Committed> {
        self.with(|db| {
            // Dropping the transaction on an early return rolls it back.
            let tx = db
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(storage)?;
            let preview = tx
                .query_row(
                    "SELECT kind, account_id, base_revision, view, applied_account_id, applied_revision
                     FROM previews WHERE id = ?1",
                    [id],
                    |r| {
                        Ok(StoredPreview {
                            kind: r.get(0)?,
                            account_id: r.get(1)?,
                            base_revision: r.get(2)?,
                            view: r.get(3)?,
                            applied_account_id: r.get(4)?,
                            applied_revision: r.get(5)?,
                        })
                    },
                )
                .optional()
                .map_err(storage)?
                .ok_or(RepoError::NotFound(Missing::Preview))?;
            let result = match commit {
                Commit::Opening { label, account_id } => {
                    open_account(&tx, id, preview, label, account_id)?
                }
                Commit::Action {
                    account_id,
                    revision,
                } => apply_action(&tx, id, preview, &account_id, revision)?,
            };
            tx.commit().map_err(storage)?;
            Ok(result)
        })
    }
}

#[cfg(all(test, not(target_family = "wasm")))]
mod tests {
    #[test]
    fn sqlite_store_meets_the_repository_contract() {
        let store = super::SqliteStore::in_memory().unwrap();
        futures::executor::block_on(crate::repo::contract::run_all(&store));
    }

    #[test]
    fn deleting_an_account_cascades_to_its_raw_rows() {
        use crate::repo::Accounts;
        use futures::executor::block_on;

        let store = super::SqliteStore::in_memory().unwrap();
        // Leaves acct-1 open at revision 1 with one posting and one operation.
        block_on(crate::repo::contract::opening_creates_account_once(&store));
        let rows = |table: &str| -> i64 {
            store
                .connection()
                .query_row(
                    &format!("SELECT COUNT(*) FROM {table} WHERE account_id = 'acct-1'"),
                    [],
                    |r| r.get(0),
                )
                .unwrap()
        };
        // The opening preview names the account only as the one it was applied to.
        let previews = || -> i64 {
            store
                .connection()
                .query_row(
                    "SELECT COUNT(*) FROM previews WHERE account_id = 'acct-1' OR applied_account_id = 'acct-1'",
                    [],
                    |r| r.get(0),
                )
                .unwrap()
        };
        assert_eq!((rows("postings"), rows("operations")), (1, 1));
        assert!(previews() > 0);
        block_on(store.delete_account("acct-1", 1)).unwrap();
        assert_eq!(
            (rows("postings"), rows("operations"), previews()),
            (0, 0, 0)
        );
    }

    #[test]
    fn backfill_numbers_old_rows_by_name_in_publish_order() {
        use crate::repo::AccountTypes;
        use futures::executor::block_on;
        use rusqlite::params;

        let store = super::SqliteStore::in_memory().unwrap();
        {
            let db = store.connection();
            for (seq, revision, name) in [
                (1, "s1", "savings"),
                (2, "m1", "mortgage"),
                (3, "s2", "savings"),
            ] {
                db.execute(
                    "INSERT INTO account_types (revision, configuration, descriptor, created_seq) VALUES (?1, ?2, '{}', ?3)",
                    params![revision, format!(r#"{{"name":"{name}"}}"#), seq],
                )
                .unwrap();
            }
        }
        assert_eq!(block_on(store.backfill_lineage()).unwrap(), 3);
        let s2 = block_on(store.account_type("s2")).unwrap().unwrap();
        assert_eq!((s2.lineage.as_str(), s2.number), ("savings", 2));
        let m1 = block_on(store.account_type("m1")).unwrap().unwrap();
        assert_eq!(
            (m1.lineage.as_str(), m1.number, m1.base_revision),
            ("mortgage", 1, None)
        );
        assert_eq!(block_on(store.backfill_lineage()).unwrap(), 0);
    }

    #[test]
    fn backfill_binds_embedded_calendars_once() {
        use crate::repo::{AccountTypes, Calendars};
        use futures::executor::block_on;
        use rusqlite::params;
        use serde_json::{Value, json};

        let store = super::SqliteStore::in_memory().unwrap();
        let bank = json!({ "name": "bank", "is_default": true,
            "holidays": [{ "description": "Holiday", "value": "2027-01-01" }] });
        {
            let db = store.connection();
            for (seq, revision, configuration) in [
                (
                    1,
                    "c1",
                    json!({ "name": "alpha", "calendars": [bank.clone()] }),
                ),
                (2, "c2", json!({ "name": "beta" })),
            ] {
                db.execute(
                    "INSERT INTO account_types (revision, configuration, descriptor, lineage, number, created_seq) VALUES (?1, ?2, '{}', ?1, 1, ?3)",
                    params![revision, configuration.to_string(), seq],
                )
                .unwrap();
            }
        }
        let keep = |v: &Value| Some(v.clone());
        assert_eq!(
            block_on(store.backfill_calendar_bindings(&keep)).unwrap(),
            2
        );
        let c1 = block_on(store.account_type("c1")).unwrap().unwrap();
        assert_eq!(c1.calendar_bindings.len(), 1);
        let bound = block_on(store.calendar(&c1.calendar_bindings[0]))
            .unwrap()
            .unwrap();
        assert_eq!(bound.body, bank);
        let c2 = block_on(store.account_type("c2")).unwrap().unwrap();
        assert!(c2.calendar_bindings.is_empty());
        assert_eq!(
            block_on(store.backfill_calendar_bindings(&keep)).unwrap(),
            0
        );
    }

    #[test]
    fn a_database_from_the_first_migration_upgrades_in_place() {
        use crate::repo::AccountTypes;
        use futures::executor::block_on;

        // A workspace as an earlier release left it: migration 1 only, with a row.
        let db = rusqlite::Connection::open_in_memory().unwrap();
        super::migrate(&db, &super::MIGRATIONS[..1]).unwrap();
        db.execute(
            "INSERT INTO account_types (revision, configuration, descriptor, created_seq)
             VALUES ('reserve-v1', '{}', '{}', 1)",
            [],
        )
        .unwrap();

        let store = super::SqliteStore::init(db).unwrap();
        let old = block_on(store.account_type("reserve-v1")).unwrap().unwrap();
        assert_eq!(old.presentation, None);
        let versions: String = store
            .db
            .lock()
            .unwrap()
            .query_row(
                "SELECT group_concat(version ORDER BY version) FROM schema_migrations",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(versions, "1,2,3,4");
    }

    #[test]
    #[cfg(not(target_family = "wasm"))]
    fn a_restored_snapshot_drops_every_later_write() {
        use crate::repo::{AccountTypes, Workspace, contract::sample_type};
        use futures::executor::block_on;

        let file = std::env::temp_dir().join(format!("snapshot-{}.sqlite3", std::process::id()));
        let path = file.to_str().unwrap();
        let _ = std::fs::remove_file(&file);
        let store = super::SqliteStore::in_memory().unwrap();
        block_on(store.insert_account_type(sample_type(Some("reserve-v1")))).unwrap();
        block_on(store.mark_seeded()).unwrap();
        store.save_snapshot(path).unwrap();

        block_on(store.insert_account_type(sample_type(Some("reserve-v2")))).unwrap();
        assert!(block_on(store.account_type("reserve-v2")).unwrap().is_some());
        store.restore_snapshot(path).unwrap();

        assert!(block_on(store.account_type("reserve-v1")).unwrap().is_some());
        assert!(block_on(store.account_type("reserve-v2")).unwrap().is_none());
        assert!(block_on(store.is_seeded()).unwrap());
        // A second restore from the same snapshot works too.
        block_on(store.insert_account_type(sample_type(Some("reserve-v3")))).unwrap();
        store.restore_snapshot(path).unwrap();
        assert!(block_on(store.account_type("reserve-v3")).unwrap().is_none());
        std::fs::remove_file(&file).unwrap();
        // Without a snapshot nothing changes.
        assert!(store.restore_snapshot(path).is_err());
        assert!(block_on(store.account_type("reserve-v1")).unwrap().is_some());
    }

    #[test]
    #[cfg(not(target_family = "wasm"))]
    fn only_a_workspace_written_since_its_snapshot_is_restored() {
        use crate::repo::{AccountTypes, Workspace, contract::sample_type};
        use futures::executor::block_on;

        let dir = std::env::temp_dir();
        let db = dir.join(format!("changed-{}.sqlite3", std::process::id()));
        let snap = dir.join(format!("changed-snapshot-{}.sqlite3", std::process::id()));
        let (db, snap) = (db.to_str().unwrap().to_string(), snap.to_str().unwrap().to_string());
        let _ = (std::fs::remove_file(&db), std::fs::remove_file(&snap));
        let journal = |store: &super::SqliteStore| -> String {
            store.db.lock().unwrap().query_row("PRAGMA journal_mode", [], |row| row.get(0)).unwrap()
        };

        let store = super::SqliteStore::open(&db).unwrap();
        block_on(store.insert_account_type(sample_type(Some("reserve-v1")))).unwrap();
        block_on(store.mark_seeded()).unwrap();
        // The seeding writes came before the snapshot: they do not count.
        store.note_changes().unwrap();
        store.save_snapshot(&snap).unwrap();
        store.note_changes().unwrap();
        assert!(!store.changed_since_snapshot().unwrap());
        // Reading changes nothing, and neither does a new page's connection.
        assert!(block_on(store.account_type("reserve-v1")).unwrap().is_some());
        store.note_changes().unwrap();
        drop(store);
        let store = super::SqliteStore::open(&db).unwrap();
        store.note_changes().unwrap();
        assert!(!store.restore_snapshot_if_changed(&snap).unwrap());

        // A write marks the workspace, and the mark outlives the connection.
        block_on(store.insert_account_type(sample_type(Some("reserve-v2")))).unwrap();
        store.note_changes().unwrap();
        assert!(store.changed_since_snapshot().unwrap());
        drop(store);
        let store = super::SqliteStore::open(&db).unwrap();
        let before = journal(&store);
        assert!(store.restore_snapshot_if_changed(&snap).unwrap());
        assert!(block_on(store.account_type("reserve-v2")).unwrap().is_none());
        assert!(!store.changed_since_snapshot().unwrap());
        // The restore leaves the journal and syncing as it found them.
        assert_eq!(journal(&store), before);
        let synchronous: i64 = store.db.lock().unwrap().query_row("PRAGMA synchronous", [], |row| row.get(0)).unwrap();
        assert_eq!(synchronous, 2);
        // After a restore on a connection that wrote, only a later write marks it again.
        store.note_changes().unwrap();
        assert!(!store.restore_snapshot_if_changed(&snap).unwrap());
        block_on(store.insert_account_type(sample_type(Some("reserve-v3")))).unwrap();
        store.note_changes().unwrap();
        assert!(store.restore_snapshot_if_changed(&snap).unwrap());
        assert!(block_on(store.account_type("reserve-v3")).unwrap().is_none());
        // A request that may write marks the workspace before it runs.
        store.mark_changed().unwrap();
        assert!(store.changed_since_snapshot().unwrap());
        assert!(store.restore_snapshot_if_changed(&snap).unwrap());
        drop(store);
        let _ = (std::fs::remove_file(&db), std::fs::remove_file(&snap));
    }

    #[test]
    fn failed_reset_rolls_back_and_leaves_the_store_usable() {
        use crate::repo::{AccountTypes, Workspace, contract::sample_type};
        use futures::executor::block_on;

        let store = super::SqliteStore::in_memory().unwrap();
        block_on(store.insert_account_type(sample_type(Some("reserve-v1")))).unwrap();
        block_on(store.mark_seeded()).unwrap();
        store.db.lock().unwrap().execute_batch(
            "CREATE TRIGGER block_reset BEFORE DELETE ON workspace BEGIN SELECT RAISE(ABORT, 'blocked'); END;",
        ).unwrap();

        assert!(block_on(store.reset()).is_err());
        assert_eq!(block_on(store.account_types()).unwrap().len(), 1);
        block_on(store.insert_account_type(sample_type(Some("reserve-v2")))).unwrap();
    }

    #[test]
    fn applied_previews_keep_only_their_receipt() {
        use crate::repo::{
            AccountTypes, Commit, NewPreview, PreviewKind, Previews, contract::sample_type,
        };
        use futures::executor::block_on;

        let store = super::SqliteStore::in_memory().unwrap();
        block_on(store.insert_account_type(sample_type(Some("reserve-v1")))).unwrap();
        let preview = |kind, account_id: Option<&str>| {
            block_on(store.store_preview(NewPreview {
                kind,
                account_id: account_id.map(str::to_owned),
                base_revision: account_id.map(|_| 1),
                product_revision: "reserve-v1".into(),
                view: serde_json::json!({ "mode": "forecast", "state": "plan" }),
            }))
            .unwrap()
        };
        let opening = preview(PreviewKind::Opening, None);
        block_on(store.commit_preview(
            &opening,
            Commit::Opening {
                label: "Plan".into(),
                account_id: Some("acct-1".into()),
            },
        ))
        .unwrap();
        let action = preview(PreviewKind::Action, Some("acct-1"));
        block_on(store.commit_preview(
            &action,
            Commit::Action {
                account_id: "acct-1".into(),
                revision: 1,
            },
        ))
        .unwrap();

        let stored: i64 = store
            .db
            .lock()
            .unwrap()
            .query_row("SELECT COUNT(*) FROM previews WHERE view <> ''", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(stored, 0);
    }
}

#[cfg(all(test, target_family = "wasm"))]
mod opfs_tests {
    use sqlite_wasm_rs::WasmOsCallback;
    use sqlite_wasm_vfs::sahpool::{OpfsSAHPoolCfgBuilder, install};
    use wasm_bindgen_test::{wasm_bindgen_test, wasm_bindgen_test_configure};

    wasm_bindgen_test_configure!(run_in_dedicated_worker);

    #[wasm_bindgen_test]
    async fn sqlite_store_meets_the_repository_contract_on_opfs() {
        let pool = OpfsSAHPoolCfgBuilder::new()
            .directory("contract-tests")
            .clear_on_init(true)
            .build();
        install::<WasmOsCallback>(&pool, true).await.unwrap();
        let store = super::SqliteStore::open("contract.sqlite3").unwrap();
        crate::repo::contract::run_all(&store).await;
    }
}
