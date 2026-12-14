use crate::{
    EngineResult,
    accounts::{AccountAction, DemoSeed},
    journal::{Journal, RecordedOperation},
};
use rust_decimal::Decimal;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::BTreeMap;
use transaction_rules::{
    AccountChange, AccountState, AccountType, AccountTypeRuntime, Date, ExternalTransaction,
    LiveAccount, OpenParams, Pending, PostOutcome, Source, Transaction,
};

const LEGACY_REVISION: &str = "tiered-savings-v1";
const CURRENT_REVISION: &str = "tiered-savings-v2";

#[derive(Deserialize)]
pub(crate) struct SavedSavings {
    state: String,
    history: String,
    #[serde(default)]
    action_dates: BTreeMap<String, Date>,
    #[serde(default)]
    operations: Vec<RecordedOperation>,
}

impl SavedSavings {
    fn load(self, runtime: &AccountTypeRuntime) -> EngineResult<(LiveAccount, Journal)> {
        let state: AccountState = serde_json::from_str(&self.state)?;
        if state.version == 0 && state.shape != legacy_product()?.shape_hash() {
            return Err(
                "This savings account does not match the supported legacy revision.".into(),
            );
        }
        Ok((
            runtime.load_state(state)?,
            Journal {
                entries: serde_json::from_str(&self.history)?,
                action_dates: self.action_dates,
                operations: self.operations,
            },
        ))
    }
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub(crate) enum SavingsChange {
    Deposit { date: Date, amount: Decimal },
    Withdrawal { date: Date, amount: Decimal },
    Margin { date: Date, value: Decimal },
}

impl SavingsChange {
    fn details(&self) -> (&'static str, Date, Decimal) {
        match *self {
            Self::Deposit { date, amount } => ("deposit", date, amount),
            Self::Withdrawal { date, amount } => ("withdrawal", date, amount),
            Self::Margin { date, value } => ("margin", date, value),
        }
    }
}

fn legacy_product() -> EngineResult<AccountType> {
    Ok(serde_json::from_str(include_str!(
        "../fixtures/tiered-savings-v1.json"
    ))?)
}

fn current_runtime() -> EngineResult<AccountTypeRuntime> {
    Ok(AccountTypeRuntime::new(serde_json::from_str(
        include_str!("../fixtures/tiered-savings-v2.json"),
    )?)?)
}

pub(crate) fn open_seed() -> EngineResult<Value> {
    let runtime = current_runtime()?;
    let seed: DemoSeed =
        serde_json::from_str(include_str!("../fixtures/tiered-savings.seed.json"))?;
    let mut account = runtime.open_live(seed.inputs.params())?;
    let mut history = Journal::default();
    if let Some(tx) = seed.inputs.opening_transaction() {
        post(
            &runtime,
            &mut account,
            &tx.transaction_type,
            tx.value_date,
            tx.amount,
            &[],
        )?;
        history.record(
            &runtime,
            &mut account,
            tx.value_date,
            Some(("deposit", tx.value_date, Some(tx.amount.to_string()))),
        )?;
    }
    for action in seed.actions {
        if let AccountAction::Advance { to } = action {
            while account.open_day() < to {
                let pending = runtime.pending(&account)?;
                close_day(&runtime, &mut account, &mut history, &pending)?;
            }
        } else {
            return Err("The legacy live fixture only supports advance actions.".into());
        }
    }
    live_result(&runtime, &account, history)
}

pub(crate) fn open_account(
    product_revision: &str,
    opened_on: Date,
    opening_deposit: Option<Decimal>,
    margin: Decimal,
) -> EngineResult<Value> {
    let runtime = match product_revision {
        LEGACY_REVISION => AccountTypeRuntime::new(legacy_product()?)?,
        CURRENT_REVISION => current_runtime()?,
        _ => return Err("Select a supported published account type revision.".into()),
    };
    let rate_start = runtime
        .product()
        .rates
        .iter()
        .filter_map(|rate| rate.tiers.keys().next())
        .max();
    if rate_start.is_some_and(|first| opened_on < *first) {
        return Err("The opening date precedes the first published savings rate.".into());
    }
    let mut account =
        runtime.open_live(OpenParams::new(opened_on).with_property("margin", margin))?;
    let mut history = Journal::default();
    if let Some(amount) = opening_deposit {
        post(&runtime, &mut account, "deposit", opened_on, amount, &[])?;
        history.record(
            &runtime,
            &mut account,
            opened_on,
            Some(("deposit", opened_on, Some(amount.to_string()))),
        )?;
    }
    live_result(&runtime, &account, history)
}

pub(crate) fn inspect(saved: SavedSavings) -> EngineResult<Value> {
    let runtime = current_runtime()?;
    let (account, history) = saved.load(&runtime)?;
    live_result(&runtime, &account, history)
}

pub(crate) fn inspect_terms(saved: SavedSavings, date: Date) -> EngineResult<Value> {
    let runtime = current_runtime()?;
    let (account, _) = saved.load(&runtime)?;
    if date < account.start_date() {
        return Err("Choose an as-of date on or after the account opened.".into());
    }
    let properties = runtime.product().properties.iter().enumerate().map(|(index, name)| {
        let dated = account.dated_properties().get(index).and_then(Option::as_ref);
        let entries = match dated {
            Some(values) => values.iter().map(|(&from, &value)| (from, value)).collect(),
            None => vec![(account.start_date(), account.properties()[index])],
        };
        let timeline = entries.iter().map(|(from, value)| {
            json!({ "effectiveFrom": from, "value": value.to_string() })
        }).collect::<Vec<_>>();
        let active = entries.iter().rposition(|(from, _)| *from <= date);
        json!({ "name": name, "active": active.map(|index| &timeline[index]), "timeline": timeline })
    }).collect::<Vec<_>>();
    let resolved = runtime.resolved_on(&account, date)?;
    let rules = [
        ("schedule", resolved.schedules),
        ("scheduled_transaction", resolved.scheduled_transactions),
        ("trigger", resolved.triggers),
        ("rate", resolved.rates),
    ]
    .into_iter()
    .flat_map(|(kind, entries)| {
        entries.into_iter().map(move |(name, source)| {
            let (source, rule_id) = match &source {
                Source::Product => ("product", None),
                Source::Replaced { id } => ("replacement", Some(id)),
                Source::Added { id } => ("account", Some(id)),
                _ => ("unknown", None),
            };
            json!({ "kind": kind, "name": name, "source": source, "ruleId": rule_id })
        })
    })
    .collect::<Vec<_>>();
    Ok(json!({
        "openedOn": account.start_date(),
        "properties": properties,
        "rules": rules,
    }))
}

pub(crate) fn preview_change(saved: SavedSavings, change: SavingsChange) -> EngineResult<Value> {
    let runtime = current_runtime()?;
    let (mut account, mut history) = saved.load(&runtime)?;
    let action_date = account.open_day();
    let (kind, date, input) = change.details();
    if date < account.start_date() {
        return Err("The value date is before the account opened.".into());
    }
    let replay = history
        .entries
        .iter()
        .filter(|entry| entry.value_date >= date)
        .cloned()
        .collect::<Vec<_>>();
    match change {
        SavingsChange::Deposit { amount, .. } => {
            post(&runtime, &mut account, "deposit", date, amount, &replay)?
        }
        SavingsChange::Withdrawal { amount, .. } => {
            post(&runtime, &mut account, "withdrawal", date, amount, &replay)?;
            if date < action_date {
                ensure_withdrawal_keeps_value_dated_funds(
                    &runtime,
                    &history.entries,
                    date,
                    amount,
                )?;
            }
        }
        SavingsChange::Margin { value, .. } => {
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
    history.record(
        &runtime,
        &mut account,
        action_date,
        Some((kind, date, Some(input.to_string()))),
    )?;
    live_result(&runtime, &account, history)
}

fn post(
    runtime: &AccountTypeRuntime,
    account: &mut LiveAccount,
    transaction_type: &str,
    date: Date,
    amount: Decimal,
    replay: &[Transaction],
) -> EngineResult<()> {
    if amount.normalize().scale() > 2 {
        return Err("Enter an amount with at most two decimal places.".into());
    }
    if date > account.open_day() {
        return Err("A transaction cannot post after the current business date.".into());
    }
    let transaction = ExternalTransaction {
        transaction_type: transaction_type.into(),
        amount,
        value_date: date,
    };
    let outcome = if date == account.open_day() {
        runtime.post(account, &transaction)?
    } else {
        runtime.post_back_valued(account, &transaction, replay)?
    };
    match outcome {
        PostOutcome::Posted => Ok(()),
        PostOutcome::Rejected { reason, .. } => Err(reason.into()),
        _ => Err("The posting did not complete.".into()),
    }
}

fn ensure_withdrawal_keeps_value_dated_funds(
    runtime: &AccountTypeRuntime,
    entries: &[Transaction],
    inserted_on: Date,
    amount: Decimal,
) -> EngineResult<()> {
    // The engine validates the new posting at its value date and today's balance.
    // Also check the intervening legacy withdrawals, which replay skips validating.
    let mut dated = entries
        .iter()
        .filter_map(|entry| {
            let signed = match runtime
                .product()
                .transaction_type_name(entry.transaction_type)?
            {
                "deposit" => entry.amount,
                "withdrawal" => -entry.amount,
                _ => return None,
            };
            Some((entry.value_date, signed))
        })
        .collect::<Vec<_>>();
    // Stable order puts the new posting after existing activity on the same date.
    dated.push((inserted_on, -amount));
    dated.sort_by_key(|&(date, _)| date);
    let mut balance = Decimal::ZERO;
    for (date, change) in dated {
        balance = balance
            .checked_add(change)
            .ok_or("Savings balance overflow.")?;
        if date >= inserted_on && balance < Decimal::ZERO {
            return Err(format!(
                "Insufficient funds on {date} after replaying existing transactions."
            )
            .into());
        }
    }
    Ok(())
}

pub(crate) enum SavingsDayEnd<'a> {
    Run,
    Preview(Option<Date>),
    Confirm(&'a str),
}

pub(crate) fn day_end(saved: SavedSavings, phase: SavingsDayEnd<'_>) -> EngineResult<Value> {
    let runtime = current_runtime()?;
    let (mut account, mut history) = saved.load(&runtime)?;
    match phase {
        SavingsDayEnd::Run => {
            let pending = runtime.pending(&account)?;
            close_day(&runtime, &mut account, &mut history, &pending)?;
        }
        SavingsDayEnd::Preview(target) => {
            let target = match target {
                Some(date) => date,
                None => account.open_day().tomorrow()?,
            };
            if target <= account.open_day() {
                return Err("Target business date must be after the current business date.".into());
            }
            let mut batch = Vec::new();
            while account.open_day() < target {
                let pending = runtime.pending(&account)?;
                close_day(&runtime, &mut account, &mut history, &pending)?;
                batch.push(pending);
            }
            return Ok(json!({
                "pending": serde_json::to_string(&batch)?,
                "snapshot": live_result(&runtime, &account, history)?,
            }));
        }
        SavingsDayEnd::Confirm(serialized) => {
            let batch: Vec<Pending> = serde_json::from_str(serialized)?;
            if batch.is_empty() {
                return Err("The day-end preview contains no days to close.".into());
            }
            for pending in batch {
                close_day(&runtime, &mut account, &mut history, &pending)?;
            }
        }
    }
    live_result(&runtime, &account, history)
}

fn close_day(
    runtime: &AccountTypeRuntime,
    account: &mut LiveAccount,
    history: &mut Journal,
    pending: &Pending,
) -> EngineResult<()> {
    let open = account.open_day();
    runtime.roll(account, pending)?;
    history.record(runtime, account, open, Some(("day_end", open, None)))
}

fn live_result(
    runtime: &AccountTypeRuntime,
    account: &LiveAccount,
    history: Journal,
) -> EngineResult<Value> {
    let state = runtime.save_state(account)?;
    let ledger = history.rows(runtime.product())?;
    let balance = runtime.position(account, "balance")?;
    let accrued = runtime.position(account, "accrued")?;
    let traced = |name| -> EngineResult<Decimal> {
        match ledger
            .last()
            .and_then(|row| row["positions"][name].as_str())
        {
            Some(value) => Ok(value.parse()?),
            None => Ok(Decimal::ZERO),
        }
    };
    if traced("balance")? != balance || traced("accrued")? != accrued {
        return Err(
            "Savings posting history does not reconcile with the account positions.".into(),
        );
    }
    Ok(json!({
        "state": serde_json::to_string(&state)?,
        "history": serde_json::to_string(&history.entries)?,
        "actionDates": history.action_dates,
        "operations": history.operations,
        "productRevision": if state.version == 0 { LEGACY_REVISION } else { CURRENT_REVISION },
        "openDate": account.open_day(),
        "earliestValueDate": state.snapshots.first().map_or(account.open_day(), |(date, _)| *date),
        "ledger": ledger,
        "balance": balance.to_string(),
        "accrued": accrued.to_string(),
    }))
}
