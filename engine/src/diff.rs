//! Differences between two JSON documents as RFC 6901 JSON Pointer changes.

use std::collections::BTreeSet;

use serde_json::Value;

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Change {
    pub path: String,
    pub left: Option<Value>,
    pub right: Option<Value>,
}

/// Differences between two documents: objects by key (sorted), arrays by index, other values by equality.
/// A key or index present on one side only is one change with the other side `None`.
pub fn changes(left: &Value, right: &Value) -> Vec<Change> {
    let mut out = Vec::new();
    walk("", Some(left), Some(right), &mut out);
    out
}

fn escape(key: &str) -> String {
    key.replace('~', "~0").replace('/', "~1")
}

fn walk(path: &str, left: Option<&Value>, right: Option<&Value>, out: &mut Vec<Change>) {
    match (left, right) {
        (Some(Value::Object(l)), Some(Value::Object(r))) => {
            let keys: BTreeSet<&String> = l.keys().chain(r.keys()).collect();
            for key in keys {
                walk(
                    &format!("{path}/{}", escape(key)),
                    l.get(key),
                    r.get(key),
                    out,
                );
            }
        }
        (Some(Value::Array(l)), Some(Value::Array(r))) => {
            for index in 0..l.len().max(r.len()) {
                walk(&format!("{path}/{index}"), l.get(index), r.get(index), out);
            }
        }
        (l, r) if l == r => {}
        (l, r) => out.push(Change {
            path: path.to_owned(),
            left: l.cloned(),
            right: r.cloned(),
        }),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn reports_changed_added_and_removed_leaves_with_pointers() {
        let left = json!({ "rates": [{ "name": "interest", "tiers": { "2027-01-01": [{ "rate": "0.0365" }] } }], "a/b": 1, "gone": true });
        let right = json!({ "rates": [{ "name": "interest", "tiers": { "2027-01-01": [{ "rate": "0.04" }] } }], "a/b": 2, "new~": [1] });
        assert_eq!(
            changes(&left, &right),
            vec![
                Change {
                    path: "/a~1b".into(),
                    left: Some(json!(1)),
                    right: Some(json!(2))
                },
                Change {
                    path: "/gone".into(),
                    left: Some(json!(true)),
                    right: None
                },
                Change {
                    path: "/new~0".into(),
                    left: None,
                    right: Some(json!([1]))
                },
                Change {
                    path: "/rates/0/tiers/2027-01-01/0/rate".into(),
                    left: Some(json!("0.0365")),
                    right: Some(json!("0.04"))
                },
            ]
        );
    }

    #[test]
    fn equal_documents_have_no_changes_and_arrays_compare_by_index() {
        assert!(changes(&json!({ "x": [1, 2] }), &json!({ "x": [1, 2] })).is_empty());
        assert_eq!(
            changes(&json!([1]), &json!([1, 2])),
            vec![Change {
                path: "/1".into(),
                left: None,
                right: Some(json!(2))
            }]
        );
        assert_eq!(
            changes(&json!(1), &json!("1")),
            vec![Change {
                path: "".into(),
                left: Some(json!(1)),
                right: Some(json!("1"))
            }]
        );
    }
}
