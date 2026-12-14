use super::*;
use serde_json::json;

pub async fn run_all(store: &dyn Store) {
    account_types_round_trip(store).await;
    workspace_seed_marker_and_reset(store).await;
}

pub fn sample_type(revision: Option<&str>) -> NewAccountType {
    NewAccountType {
        revision: revision.map(str::to_owned),
        configuration: json!({ "name": "reserve", "positions": ["cash"] }),
        descriptor: json!({ "name": "reserve", "positions": ["cash"] }),
    }
}

async fn account_types_round_trip(store: &dyn Store) {
    store.reset().await.unwrap();
    let fixed = store
        .insert_account_type(sample_type(Some("reserve-v1")))
        .await
        .unwrap();
    assert_eq!(fixed.revision, "reserve-v1");
    let generated = store.insert_account_type(sample_type(None)).await.unwrap();
    assert_eq!(generated.revision.len(), 32);
    assert_eq!(
        store.account_type("reserve-v1").await.unwrap(),
        Some(fixed.clone())
    );
    assert_eq!(store.account_type("missing").await.unwrap(), None);
    let listed = store.account_types().await.unwrap();
    assert_eq!(
        listed
            .iter()
            .map(|t| t.revision.as_str())
            .collect::<Vec<_>>(),
        vec!["reserve-v1", generated.revision.as_str()]
    );
    assert!(matches!(
        store
            .insert_account_type(sample_type(Some("reserve-v1")))
            .await,
        Err(RepoError::Conflict)
    ));
}

async fn workspace_seed_marker_and_reset(store: &dyn Store) {
    store.reset().await.unwrap();
    assert!(!store.is_seeded().await.unwrap());
    store
        .insert_account_type(sample_type(Some("reserve-v1")))
        .await
        .unwrap();
    store.mark_seeded().await.unwrap();
    assert!(store.is_seeded().await.unwrap());
    store.reset().await.unwrap();
    assert!(!store.is_seeded().await.unwrap());
    assert!(store.account_types().await.unwrap().is_empty());
}
