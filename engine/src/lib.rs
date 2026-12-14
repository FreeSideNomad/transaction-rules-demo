mod savings;

use rust_decimal::Decimal;
use serde::Deserialize;
use serde_json::{Value, json};
use transaction_rules::{AccountType, AccountTypeRuntime, Date, OpenParams};
use wasm_bindgen::prelude::*;

use savings::{SavedSavings, SavingsChange, SavingsDayEnd};

type EngineResult<T> = Result<T, Box<dyn std::error::Error>>;

#[derive(Deserialize)]
#[serde(tag = "operation", rename_all = "snake_case")]
enum Request {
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
        Request::OpenSavings => savings::open_seed()?,
        Request::OpenSavingsAccount {
            product_revision,
            opened_on,
            opening_deposit,
            margin,
        } => savings::open_account(&product_revision, opened_on, opening_deposit, margin)?,
        Request::PreviewSavings { saved, change } => savings::preview_change(saved, change)?,
        Request::InspectSavings(saved) => savings::inspect(saved)?,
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
        } => solve_mortgage(fixed, from, adjust_final)?,
        Request::ValidateAccountType { configuration } => {
            let product: AccountType = serde_json::from_value(configuration)?;
            let runtime = AccountTypeRuntime::new(product)?;
            json!({ "name": runtime.product().name })
        }
    };
    Ok(serde_json::to_string(&result)?)
}

fn solve_mortgage(
    fixed: Vec<(Date, Decimal)>,
    from: Date,
    adjust_final: bool,
) -> EngineResult<Value> {
    let runtime = AccountTypeRuntime::new(serde_json::from_str(include_str!(
        "../fixtures/mortgage.json"
    ))?)?;
    let mut account = runtime.open(
        OpenParams::new("2025-01-15".parse()?)
            .with_property("advance", Decimal::from(500_000))
            .with_property("payment", Decimal::ZERO)
            .with_date("end_date", "2055-01-15".parse::<Date>()?),
    )?;
    runtime.calculate_payment(&mut account, true)?;
    for (date, amount) in &fixed {
        runtime.fix_instalment(&mut account, *date, *amount)?;
    }
    let solved = runtime.calculate_payment_from(&mut account, from, adjust_final)?;
    let schedule = runtime.instalments(&account).into_iter().map(|(date, amount)| {
        json!({ "date": date, "amount": amount.to_string(), "fixed": fixed.iter().any(|(day, _)| *day == date) })
    }).collect::<Vec<_>>();
    Ok(json!({
        "payment": solved.payment.to_string(),
        "lastPayment": solved.last_payment.to_string(),
        "endingPosition": solved.balance.to_string(),
        "schedule": schedule,
    }))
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
        let result = solve_mortgage(fixed.to_vec(), "2025-01-15".parse().unwrap(), true).unwrap();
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
