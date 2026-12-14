mod accounts;
pub mod api_error;
mod currencies;
mod journal;
mod overrides;
pub mod repo;
pub mod router;
mod seed;
pub mod service;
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
    serde_json::from_str(request)
        .map_err(|error| error.to_string())
        .and_then(engine_call)
        .map(|result| result.to_string())
        .map_err(|error| JsValue::from_str(&error))
}

/// Runs one engine operation. The error is the engine's message.
pub(crate) fn engine_call(request: serde_json::Value) -> Result<serde_json::Value, String> {
    run(request).map_err(|error| error.to_string())
}

fn run(request: serde_json::Value) -> EngineResult<serde_json::Value> {
    Ok(match serde_json::from_value::<Request>(request)? {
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
    })
}

#[cfg(test)]
mod tests;
