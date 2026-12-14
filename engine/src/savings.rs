use crate::EngineResult;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use transaction_rules::{
    AccountChange, AccountState, AccountType, AccountTypeRuntime, Date, EndType,
    ExternalTransaction, Frequency, LiveAccount, Op, OpenParams, Pending, PostOutcome,
    ScheduleType, Source, Timing, Transaction,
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
    fn load(self, runtime: &AccountTypeRuntime) -> EngineResult<(LiveAccount, SavingsHistory)> {
        let state: AccountState = serde_json::from_str(&self.state)?;
        if state.version == 0 && state.shape != legacy_product()?.shape_hash() {
            return Err(
                "This savings account does not match the supported legacy revision.".into(),
            );
        }
        Ok((
            runtime.load_state(state)?,
            SavingsHistory {
                entries: serde_json::from_str(&self.history)?,
                action_dates: self.action_dates,
                operations: self.operations,
            },
        ))
    }
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum OperationKind {
    Deposit,
    Withdrawal,
    Margin,
    DayEnd,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct RecordedOperation {
    kind: OperationKind,
    value_date: Date,
    action_date: Date,
    input: Option<String>,
    postings: Vec<String>,
    frozen_postings: Vec<String>,
    adjustments: BTreeMap<String, AdjustmentAmounts>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct AdjustmentAmounts {
    previous_amount: String,
    recalculated_amount: String,
}

#[derive(Default)]
struct SavingsHistory {
    entries: Vec<Transaction>,
    action_dates: BTreeMap<String, Date>,
    operations: Vec<RecordedOperation>,
}

impl SavingsHistory {
    fn record(
        &mut self,
        runtime: &AccountTypeRuntime,
        account: &mut LiveAccount,
        action_date: Date,
        operation: Option<(OperationKind, Date, Option<String>)>,
    ) -> EngineResult<()> {
        let new = runtime.take_postings(account)?;
        if let Some((kind, value_date, input)) = operation {
            let mut adjustments = BTreeMap::new();
            let mut frozen_postings = Vec::new();
            let mut previous_totals = BTreeMap::new();
            if value_date < action_date {
                for posting in self
                    .entries
                    .iter()
                    .filter(|p| (value_date..=action_date).contains(&p.value_date))
                {
                    let ty = runtime
                        .product()
                        .transaction_types
                        .get(usize::from(posting.transaction_type))
                        .ok_or("Unknown savings transaction type.")?;
                    if ty.frozen {
                        frozen_postings.push(posting.sequence.to_string());
                    }
                    let total = previous_totals
                        .entry((posting.value_date, posting.transaction_type))
                        .or_insert(Decimal::ZERO);
                    *total = total
                        .checked_add(posting.amount)
                        .ok_or("Posting total overflow.")?;
                }
            }
            for posting in new.iter().filter(|posting| posting.adjustment) {
                let previous = previous_totals
                    .get(&(posting.value_date, posting.transaction_type))
                    .copied()
                    .unwrap_or_default();
                let recalculated = previous
                    .checked_add(posting.amount)
                    .ok_or("Adjustment total overflow.")?;
                adjustments.insert(
                    posting.sequence.to_string(),
                    AdjustmentAmounts {
                        previous_amount: previous.to_string(),
                        recalculated_amount: recalculated.to_string(),
                    },
                );
            }
            self.operations.push(RecordedOperation {
                kind,
                value_date,
                action_date,
                input,
                postings: new
                    .iter()
                    .map(|posting| posting.sequence.to_string())
                    .collect(),
                frozen_postings,
                adjustments,
            });
        }
        for posting in new {
            self.action_dates
                .insert(posting.sequence.to_string(), action_date);
            self.entries.push(posting);
        }
        Ok(())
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
    fn details(&self) -> (OperationKind, Date, Decimal) {
        match *self {
            Self::Deposit { date, amount } => (OperationKind::Deposit, date, amount),
            Self::Withdrawal { date, amount } => (OperationKind::Withdrawal, date, amount),
            Self::Margin { date, value } => (OperationKind::Margin, date, value),
        }
    }
}

fn legacy_product() -> EngineResult<AccountType> {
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
    Ok(product)
}

fn current_runtime() -> EngineResult<AccountTypeRuntime> {
    let mut product = legacy_product()?;
    product.version = 1;
    product.compatible_versions.push(0);
    // Append so persisted transactions retain their original type indices.
    product
        .add_transaction_type("withdrawal", false)
        .debit("balance")
        .validate(
            "transaction.amount > 0",
            "Withdrawal amount must be positive.",
        )
        .validate(
            "transaction.amount <= account.balance",
            "Insufficient funds on the value date.",
        );
    product.add_constraint(
        "savings_balance",
        "account.balance >= 0",
        "Insufficient funds.",
    );
    Ok(AccountTypeRuntime::new(product)?)
}

pub(crate) fn open_seed() -> EngineResult<Value> {
    let runtime = current_runtime()?;
    let start = "2027-01-01".parse()?;
    let mut account =
        runtime.open_live(OpenParams::new(start).with_property("margin", Decimal::ZERO))?;
    let amount = Decimal::from(10_000);
    post(&runtime, &mut account, "deposit", start, amount, &[])?;
    let mut history = SavingsHistory::default();
    history.record(
        &runtime,
        &mut account,
        start,
        Some((OperationKind::Deposit, start, Some(amount.to_string()))),
    )?;
    for _ in 0..3 {
        let pending = runtime.pending(&account)?;
        close_day(&runtime, &mut account, &mut history, &pending)?;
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
    if opened_on < "2027-01-01".parse()? {
        return Err("The opening date precedes the first published savings rate.".into());
    }
    let mut account =
        runtime.open_live(OpenParams::new(opened_on).with_property("margin", margin))?;
    let mut history = SavingsHistory::default();
    if let Some(amount) = opening_deposit {
        post(&runtime, &mut account, "deposit", opened_on, amount, &[])?;
        history.record(
            &runtime,
            &mut account,
            opened_on,
            Some((OperationKind::Deposit, opened_on, Some(amount.to_string()))),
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
    history: &mut SavingsHistory,
    pending: &Pending,
) -> EngineResult<()> {
    let open = account.open_day();
    runtime.roll(account, pending)?;
    history.record(
        runtime,
        account,
        open,
        Some((OperationKind::DayEnd, open, None)),
    )
}

fn live_result(
    runtime: &AccountTypeRuntime,
    account: &LiveAccount,
    history: SavingsHistory,
) -> EngineResult<Value> {
    let state = runtime.save_state(account)?;
    let product = runtime.product();
    let mut totals: BTreeMap<_, _> = product
        .positions
        .iter()
        .map(|name| (name.as_str(), Decimal::ZERO))
        .collect();
    let mut ledger = Vec::with_capacity(history.entries.len());
    let known_adjustments: BTreeSet<_> = history
        .operations
        .iter()
        .flat_map(|operation| operation.adjustments.keys().map(String::as_str))
        .collect();
    let mut posted_totals = BTreeMap::new();
    // Adjustment amounts are additive deltas in posting order. The engine's
    // positions_after fields can instead reflect the completed value-date replay.
    for entry in &history.entries {
        let transaction_type = product
            .transaction_types
            .get(usize::from(entry.transaction_type))
            .ok_or("Unknown savings transaction type.")?;
        for (operation, name) in &transaction_type.rules {
            let total = totals
                .get_mut(name.as_str())
                .ok_or("Unknown savings position.")?;
            *total = match operation {
                Op::Credit => total.checked_add(entry.amount),
                Op::Debit => total.checked_sub(entry.amount),
                _ => return Err("Savings position traces require additive postings.".into()),
            }
            .ok_or("Savings position trace overflow.")?;
        }
        let positions: BTreeMap<_, _> = totals
            .iter()
            .map(|(&name, value)| (name, value.to_string()))
            .collect();
        let sequence = entry.sequence.to_string();
        let total = posted_totals
            .entry((entry.value_date, entry.transaction_type))
            .or_insert(Decimal::ZERO);
        let previous_total = *total;
        *total = total
            .checked_add(entry.amount)
            .ok_or("Posting total overflow.")?;
        // Older savings records have complete scheduled postings, but didn't
        // store the breakdown. Reconstruct the amounts without guessing the cause.
        let legacy_adjustment = (entry.adjustment
            && !known_adjustments.contains(sequence.as_str()))
        .then(|| AdjustmentAmounts {
            previous_amount: previous_total.to_string(),
            recalculated_amount: total.to_string(),
        });
        ledger.push(json!({
            "sequence": sequence,
            "parent": entry.parent.map(|value| value.to_string()),
            "valueDate": entry.value_date,
            "actionDate": history.action_dates.get(&sequence),
            "type": transaction_type.name,
            "amount": entry.amount.to_string(),
            "adjustment": entry.adjustment,
            "legacyAdjustment": legacy_adjustment,
            "systemGenerated": entry.system_generated,
            "frozen": transaction_type.frozen,
            "positions": positions,
        }));
    }
    let balance = runtime.position(account, "balance")?;
    let accrued = runtime.position(account, "accrued")?;
    if totals.get("balance") != Some(&balance) || totals.get("accrued") != Some(&accrued) {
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
