mod accounts;
mod journal;
mod mortgage;
mod savings;
mod terms;

use rust_decimal::Decimal;
use serde::Deserialize;
use serde_json::{Value, json};
use transaction_rules::{AccountType, AccountTypeRuntime, Date};
use wasm_bindgen::prelude::*;

use savings::{SavedSavings, SavingsChange, SavingsDayEnd};

type EngineResult<T> = Result<T, Box<dyn std::error::Error>>;

#[derive(Deserialize)]
#[serde(tag = "operation", rename_all = "snake_case")]
enum Request {
    DescribeAccountType {
        configuration: AccountType,
    },
    OpenAccount {
        configuration: AccountType,
        product_revision: String,
        inputs: accounts::OpenInputs,
    },
    InspectAccount {
        configuration: AccountType,
        product_revision: String,
        state: String,
    },
    InspectAccountTerms {
        configuration: AccountType,
        product_revision: String,
        state: String,
        date: Date,
    },
    PreviewAccount {
        configuration: AccountType,
        product_revision: String,
        state: String,
        action: accounts::AccountAction,
    },
    OpenSavings,
    OpenSavingsAccount {
        product_revision: String,
        opened_on: Date,
        opening_deposit: Option<Decimal>,
        margin: Decimal,
    },
    PreviewSavings {
        #[serde(flatten)]
        saved: SavedSavings,
        change: SavingsChange,
    },
    InspectSavings(SavedSavings),
    InspectSavingsTerms {
        #[serde(flatten)]
        saved: SavedSavings,
        date: Date,
    },
    RunSavingsDayEnd(SavedSavings),
    PreviewSavingsDayEnd {
        #[serde(flatten)]
        saved: SavedSavings,
        target_open_date: Option<Date>,
    },
    ConfirmSavingsDayEnd {
        #[serde(flatten)]
        saved: SavedSavings,
        pending: String,
    },
    SolveMortgage {
        fixed: Vec<(Date, Decimal)>,
        from: Date,
        adjust_final: bool,
    },
    RestoreMortgage {
        state: String,
    },
    ValidateAccountType {
        configuration: Value,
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
        Request::OpenSavings => savings::open_seed()?,
        Request::OpenSavingsAccount {
            product_revision,
            opened_on,
            opening_deposit,
            margin,
        } => savings::open_account(&product_revision, opened_on, opening_deposit, margin)?,
        Request::PreviewSavings { saved, change } => savings::preview_change(saved, change)?,
        Request::InspectSavings(saved) => savings::inspect(saved)?,
        Request::InspectSavingsTerms { saved, date } => savings::inspect_terms(saved, date)?,
        Request::RunSavingsDayEnd(saved) => savings::day_end(saved, SavingsDayEnd::Run)?,
        Request::PreviewSavingsDayEnd {
            saved,
            target_open_date,
        } => savings::day_end(saved, SavingsDayEnd::Preview(target_open_date))?,
        Request::ConfirmSavingsDayEnd { saved, pending } => {
            savings::day_end(saved, SavingsDayEnd::Confirm(&pending))?
        }
        Request::SolveMortgage {
            fixed,
            from,
            adjust_final,
        } => mortgage::solve(fixed, from, adjust_final)?,
        Request::RestoreMortgage { state } => mortgage::restore(&state)?,
        Request::ValidateAccountType { configuration } => {
            let product: AccountType = serde_json::from_value(configuration)?;
            let runtime = AccountTypeRuntime::new(product)?;
            json!({ "name": runtime.product().name })
        }
    };
    Ok(serde_json::to_string(&result)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reloads_live_state_and_replays_backdated_deposit() {
        let open = savings::open_seed().unwrap();
        assert_eq!(
            open["accrued"]
                .as_str()
                .unwrap()
                .parse::<Decimal>()
                .unwrap(),
            Decimal::new(15, 1)
        );
        let result: Value = serde_json::from_str(
            &handle(
                &json!({
                    "operation": "preview_savings",
                    "state": open["state"],
                    "history": open["history"],
                    "action_dates": open["actionDates"],
                    "change": { "kind": "deposit", "date": "2027-01-02", "amount": "10000" }
                })
                .to_string(),
            )
            .unwrap(),
        )
        .unwrap();
        let adjustments = result["ledger"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|row| row["adjustment"] == true)
            .collect::<Vec<_>>();
        assert_eq!(adjustments.len(), 2);
        assert!(adjustments.iter().all(|row| {
            row["amount"].as_str().unwrap().parse::<Decimal>().unwrap() == Decimal::ONE
        }));
    }

    #[test]
    fn replays_backdated_margin_and_saves_new_terms() {
        let open = savings::open_seed().unwrap();
        let result: Value = serde_json::from_str(
            &handle(
                &json!({
                    "operation": "preview_savings",
                    "state": open["state"],
                    "history": open["history"],
                    "action_dates": open["actionDates"],
                    "change": { "kind": "margin", "date": "2027-01-02", "value": "0.0365" }
                })
                .to_string(),
            )
            .unwrap(),
        )
        .unwrap();
        let adjustments = result["ledger"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|row| row["adjustment"] == true)
            .count();
        assert_eq!(adjustments, 2);
        assert_eq!(
            result["accrued"]
                .as_str()
                .unwrap()
                .parse::<Decimal>()
                .unwrap(),
            Decimal::new(35, 1)
        );
    }

    #[test]
    fn solves_thirty_year_mortgage_with_a_fixed_payment() {
        let fixed = [("2025-02-15".parse().unwrap(), Decimal::from(3000))];
        let result = mortgage::solve(fixed.to_vec(), "2025-01-15".parse().unwrap(), true).unwrap();
        assert_eq!(result["schedule"][0]["amount"], "3000");
        assert_eq!(result["schedule"][0]["fixed"], true);
        assert!(
            result["endingPosition"]
                .as_str()
                .unwrap()
                .parse::<Decimal>()
                .unwrap()
                .is_zero()
        );
    }
}
