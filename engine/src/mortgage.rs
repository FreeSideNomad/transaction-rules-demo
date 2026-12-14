use crate::EngineResult;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeSet;
use transaction_rules::{AccountTypeRuntime, Date, ForecastAccount, OpenParams};

const REVISION: &str = "fixed-mortgage-v1";

#[derive(Deserialize, Serialize)]
struct MortgageState {
    product_revision: String,
    account: ForecastAccount,
    fixed: BTreeSet<Date>,
    adjusted_on: Option<Date>,
    payment: Decimal,
    last_payment: Decimal,
    ending_position: Decimal,
}

fn runtime() -> EngineResult<AccountTypeRuntime> {
    Ok(AccountTypeRuntime::new(serde_json::from_str(
        include_str!("../fixtures/mortgage.json"),
    )?)?)
}

pub(crate) fn solve(
    fixed: Vec<(Date, Decimal)>,
    from: Date,
    adjust_final: bool,
) -> EngineResult<Value> {
    let runtime = runtime()?;
    let opened_on = "2025-01-15".parse()?;
    let mut account = runtime.open(
        OpenParams::new(opened_on)
            .with_property("advance", Decimal::from(500_000))
            .with_property("payment", Decimal::ZERO)
            .with_date("end_date", "2055-01-15".parse::<Date>()?),
    )?;
    if from < opened_on {
        return Err("Solve from the opening date or later.".into());
    }
    if from > opened_on {
        runtime.calculate_payment(&mut account, true)?;
    }
    let mut fixed_dates = BTreeSet::new();
    for (date, amount) in fixed {
        if !fixed_dates.insert(date) {
            return Err(
                format!("Fix each instalment date only once. Duplicate date {date}.").into(),
            );
        }
        if amount < Decimal::ZERO || amount.round_dp(2) != amount {
            return Err(format!("Enter a non-negative amount in cents for {date}.").into());
        }
        runtime.fix_instalment(&mut account, date, amount)?;
    }
    let solved = runtime.calculate_payment_from(&mut account, from, adjust_final)?;
    let adjusted_on = runtime
        .instalments(&account)
        .into_iter()
        .rev()
        .find(|(date, _)| *date >= from && !fixed_dates.contains(date))
        .filter(|(_, amount)| *amount != solved.payment)
        .map(|(date, _)| date);
    describe(
        &runtime,
        MortgageState {
            product_revision: REVISION.into(),
            account,
            fixed: fixed_dates,
            adjusted_on,
            payment: solved.payment,
            last_payment: solved.last_payment,
            ending_position: solved.balance,
        },
    )
}

pub(crate) fn restore(serialized: &str) -> EngineResult<Value> {
    let runtime = runtime()?;
    let mut state: MortgageState = serde_json::from_str(serialized)?;
    if state.product_revision != REVISION {
        return Err("This forecast requires a different mortgage product revision.".into());
    }
    state.account = runtime.reopen(state.account)?;
    describe(&runtime, state)
}

fn describe(runtime: &AccountTypeRuntime, state: MortgageState) -> EngineResult<Value> {
    let mut total_payments = Decimal::ZERO;
    let mut schedule = Vec::new();
    for (date, amount) in runtime.instalments(&state.account) {
        total_payments = total_payments
            .checked_add(amount)
            .ok_or("Mortgage payment total overflow.")?;
        schedule.push(json!({
            "date": date,
            "amount": amount.to_string(),
            "fixed": state.fixed.contains(&date),
            "adjusted": state.adjusted_on == Some(date),
        }));
    }
    Ok(json!({
        "payment": state.payment.to_string(),
        "lastPayment": state.last_payment.to_string(),
        "endingPosition": state.ending_position.to_string(),
        "totalPayments": total_payments.to_string(),
        "schedule": schedule,
        "state": serde_json::to_string(&state)?,
    }))
}
