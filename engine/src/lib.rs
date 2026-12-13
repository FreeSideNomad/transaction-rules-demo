use rust_decimal::Decimal;
use serde::Deserialize;
use serde_json::{Value, json};
use transaction_rules::{
    AccountChange, AccountState, AccountType, AccountTypeRuntime, Date, EndType,
    ExternalTransaction, Frequency, OpenParams, PostOutcome, ScheduleType, Timing, Transaction,
};
use wasm_bindgen::prelude::*;

type EngineResult<T> = Result<T, Box<dyn std::error::Error>>;

#[derive(Deserialize)]
#[serde(tag = "operation", rename_all = "snake_case")]
enum Request {
    OpenSavings,
    PreviewSavings {
        state: String,
        history: String,
        change: SavingsChange,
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

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
enum SavingsChange {
    Deposit { date: Date, amount: Decimal },
    Margin { date: Date, value: Decimal },
}

#[wasm_bindgen]
pub fn dispatch(request: &str) -> Result<String, JsValue> {
    handle(request).map_err(|error| JsValue::from_str(&error.to_string()))
}

fn handle(request: &str) -> EngineResult<String> {
    let result = match serde_json::from_str::<Request>(request)? {
        Request::OpenSavings => open_savings()?,
        Request::PreviewSavings {
            state,
            history,
            change,
        } => preview_savings(
            serde_json::from_str(&state)?,
            serde_json::from_str(&history)?,
            change,
        )?,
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

fn savings_runtime() -> EngineResult<AccountTypeRuntime> {
    let mut product = AccountType::new("tiered_savings");
    product.max_back_value_days = 15;
    for position in ["balance", "accrued"] {
        product.add_position_type(position);
    }
    product.add_property_type("margin");
    let rates = product.add_rate_type("interest");
    let effective = "2027-01-01".parse()?;
    rates.add_tier(effective, Decimal::from(10_000), Decimal::new(1825, 5));
    rates.add_tier(effective, Decimal::from(1_000_000), Decimal::new(365, 4));
    product
        .add_transaction_type("deposit", false)
        .credit("balance")
        .validate("transaction.amount > 0", "Deposit amount must be positive.");
    product
        .add_transaction_type("daily_interest", true)
        .credit("accrued");
    product.add_schedule_type(ScheduleType::new(
        "daily",
        Frequency::Daily,
        EndType::NoEnd,
        "1",
        "account.start_date",
    ));
    product.add_scheduled_transaction(
        "interest", "daily", Timing::EndOfDay, "daily_interest",
        "round((accountType.interest.get_fee(value_date, 0, account.balance) + account.balance * account.margin) / 365, 10)",
    );
    Ok(AccountTypeRuntime::new(product)?)
}

fn live_result(
    runtime: &AccountTypeRuntime,
    mut account: transaction_rules::LiveAccount,
    history: Vec<Transaction>,
) -> EngineResult<Value> {
    let postings = runtime.take_postings(&mut account)?;
    let state = runtime.save_state(&account)?;
    let ledger = history
        .iter()
        .chain(&postings)
        .map(|entry| {
            json!({
                "sequence": entry.sequence.to_string(),
                "parent": entry.parent.map(|sequence| sequence.to_string()),
                "valueDate": entry.value_date,
                "type": runtime.product().transaction_type_name(entry.transaction_type),
                "amount": entry.amount.to_string(),
                "adjustment": entry.adjustment,
            })
        })
        .collect::<Vec<_>>();
    let history = history.into_iter().chain(postings).collect::<Vec<_>>();
    Ok(json!({
        "state": serde_json::to_string(&state)?,
        "history": serde_json::to_string(&history)?,
        "ledger": ledger,
        "balance": runtime.position(&account, "balance")?.to_string(),
        "accrued": runtime.position(&account, "accrued")?.to_string(),
    }))
}

fn open_savings() -> EngineResult<Value> {
    let runtime = savings_runtime()?;
    let start = "2027-01-01".parse()?;
    let mut account =
        runtime.open_live(OpenParams::new(start).with_property("margin", Decimal::ZERO))?;
    runtime.post(
        &mut account,
        &ExternalTransaction {
            transaction_type: "deposit".into(),
            amount: Decimal::from(10_000),
            value_date: start,
        },
    )?;
    runtime.advance(&mut account, "2027-01-04".parse()?)?;
    live_result(&runtime, account, Vec::new())
}

fn preview_savings(
    snapshot: AccountState,
    history: Vec<Transaction>,
    change: SavingsChange,
) -> EngineResult<Value> {
    let runtime = savings_runtime()?;
    let mut account = runtime.load_state(snapshot)?;
    let date = match &change {
        SavingsChange::Deposit { date, .. } | SavingsChange::Margin { date, .. } => *date,
    };
    let replay = history
        .iter()
        .filter(|entry| entry.value_date >= date)
        .cloned()
        .collect::<Vec<_>>();
    match change {
        SavingsChange::Deposit { date, amount } => {
            let transaction = ExternalTransaction {
                transaction_type: "deposit".into(),
                amount,
                value_date: date,
            };
            let outcome = if date == account.open_day() {
                runtime.post(&mut account, &transaction)?
            } else {
                runtime.post_back_valued(&mut account, &transaction, &replay)?
            };
            if let PostOutcome::Rejected { reason, .. } = outcome {
                return Err(reason.into());
            }
        }
        SavingsChange::Margin { date, value } => {
            runtime.apply_changes(
                &mut account,
                &[AccountChange::Property {
                    name: "margin".into(),
                    from: date,
                    value: value.into(),
                }],
                &replay,
            )?;
        }
    }
    live_result(&runtime, account, history)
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
        let open = open_savings().unwrap();
        assert_eq!(
            open["accrued"]
                .as_str()
                .unwrap()
                .parse::<Decimal>()
                .unwrap(),
            Decimal::new(15, 1)
        );
        let state = serde_json::from_str(open["state"].as_str().unwrap()).unwrap();
        let history = serde_json::from_str(open["history"].as_str().unwrap()).unwrap();
        let result = preview_savings(
            state,
            history,
            SavingsChange::Deposit {
                date: "2027-01-02".parse().unwrap(),
                amount: Decimal::from(10_000),
            },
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
        let open = open_savings().unwrap();
        let result = preview_savings(
            serde_json::from_str(open["state"].as_str().unwrap()).unwrap(),
            serde_json::from_str(open["history"].as_str().unwrap()).unwrap(),
            SavingsChange::Margin {
                date: "2027-01-02".parse().unwrap(),
                value: Decimal::new(365, 4),
            },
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
