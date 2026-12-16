use super::*;
use serde_json::{Value, json};

pub async fn run_all(store: &dyn Store) {
    account_types_round_trip(store).await;
    workspace_seed_marker_and_reset(store).await;
    workspace_older_seed_marker_is_not_seeded(store).await;
    workspace_export_round_trips(store).await;
    workspace_import_refuses_bad_documents(store).await;
    action_commit_checks_revision_and_is_idempotent(store).await;
    failed_commits_change_nothing(store).await;
    forecast_accounts_keep_order_and_have_no_journal(store).await;
    replays_show_the_current_account(store).await;
    replayed_views_keep_the_shape_of_their_mode(store).await;
    superseded_previews_are_pruned_but_receipts_are_kept(store).await;
    account_type_presentation_round_trips(store).await;
    lineages_are_numbered_in_publish_order(store).await;
    a_stale_base_is_refused_and_changes_nothing(store).await;
    backfill_numbers_rows_without_a_lineage(store).await;
    calendars_are_numbered_and_refuse_a_stale_base(store).await;
    account_types_bind_calendars_by_revision_or_body(store).await;
    an_equal_body_binds_the_highest_numbered_revision(store).await;
    ensuring_a_calendar_adds_a_revision_only_for_a_new_body(store).await;
    deleting_an_account_removes_it_and_its_rows(store).await;
}

pub fn sample_type(revision: Option<&str>) -> NewAccountType {
    NewAccountType {
        revision: revision.map(str::to_owned),
        configuration: json!({ "name": "reserve", "positions": ["cash"] }),
        descriptor: json!({ "name": "reserve", "positions": ["cash"] }),
        presentation: None,
        lineage: "reserve".into(),
        base_revision: None,
        note: None,
        calendars: vec![],
    }
}

pub fn sample_in(lineage: &str, revision: Option<&str>, base: Option<&str>) -> NewAccountType {
    NewAccountType {
        revision: revision.map(str::to_owned),
        configuration: json!({ "name": lineage, "positions": ["cash"] }),
        descriptor: json!({ "name": lineage, "positions": ["cash"] }),
        presentation: None,
        lineage: lineage.into(),
        base_revision: base.map(str::to_owned),
        note: None,
        calendars: vec![],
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
    let dump = store.export_workspace().await.unwrap();
    assert_eq!(
        dump.tables["workspace"],
        serde_json::json!([{ "name": "seeded", "value": super::SEED_GENERATION }])
    );
    store.reset().await.unwrap();
    assert!(!store.is_seeded().await.unwrap());
    assert!(store.account_types().await.unwrap().is_empty());
}

/// A marker written by an earlier release reads as not seeded until it is marked again.
async fn workspace_older_seed_marker_is_not_seeded(store: &dyn Store) {
    store.reset().await.unwrap();
    let mut dump = store.export_workspace().await.unwrap();
    dump.tables.insert(
        "workspace".into(),
        serde_json::json!([{ "name": "seeded", "value": "1" }]),
    );
    store.import_workspace(dump).await.unwrap();
    assert!(!store.is_seeded().await.unwrap());
    store.mark_seeded().await.unwrap();
    assert!(store.is_seeded().await.unwrap());
    store.reset().await.unwrap();
}

async fn workspace_export_round_trips(store: &dyn Store) {
    store.reset().await.unwrap();
    opening_creates_account_once(store).await;
    store.mark_seeded().await.unwrap();
    let page = Page {
        offset: 0,
        limit: 50,
    };
    let account = store.account("acct-1").await.unwrap();
    let postings = store.postings("acct-1", page).await.unwrap();
    let operations = store.operations("acct-1").await.unwrap();
    // A stored preview is not exported.
    store
        .store_preview(NewPreview {
            kind: PreviewKind::Action,
            account_id: Some("acct-1".into()),
            base_revision: Some(1),
            product_revision: "reserve-v1".into(),
            view: live_view("20", 3),
        })
        .await
        .unwrap();
    let dump = store.export_workspace().await.unwrap();
    assert_eq!(dump.tables["account_types"].as_array().unwrap().len(), 1);
    assert_eq!(dump.tables["accounts"].as_array().unwrap().len(), 1);
    assert!(!dump.tables.contains_key("previews"));

    store.reset().await.unwrap();
    store.import_workspace(dump.clone()).await.unwrap();
    assert!(store.is_seeded().await.unwrap());
    assert_eq!(store.export_workspace().await.unwrap(), dump);
    assert_eq!(store.account("acct-1").await.unwrap(), account);
    assert_eq!(store.postings("acct-1", page).await.unwrap(), postings);
    assert_eq!(store.operations("acct-1").await.unwrap(), operations);

    // A bad dump changes nothing.
    let mut bad = dump.clone();
    bad.tables["account_types"].as_array_mut().unwrap()[0]
        .as_object_mut()
        .unwrap()
        .insert("nope".into(), json!(1));
    assert!(matches!(
        store.import_workspace(bad).await,
        Err(RepoError::Invalid(_))
    ));
    let mut other_schema = dump.clone();
    other_schema.schema += 1;
    assert!(store.import_workspace(other_schema).await.is_err());
    let mut orphan = dump.clone();
    orphan.tables["accounts"].as_array_mut().unwrap()[0]
        .as_object_mut()
        .unwrap()
        .insert("product_revision".into(), json!("missing"));
    assert!(store.import_workspace(orphan).await.is_err());
    assert_eq!(store.export_workspace().await.unwrap(), dump);
}

fn live_view(balance: &str, postings: usize) -> Value {
    json!({
        "mode": "live", "productRevision": "reserve-v1", "currency": "USD", "openedOn": "2027-01-01",
        "businessDate": "2027-01-01", "state": format!("state-{balance}"),
        "positions": [{ "name": "cash", "amount": balance, "fullPrecision": false }],
        "postings": (0..postings).map(|i| json!({ "sequence": (i + 1).to_string(), "parent": null, "type": "deposit",
            "valueDate": "2027-01-01", "amount": "1", "adjustment": false, "systemGenerated": false })).collect::<Vec<_>>(),
        "operations": [{ "kind": "deposit", "valueDate": "2027-01-01", "actionDate": "2027-01-01", "input": "1",
            "postings": [], "frozenPostings": [], "adjustments": {} }],
    })
}

pub(crate) async fn opening_creates_account_once(store: &dyn Store) {
    store.reset().await.unwrap();
    store
        .insert_account_type(sample_type(Some("reserve-v1")))
        .await
        .unwrap();
    let preview = store
        .store_preview(NewPreview {
            kind: PreviewKind::Opening,
            account_id: None,
            base_revision: None,
            product_revision: "reserve-v1".into(),
            view: live_view("10", 1),
        })
        .await
        .unwrap();
    let opened = store
        .commit_preview(
            &preview,
            Commit::Opening {
                label: "Reserve".into(),
                account_id: Some("acct-1".into()),
            },
        )
        .await
        .unwrap();
    assert_eq!(
        (
            opened.account.id.as_str(),
            opened.account.revision,
            opened.account.state.as_str()
        ),
        ("acct-1", 1, "state-10")
    );
    assert_eq!(opened.account.summary, summary_of(&live_view("10", 1)));
    let again = store
        .commit_preview(
            &preview,
            Commit::Opening {
                label: "Other".into(),
                account_id: None,
            },
        )
        .await
        .unwrap();
    assert_eq!(again.account, opened.account);
    assert_eq!(store.accounts().await.unwrap().len(), 1);
    let page = store
        .postings(
            "acct-1",
            Page {
                offset: 0,
                limit: 50,
            },
        )
        .await
        .unwrap();
    assert_eq!((page.items.len(), page.total), (1, 1));
    assert_eq!(store.operations("acct-1").await.unwrap().len(), 1);
}

async fn deleting_an_account_removes_it_and_its_rows(store: &dyn Store) {
    opening_creates_account_once(store).await; // leaves acct-1 at revision 1
    let id = "acct-1";
    let page = Page {
        offset: 0,
        limit: 10,
    };
    assert_eq!(store.delete_account(id, 2).await, Err(RepoError::Conflict));
    assert!(store.account(id).await.unwrap().is_some());
    store.delete_account(id, 1).await.unwrap();
    assert!(store.account(id).await.unwrap().is_none());
    // postings() refuses an account that no longer exists; the raw rows are checked in the sqlite test.
    assert_eq!(
        store.postings(id, page).await,
        Err(RepoError::NotFound(Missing::Account))
    );
    assert!(store.operations(id).await.unwrap().is_empty());
    assert_eq!(
        store.delete_account(id, 1).await,
        Err(RepoError::NotFound(Missing::Account))
    );
}

async fn action_commit_checks_revision_and_is_idempotent(store: &dyn Store) {
    opening_creates_account_once(store).await;
    let stale = store
        .store_preview(NewPreview {
            kind: PreviewKind::Action,
            account_id: Some("acct-1".into()),
            base_revision: Some(1),
            product_revision: "reserve-v1".into(),
            view: live_view("20", 3),
        })
        .await
        .unwrap();
    let fresh = store
        .store_preview(NewPreview {
            kind: PreviewKind::Action,
            account_id: Some("acct-1".into()),
            base_revision: Some(1),
            product_revision: "reserve-v1".into(),
            view: live_view("30", 2),
        })
        .await
        .unwrap();
    assert_eq!(
        store
            .commit_preview(
                &fresh,
                Commit::Action {
                    account_id: "acct-1".into(),
                    revision: 2
                }
            )
            .await,
        Err(RepoError::Conflict)
    );
    let applied = store
        .commit_preview(
            &fresh,
            Commit::Action {
                account_id: "acct-1".into(),
                revision: 1,
            },
        )
        .await
        .unwrap();
    assert_eq!(applied.account.revision, 2);
    assert_eq!(
        store
            .commit_preview(
                &fresh,
                Commit::Action {
                    account_id: "acct-1".into(),
                    revision: 1
                }
            )
            .await
            .unwrap()
            .account,
        applied.account
    );
    assert_eq!(
        store
            .commit_preview(
                &stale,
                Commit::Action {
                    account_id: "acct-1".into(),
                    revision: 1
                }
            )
            .await,
        Err(RepoError::Conflict)
    );
    assert_eq!(
        store
            .postings(
                "acct-1",
                Page {
                    offset: 1,
                    limit: 1
                }
            )
            .await
            .unwrap(),
        Paged {
            items: vec![live_view("30", 2)["postings"][1].clone()],
            offset: 1,
            total: 2
        }
    );
    assert_eq!(
        store
            .commit_preview(
                "missing",
                Commit::Action {
                    account_id: "acct-1".into(),
                    revision: 2
                }
            )
            .await,
        Err(RepoError::NotFound(Missing::Preview))
    );
    assert_eq!(
        store
            .commit_preview(
                &fresh,
                Commit::Action {
                    account_id: "other".into(),
                    revision: 1
                }
            )
            .await,
        Err(RepoError::NotFound(Missing::Preview))
    );
    assert_eq!(
        store
            .postings(
                "missing",
                Page {
                    offset: 0,
                    limit: 1
                }
            )
            .await,
        Err(RepoError::NotFound(Missing::Account))
    );
}

async fn new_preview(
    store: &dyn Store,
    kind: PreviewKind,
    account_id: Option<&str>,
    view: Value,
) -> String {
    store
        .store_preview(NewPreview {
            kind,
            account_id: account_id.map(str::to_owned),
            base_revision: account_id.map(|_| 1),
            product_revision: "reserve-v1".into(),
            view,
        })
        .await
        .unwrap()
}

async fn failed_commits_change_nothing(store: &dyn Store) {
    opening_creates_account_once(store).await;
    let before = store.account("acct-1").await.unwrap().unwrap();
    let rows = store
        .postings(
            "acct-1",
            Page {
                offset: 0,
                limit: 50,
            },
        )
        .await
        .unwrap();
    let operations = store.operations("acct-1").await.unwrap();

    // The second posting cannot be written, after the account row and the first posting were.
    let mut broken = live_view("40", 2);
    broken["postings"][1]
        .as_object_mut()
        .unwrap()
        .remove("type");
    let preview = new_preview(store, PreviewKind::Action, Some("acct-1"), broken).await;
    for _ in 0..2 {
        assert!(matches!(
            store
                .commit_preview(
                    &preview,
                    Commit::Action {
                        account_id: "acct-1".into(),
                        revision: 1
                    }
                )
                .await,
            Err(RepoError::Storage(_))
        ));
    }
    assert_eq!(store.account("acct-1").await.unwrap(), Some(before));
    assert_eq!(
        store
            .postings(
                "acct-1",
                Page {
                    offset: 0,
                    limit: 50
                }
            )
            .await
            .unwrap(),
        rows
    );
    assert_eq!(store.operations("acct-1").await.unwrap(), operations);

    let duplicate = new_preview(store, PreviewKind::Opening, None, live_view("50", 1)).await;
    assert_eq!(
        store
            .commit_preview(
                &duplicate,
                Commit::Opening {
                    label: "Copy".into(),
                    account_id: Some("acct-1".into())
                }
            )
            .await,
        Err(RepoError::Conflict)
    );
    assert_eq!(store.accounts().await.unwrap().len(), 1);
}

async fn forecast_accounts_keep_order_and_have_no_journal(store: &dyn Store) {
    opening_creates_account_once(store).await;
    let view = json!({ "mode": "forecast", "productRevision": "reserve-v1", "state": "plan", "positions": [], "instalments": [] });
    let preview = new_preview(store, PreviewKind::Opening, None, view.clone()).await;
    assert_eq!(
        store
            .commit_preview(
                &preview,
                Commit::Action {
                    account_id: "acct-1".into(),
                    revision: 1
                }
            )
            .await,
        Err(RepoError::NotFound(Missing::Preview))
    );
    let opened = store
        .commit_preview(
            &preview,
            Commit::Opening {
                label: "Plan".into(),
                account_id: None,
            },
        )
        .await
        .unwrap();
    assert_eq!((opened.account.id.len(), &opened.view), (32, &view));
    let ids: Vec<_> = store
        .accounts()
        .await
        .unwrap()
        .into_iter()
        .map(|a| a.id)
        .collect();
    assert_eq!(ids, vec!["acct-1".to_owned(), opened.account.id.clone()]);
    assert_eq!(
        store.account(&opened.account.id).await.unwrap(),
        Some(opened.account.clone())
    );
    assert_eq!(store.account("missing").await.unwrap(), None);
    assert_eq!(
        store
            .postings(
                &opened.account.id,
                Page {
                    offset: 0,
                    limit: 50
                }
            )
            .await
            .unwrap(),
        Paged {
            items: vec![],
            offset: 0,
            total: 0
        }
    );
    assert!(
        store
            .operations(&opened.account.id)
            .await
            .unwrap()
            .is_empty()
    );

    let action = new_preview(
        store,
        PreviewKind::Action,
        Some("acct-1"),
        live_view("20", 1),
    )
    .await;
    assert_eq!(
        store
            .commit_preview(
                &action,
                Commit::Opening {
                    label: "Plan".into(),
                    account_id: None
                }
            )
            .await,
        Err(RepoError::NotFound(Missing::Preview))
    );
}

fn without_projection(mut view: Value) -> Value {
    view.as_object_mut().unwrap().remove("projection");
    view
}

async fn replays_show_the_current_account(store: &dyn Store) {
    store.reset().await.unwrap();
    store
        .insert_account_type(sample_type(Some("reserve-v1")))
        .await
        .unwrap();
    let opening = new_preview(store, PreviewKind::Opening, None, live_view("10", 1)).await;
    let open = Commit::Opening {
        label: "Reserve".into(),
        account_id: Some("acct-1".into()),
    };
    store.commit_preview(&opening, open.clone()).await.unwrap();

    let mut view = live_view("20", 3);
    view["projection"] = json!({ "through": "2027-02-01" });
    let action = new_preview(store, PreviewKind::Action, Some("acct-1"), view.clone()).await;
    let apply = Commit::Action {
        account_id: "acct-1".into(),
        revision: 1,
    };
    let applied = store.commit_preview(&action, apply.clone()).await.unwrap();
    assert_eq!(applied.view, view);
    let replayed = store.commit_preview(&action, apply.clone()).await.unwrap();
    assert_eq!(
        replayed,
        Committed {
            account: applied.account.clone(),
            view: without_projection(view.clone())
        }
    );

    let reopened = store.commit_preview(&opening, open.clone()).await.unwrap();
    assert_eq!(reopened, replayed);
    assert_eq!(
        Some(reopened.account),
        store.account("acct-1").await.unwrap()
    );

    let next = store
        .store_preview(NewPreview {
            kind: PreviewKind::Action,
            account_id: Some("acct-1".into()),
            base_revision: Some(2),
            product_revision: "reserve-v1".into(),
            view: live_view("30", 0),
        })
        .await
        .unwrap();
    let moved = store
        .commit_preview(
            &next,
            Commit::Action {
                account_id: "acct-1".into(),
                revision: 2,
            },
        )
        .await
        .unwrap();
    assert_eq!(
        store.commit_preview(&action, apply).await,
        Err(RepoError::Conflict)
    );
    // A live account with no postings still has the (empty) array.
    let reopened = store.commit_preview(&opening, open).await.unwrap();
    assert_eq!(
        (reopened.account, reopened.view["postings"].clone()),
        (moved.account, json!([]))
    );
}

async fn replayed_views_keep_the_shape_of_their_mode(store: &dyn Store) {
    store.reset().await.unwrap();
    store
        .insert_account_type(sample_type(Some("reserve-v1")))
        .await
        .unwrap();
    for view in [
        live_view("10", 2),
        json!({ "mode": "forecast", "productRevision": "reserve-v1", "state": "plan", "positions": [], "instalments": [] }),
    ] {
        let preview = new_preview(store, PreviewKind::Opening, None, view.clone()).await;
        let open = Commit::Opening {
            label: "Reserve".into(),
            account_id: None,
        };
        let first = store.commit_preview(&preview, open.clone()).await.unwrap();
        assert_eq!(first.view, view);
        assert_eq!(store.commit_preview(&preview, open).await.unwrap(), first);
    }
}

async fn superseded_previews_are_pruned_but_receipts_are_kept(store: &dyn Store) {
    store.reset().await.unwrap();
    store
        .insert_account_type(sample_type(Some("reserve-v1")))
        .await
        .unwrap();
    let open = |id: &str| Commit::Opening {
        label: "Reserve".into(),
        account_id: Some(id.into()),
    };
    let act = |id: &str, revision| Commit::Action {
        account_id: id.into(),
        revision,
    };
    let opening_receipt = new_preview(store, PreviewKind::Opening, None, live_view("10", 1)).await;
    store
        .commit_preview(&opening_receipt, open("acct-1"))
        .await
        .unwrap();
    let other = new_preview(store, PreviewKind::Opening, None, live_view("10", 1)).await;
    store.commit_preview(&other, open("acct-2")).await.unwrap();
    let receipt = new_preview(
        store,
        PreviewKind::Action,
        Some("acct-2"),
        live_view("20", 1),
    )
    .await;
    store
        .commit_preview(&receipt, act("acct-2", 1))
        .await
        .unwrap();
    let untouched = new_preview(
        store,
        PreviewKind::Action,
        Some("acct-1"),
        live_view("20", 1),
    )
    .await;

    // Nine previews per group: only the oldest of each is superseded.
    let mut openings = Vec::new();
    let mut actions = Vec::new();
    for _ in 0..9 {
        openings.push(new_preview(store, PreviewKind::Opening, None, live_view("30", 1)).await);
        actions.push(
            new_preview(
                store,
                PreviewKind::Action,
                Some("acct-2"),
                live_view("30", 2),
            )
            .await,
        );
    }
    let pruned = Err(RepoError::NotFound(Missing::Preview));
    assert_eq!(
        store.commit_preview(&openings[0], open("acct-3")).await,
        pruned
    );
    assert_eq!(
        store.commit_preview(&actions[0], act("acct-2", 2)).await,
        pruned
    );
    // These are based on revision 1, so the oldest kept one is stale, not missing.
    assert_eq!(
        store.commit_preview(&actions[1], act("acct-2", 2)).await,
        Err(RepoError::Conflict)
    );
    store
        .commit_preview(&openings[1], open("acct-3"))
        .await
        .unwrap();
    store
        .commit_preview(&untouched, act("acct-1", 1))
        .await
        .unwrap();
    store
        .commit_preview(&opening_receipt, open("acct-1"))
        .await
        .unwrap();
    store
        .commit_preview(&receipt, act("acct-2", 1))
        .await
        .unwrap();

    let newest = store
        .store_preview(NewPreview {
            kind: PreviewKind::Action,
            account_id: Some("acct-2".into()),
            base_revision: Some(2),
            product_revision: "reserve-v1".into(),
            view: live_view("40", 2),
        })
        .await
        .unwrap();
    let applied = store
        .commit_preview(&newest, act("acct-2", 2))
        .await
        .unwrap();
    assert_eq!(applied.account.revision, 3);
}

async fn account_type_presentation_round_trips(store: &dyn Store) {
    store.reset().await.unwrap();
    let doc = json!({ "presentation_version": 1 });
    let typed = |revision: &str, presentation: Option<Value>| NewAccountType {
        presentation,
        ..sample_type(Some(revision))
    };
    let with = store
        .insert_account_type(typed("p-with", Some(doc.clone())))
        .await
        .unwrap();
    assert_eq!(with.presentation, Some(doc.clone()));
    let without = store
        .insert_account_type(typed("p-without", None))
        .await
        .unwrap();
    let stored = async |revision: &str| {
        store
            .account_type(revision)
            .await
            .unwrap()
            .unwrap()
            .presentation
    };
    let configuration = sample_type(None).configuration;
    assert_eq!(stored("p-without").await, None);
    assert!(
        store
            .refresh_presentation(&without.revision, &configuration, doc.clone())
            .await
            .unwrap()
    );
    assert_eq!(stored("p-without").await, Some(doc.clone()));
    // The same document again changes nothing.
    assert!(
        !store
            .refresh_presentation(&without.revision, &configuration, doc.clone())
            .await
            .unwrap()
    );
    // A different document replaces the stored one while the configuration matches.
    let newer = json!({ "presentation_version": 1, "x": 2 });
    assert!(
        store
            .refresh_presentation("p-with", &configuration, newer.clone())
            .await
            .unwrap()
    );
    assert_eq!(stored("p-with").await, Some(newer.clone()));
    // A different configuration leaves the document alone.
    let other = json!({ "name": "somebody else's" });
    assert!(
        !store
            .refresh_presentation("p-with", &other, doc.clone())
            .await
            .unwrap()
    );
    assert_eq!(stored("p-with").await, Some(newer));
    assert_eq!(
        store
            .refresh_presentation("missing", &configuration, json!({}))
            .await,
        Ok(false)
    );
    let listed = store.account_types().await.unwrap();
    assert_eq!(listed.len(), 2);
}

async fn lineages_are_numbered_in_publish_order(store: &dyn Store) {
    store.reset().await.unwrap();
    let a1 = store
        .insert_account_type(sample_in("alpha", Some("a1"), None))
        .await
        .unwrap();
    let b1 = store
        .insert_account_type(sample_in("beta", Some("b1"), None))
        .await
        .unwrap();
    let mut second = sample_in("alpha", Some("a2"), Some("a1"));
    second.note = Some("Rates: interest".into());
    let a2 = store.insert_account_type(second).await.unwrap();
    assert_eq!((a1.number, b1.number, a2.number), (1, 1, 2));
    assert_eq!(a2.base_revision.as_deref(), Some("a1"));
    let read = store.account_type("a2").await.unwrap().unwrap();
    assert_eq!(
        (read.lineage.as_str(), read.number, read.note.as_deref()),
        ("alpha", 2, Some("Rates: interest"))
    );
    assert_eq!(
        store
            .latest_in_lineage("alpha")
            .await
            .unwrap()
            .unwrap()
            .revision,
        "a2"
    );
    assert_eq!(store.latest_in_lineage("gamma").await.unwrap(), None);
    // Without a base a revision still goes on top of its lineage.
    let a3 = store
        .insert_account_type(sample_in("alpha", None, None))
        .await
        .unwrap();
    assert_eq!(a3.number, 3);
}

async fn a_stale_base_is_refused_and_changes_nothing(store: &dyn Store) {
    store.reset().await.unwrap();
    store
        .insert_account_type(sample_in("alpha", Some("a1"), None))
        .await
        .unwrap();
    store
        .insert_account_type(sample_in("alpha", Some("a2"), Some("a1")))
        .await
        .unwrap();
    let stale = store
        .insert_account_type(sample_in("alpha", Some("a3"), Some("a1")))
        .await;
    assert!(matches!(stale, Err(RepoError::Stale)));
    assert_eq!(store.account_type("a3").await.unwrap(), None);
    assert_eq!(store.account_types().await.unwrap().len(), 2);
}

async fn backfill_numbers_rows_without_a_lineage(store: &dyn Store) {
    store.reset().await.unwrap();
    store
        .insert_account_type(sample_in("alpha", Some("a1"), None))
        .await
        .unwrap();
    // Nothing to do when every row has a lineage.
    assert_eq!(store.backfill_lineage().await.unwrap(), 0);
}

fn calendar(name: &str, holidays: &[&str]) -> Value {
    json!({ "name": name, "is_default": true,
            "holidays": holidays.iter().map(|d| json!({ "description": "Holiday", "value": d })).collect::<Vec<_>>() })
}

async fn calendars_are_numbered_and_refuse_a_stale_base(store: &dyn Store) {
    store.reset().await.unwrap();
    let c1 = store
        .insert_calendar(NewCalendar {
            lineage: "bank".into(),
            base_revision: None,
            body: calendar("bank", &["2027-01-01"]),
        })
        .await
        .unwrap();
    let c2 = store
        .insert_calendar(NewCalendar {
            lineage: "bank".into(),
            base_revision: Some(c1.revision.clone()),
            body: calendar("bank", &["2027-01-01", "2027-12-25"]),
        })
        .await
        .unwrap();
    assert_eq!((c1.number, c2.number), (1, 2));
    assert_eq!(c1.revision.len(), 32);
    let stale = store
        .insert_calendar(NewCalendar {
            lineage: "bank".into(),
            base_revision: Some(c1.revision.clone()),
            body: calendar("bank", &[]),
        })
        .await;
    assert!(matches!(stale, Err(RepoError::Stale)));
    assert_eq!(
        store.calendar(&c2.revision).await.unwrap(),
        Some(c2.clone())
    );
    assert_eq!(store.calendars().await.unwrap().len(), 2);
    assert_eq!(store.calendar("missing").await.unwrap(), None);
}

async fn account_types_bind_calendars_by_revision_or_body(store: &dyn Store) {
    store.reset().await.unwrap();
    let mut first = sample_in("alpha", Some("a1"), None);
    first.calendars = vec![
        CalendarRef::Body(calendar("bank", &["2027-01-01"])),
        CalendarRef::Body(calendar("branch", &[])),
    ];
    let a1 = store.insert_account_type(first).await.unwrap();
    assert_eq!(a1.calendar_bindings.len(), 2);
    assert_eq!(store.calendars().await.unwrap().len(), 2);
    // An equal body binds the existing revision.
    let mut again = sample_in("beta", Some("b1"), None);
    again.calendars = vec![CalendarRef::Body(calendar("bank", &["2027-01-01"]))];
    let b1 = store.insert_account_type(again).await.unwrap();
    assert_eq!(b1.calendar_bindings[0], a1.calendar_bindings[0]);
    assert_eq!(store.calendars().await.unwrap().len(), 2);
    // An explicit revision binds that revision.
    let bank2 = store
        .insert_calendar(NewCalendar {
            lineage: "bank".into(),
            base_revision: None,
            body: calendar("bank", &["2027-12-25"]),
        })
        .await
        .unwrap();
    let mut rebound = sample_in("alpha", Some("a2"), Some("a1"));
    rebound.calendars = vec![
        CalendarRef::Revision(bank2.revision.clone()),
        CalendarRef::Revision(a1.calendar_bindings[1].clone()),
    ];
    let a2 = store.insert_account_type(rebound).await.unwrap();
    assert_eq!(
        a2.calendar_bindings,
        vec![bank2.revision.clone(), a1.calendar_bindings[1].clone()]
    );
    assert_eq!(
        store
            .account_type("a1")
            .await
            .unwrap()
            .unwrap()
            .calendar_bindings,
        a1.calendar_bindings
    );
    // An unknown revision fails and writes nothing.
    let mut unknown = sample_in("gamma", Some("g1"), None);
    unknown.calendars = vec![
        CalendarRef::Body(calendar("other", &[])),
        CalendarRef::Revision("missing".into()),
    ];
    assert!(matches!(
        store.insert_account_type(unknown).await,
        Err(RepoError::NotFound(Missing::Calendar))
    ));
    assert_eq!(store.account_type("g1").await.unwrap(), None);
    assert_eq!(store.calendars().await.unwrap().len(), 3);
}

async fn an_equal_body_binds_the_highest_numbered_revision(store: &dyn Store) {
    store.reset().await.unwrap();
    let x = calendar("bank", &["2027-01-01"]);
    let y = calendar("bank", &["2027-12-25"]);
    let mut base = None;
    let mut last = String::new();
    for body in [&x, &y, &x] {
        let record = store
            .insert_calendar(NewCalendar {
                lineage: "bank".into(),
                base_revision: base.clone(),
                body: body.clone(),
            })
            .await
            .unwrap();
        base = Some(record.revision.clone());
        last = record.revision;
    }
    let mut new = sample_in("gamma", Some("g1"), None);
    new.calendars = vec![CalendarRef::Body(x)];
    let bound = store.insert_account_type(new).await.unwrap();
    assert_eq!(bound.calendar_bindings, vec![last]);
    assert_eq!(store.calendars().await.unwrap().len(), 3);
}

async fn ensuring_a_calendar_adds_a_revision_only_for_a_new_body(store: &dyn Store) {
    store.reset().await.unwrap();
    let first = store
        .insert_calendar(NewCalendar {
            lineage: "US".into(),
            base_revision: None,
            body: calendar("US", &["2027-05-31"]),
        })
        .await
        .unwrap();
    let second = store
        .ensure_calendar(calendar("US", &["2027-05-31", "2027-07-05"]))
        .await
        .unwrap();
    assert_ne!(second, first.revision);
    let record = store.calendar(&second).await.unwrap().unwrap();
    assert_eq!(record.number, 2);
    assert_eq!(record.base_revision, Some(first.revision.clone()));
    let again = store
        .ensure_calendar(calendar("US", &["2027-05-31", "2027-07-05"]))
        .await
        .unwrap();
    assert_eq!(again, second);
    assert_eq!(store.calendars().await.unwrap().len(), 2);
    let earlier = store
        .ensure_calendar(calendar("US", &["2027-05-31"]))
        .await
        .unwrap();
    assert_eq!(earlier, first.revision);
    assert_eq!(store.calendars().await.unwrap().len(), 2);
}

/// The import's refusals, each of which leaves the workspace as it was.
async fn workspace_import_refuses_bad_documents(store: &dyn Store) {
    store.reset().await.unwrap();
    opening_creates_account_once(store).await;
    store.mark_seeded().await.unwrap();
    let dump = store.export_workspace().await.unwrap();
    let mut unknown = dump.clone();
    unknown.tables.insert("secrets".into(), json!([]));
    let mut missing = dump.clone();
    missing.tables.remove("postings");
    let mut real = dump.clone();
    real.tables["accounts"].as_array_mut().unwrap()[0]
        .as_object_mut()
        .unwrap()
        .insert("product_revision".into(), json!(1.5));
    let mut nested = dump.clone();
    nested.tables["accounts"].as_array_mut().unwrap()[0]
        .as_object_mut()
        .unwrap()
        .insert("product_revision".into(), json!([1]));
    for bad in [unknown, missing, real, nested] {
        assert!(matches!(
            store.import_workspace(bad).await,
            Err(RepoError::Invalid(_))
        ));
        assert_eq!(store.export_workspace().await.unwrap(), dump);
    }
}
