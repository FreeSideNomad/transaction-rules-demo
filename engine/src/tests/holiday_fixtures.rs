//! Every bundled calendar that has a holiday set is that set's output. With
//! BLESS_CALENDARS=1 the `calendars` array of each fixture is rewritten instead.
//! Slice 4a maps only `US`; other calendars are skipped (and counted).
use crate::holidays::{set, DEFAULT_THROUGH};
use serde_json::{json, Value};
use std::path::PathBuf;

fn set_for(name: &str) -> Option<&'static str> {
    match name {
        "US" => Some("us-federal-reserve"),
        _ => None,
    }
}

fn fixtures() -> Vec<PathBuf> {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixtures");
    let mut files = Vec::new();
    for dir in [root.clone(), root.join("catalog")] {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            let name = path.file_name().unwrap().to_string_lossy().to_string();
            if name.ends_with(".json") && !name.ends_with(".seed.json") && !name.ends_with(".presentation.json") {
                files.push(path);
            }
        }
    }
    files.sort();
    files
}

/// The calendar as it should be, or None when no holiday set is mapped to it yet.
fn expected(calendar: &Value) -> Option<Value> {
    let id = set_for(calendar["name"].as_str().unwrap())?;
    let mut body = calendar.clone();
    body["holidays"] = json!(set(id).unwrap().holidays(DEFAULT_THROUGH));
    Some(body)
}

/// The byte range of the JSON array that follows `"calendars":`, skipping strings.
fn calendars_span(text: &str) -> (usize, usize) {
    let key = text.find("\"calendars\": [").expect("a calendars array");
    let start = key + "\"calendars\": ".len();
    let (mut depth, mut in_string, mut escaped) = (0i32, false, false);
    for (offset, ch) in text[start..].char_indices() {
        if in_string {
            if escaped { escaped = false } else if ch == '\\' { escaped = true } else if ch == '"' { in_string = false }
            continue;
        }
        match ch {
            '"' => in_string = true,
            '[' | '{' => depth += 1,
            ']' | '}' => { depth -= 1; if depth == 0 { return (start, start + offset + 1); } }
            _ => {}
        }
    }
    panic!("unbalanced calendars array");
}

#[test]
fn bundled_calendars_follow_their_holiday_sets() {
    let bless = std::env::var_os("BLESS_CALENDARS").is_some();
    let mut skipped = 0;
    let mut checked = 0;
    for path in fixtures() {
        let text = std::fs::read_to_string(&path).unwrap();
        let document: Value = serde_json::from_str(&text).unwrap();
        let Some(calendars) = document["calendars"].as_array() else { continue };
        let want: Vec<Value> = calendars.iter().map(|c| expected(c).unwrap_or_else(|| c.clone())).collect();
        skipped += calendars.iter().filter(|c| set_for(c["name"].as_str().unwrap()).is_none()).count();
        checked += calendars.len();
        if bless {
            if &want == calendars { continue; }
            let (start, end) = calendars_span(&text);
            let pretty = serde_json::to_string_pretty(&want).unwrap().replace('\n', "\n  ");
            std::fs::write(&path, format!("{}{}{}", &text[..start], pretty, &text[end..])).unwrap();
            continue;
        }
        assert_eq!(calendars, &want, "{} has calendars that differ from their holiday sets; rerun with BLESS_CALENDARS=1", path.display());
    }
    eprintln!("checked {} calendars, skipped {} with no holiday set mapped yet", checked - skipped, skipped);
}
