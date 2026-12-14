mod accounts;
mod journal;
mod overrides;
mod terms;

use serde::Deserialize;
use transaction_rules::Date;
use wasm_bindgen::prelude::*;

type EngineResult<T> = Result<T, Box<dyn std::error::Error>>;

#[derive(Deserialize)]
#[serde(tag = "operation", rename_all = "snake_case")]
enum Request {
    DescribeAccountType {
        configuration: accounts::ProductConfiguration,
    },
    OpenAccount {
        configuration: accounts::ProductConfiguration,
        product_revision: String,
        inputs: accounts::OpenInputs,
    },
    InspectAccount {
        configuration: accounts::ProductConfiguration,
        product_revision: String,
        state: String,
    },
    InspectAccountTerms {
        configuration: accounts::ProductConfiguration,
        product_revision: String,
        state: String,
        date: Date,
    },
    PreviewAccount {
        configuration: accounts::ProductConfiguration,
        product_revision: String,
        state: String,
        action: accounts::AccountAction,
    },
}

#[wasm_bindgen]
pub fn dispatch(request: &str) -> Result<String, JsValue> {
    handle(request).map_err(|error| JsValue::from_str(&error.to_string()))
}

fn handle(request: &str) -> EngineResult<String> {
    let result = match serde_json::from_str::<Request>(request)? {
        Request::DescribeAccountType { configuration } => accounts::describe(configuration)?,
        Request::OpenAccount {
            configuration,
            product_revision,
            inputs,
        } => accounts::open(configuration, product_revision, inputs)?,
        Request::InspectAccount {
            configuration,
            product_revision,
            state,
        } => accounts::inspect(configuration, &product_revision, &state)?,
        Request::InspectAccountTerms {
            configuration,
            product_revision,
            state,
            date,
        } => accounts::inspect_terms(configuration, &product_revision, &state, date)?,
        Request::PreviewAccount {
            configuration,
            product_revision,
            state,
            action,
        } => accounts::preview(configuration, &product_revision, &state, action)?,
    };
    Ok(serde_json::to_string(&result)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dispatch_describes_a_new_configuration() {
        let request = r#"{
          "operation":"describe_account_type",
          "configuration":{"name":"reserve","positions":["cash"],"properties":[],"dates":[],
            "rates":[],"transaction_types":[],"schedule_types":[],"scheduled_transactions":[],
            "triggered_transactions":[],"instalment":null}
        }"#;
        let response: serde_json::Value = serde_json::from_str(&handle(request).unwrap()).unwrap();
        assert_eq!(response["positions"], serde_json::json!(["cash"]));
    }
}

// Temporary link check for the SQLite dependency; Task 3 replaces it.
#[cfg(test)]
#[test]
fn sqlite_links() {
    let db = rusqlite::Connection::open_in_memory().unwrap();
    let one: i64 = db.query_row("SELECT 1", [], |row| row.get(0)).unwrap();
    assert_eq!(one, 1);
}
