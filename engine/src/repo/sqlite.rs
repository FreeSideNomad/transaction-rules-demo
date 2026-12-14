use super::*;
use async_trait::async_trait;
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use std::sync::Mutex;

const MIGRATIONS: &[(i64, &str)] = &[(1, include_str!("../../migrations/0001_init.sql"))];
const NEW_ID: &str = "lower(hex(randomblob(16)))";

pub struct SqliteStore {
    db: Mutex<Connection>,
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
    pub fn in_memory() -> RepoResult<Self> {
        Self::init(Connection::open_in_memory().map_err(storage)?)
    }

    fn init(db: Connection) -> RepoResult<Self> {
        db.execute_batch("PRAGMA foreign_keys = ON; CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY);").map_err(storage)?;
        for (version, sql) in MIGRATIONS {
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
        Ok(Self { db: Mutex::new(db) })
    }

    fn with<T>(&self, work: impl FnOnce(&mut Connection) -> RepoResult<T>) -> RepoResult<T> {
        let mut db = self.db.lock().map_err(storage)?;
        work(&mut db)
    }
}

fn account_type_row(row: &rusqlite::Row) -> rusqlite::Result<(String, String, String)> {
    Ok((row.get(0)?, row.get(1)?, row.get(2)?))
}
fn to_account_type(
    (revision, configuration, descriptor): (String, String, String),
) -> RepoResult<AccountTypeRecord> {
    Ok(AccountTypeRecord {
        revision,
        configuration: parse(configuration)?,
        descriptor: parse(descriptor)?,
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
            let inserted = tx
                .execute(
                    "INSERT INTO account_types (revision, configuration, descriptor, created_seq)
                 VALUES (?1, ?2, ?3, (SELECT COALESCE(MAX(created_seq), 0) + 1 FROM account_types))
                 ON CONFLICT (revision) DO NOTHING",
                    params![
                        revision,
                        json_text(&new.configuration),
                        json_text(&new.descriptor)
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
            })
        })
    }
    async fn account_type(&self, revision: &str) -> RepoResult<Option<AccountTypeRecord>> {
        self.with(|db| {
            db.query_row(
                "SELECT revision, configuration, descriptor FROM account_types WHERE revision = ?1",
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
            let mut statement = db.prepare("SELECT revision, configuration, descriptor FROM account_types ORDER BY created_seq").map_err(storage)?;
            let rows = statement.query_map([], account_type_row).map_err(storage)?;
            rows.map(|row| to_account_type(row.map_err(storage)?)).collect()
        })
    }
}

#[async_trait]
impl Workspace for SqliteStore {
    async fn is_seeded(&self) -> RepoResult<bool> {
        self.with(|db| {
            db.query_row(
                "SELECT EXISTS(SELECT 1 FROM workspace WHERE name = 'seeded')",
                [],
                |r| r.get(0),
            )
            .map_err(storage)
        })
    }
    async fn mark_seeded(&self) -> RepoResult<()> {
        self.with(|db| db.execute("INSERT INTO workspace (name, value) VALUES ('seeded', '1') ON CONFLICT (name) DO NOTHING", []).map(|_| ()).map_err(storage))
    }
    async fn reset(&self) -> RepoResult<()> {
        self.with(|db| {
            // Dropping the transaction on an early return rolls it back.
            let tx = db
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(storage)?;
            tx.execute_batch(
                "DELETE FROM previews; DELETE FROM operations; DELETE FROM postings;
                 DELETE FROM accounts; DELETE FROM account_types; DELETE FROM workspace;",
            )
            .map_err(storage)?;
            tx.commit().map_err(storage)
        })
    }
}

// Accounts and previews are implemented in Task 4.
fn not_implemented<T>() -> RepoResult<T> {
    Err(RepoError::Storage("not implemented".into()))
}

#[async_trait]
impl Accounts for SqliteStore {
    async fn account(&self, _id: &str) -> RepoResult<Option<AccountRecord>> {
        not_implemented()
    }
    async fn accounts(&self) -> RepoResult<Vec<AccountRecord>> {
        not_implemented()
    }
    async fn postings(&self, _id: &str, _page: Page) -> RepoResult<Paged<Value>> {
        not_implemented()
    }
    async fn operations(&self, _id: &str) -> RepoResult<Vec<Value>> {
        not_implemented()
    }
}

#[async_trait]
impl Previews for SqliteStore {
    async fn store_preview(&self, _new: NewPreview) -> RepoResult<String> {
        not_implemented()
    }
    async fn commit_preview(&self, _id: &str, _commit: Commit) -> RepoResult<Committed> {
        not_implemented()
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
}
