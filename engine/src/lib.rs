mod accounts;
pub mod api_error;
#[cfg_attr(not(test), allow(dead_code))]
mod chart;
mod configuration;
mod currencies;
mod diff;
pub mod holidays;
mod journal;
mod overrides;
pub mod presentation;
pub mod repo;
pub mod router;
mod seed;
pub mod service;
mod terms;
mod tours;
#[cfg(target_family = "wasm")]
mod wasm;

use serde::Deserialize;
use transaction_rules::Date;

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
    PreviewAccountActions {
        configuration: accounts::ProductConfiguration,
        product_revision: String,
        state: String,
        actions: Vec<accounts::AccountAction>,
    },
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
        Request::PreviewAccountActions {
            configuration,
            product_revision,
            state,
            actions,
        } => accounts::preview_all(configuration, &product_revision, &state, actions)?,
    })
}

#[cfg(test)]
mod tests;
