//! Every bundled calendar that has a holiday set is that set's output. With
//! BLESS_CALENDARS=1 the `calendars` array of each fixture is rewritten instead.
use crate::holidays::{set, DEFAULT_THROUGH};
use serde_json::{json, Value};
use std::path::PathBuf;

fn set_for(name: &str) -> &'static str {
    match name {
        "US" => "us-federal-reserve",
        "CA" | "branch_fixture" => "ca-ontario",
        "GB" => "gb-england-wales",
        "DE" => "de-national",
        "JP" => "jp-national",
        "IL" => "il-bank-of-israel",
        "bank_fixture" => "target2",
        "settlement_fixture" => "gb-northern-ireland",
        other => panic!("no holiday set for the calendar {other}"),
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

fn expected(calendar: &Value) -> Value {
    let id = set_for(calendar["name"].as_str().unwrap());
    let mut body = calendar.clone();
    body["holidays"] = json!(set(id).unwrap().holidays(DEFAULT_THROUGH));
    body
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
    for path in fixtures() {
        let text = std::fs::read_to_string(&path).unwrap();
        let document: Value = serde_json::from_str(&text).unwrap();
        let Some(calendars) = document["calendars"].as_array() else { continue };
        let want: Vec<Value> = calendars.iter().map(expected).collect();
        if bless {
            if &want == calendars { continue; }
            let (start, end) = calendars_span(&text);
            let pretty = serde_json::to_string_pretty(&want).unwrap().replace('\n', "\n  ");
            std::fs::write(&path, format!("{}{}{}", &text[..start], pretty, &text[end..])).unwrap();
            continue;
        }
        assert_eq!(calendars, &want, "{} has calendars that differ from their holiday sets; rerun with BLESS_CALENDARS=1", path.display());
    }
}
