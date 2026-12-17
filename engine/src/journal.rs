use crate::EngineResult;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use transaction_rules::{
    AccountType, AccountTypeRuntime, Date, LiveAccount, Op, Transaction, TransactionType,
};

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RecordedOperation {
    kind: String,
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

#[derive(Default, Deserialize, Serialize)]
pub(crate) struct Journal {
    #[serde(rename = "postings")]
    pub(crate) entries: Vec<Transaction>,
    #[serde(default)]
    pub(crate) action_dates: BTreeMap<String, Date>,
    #[serde(default)]
    pub(crate) operations: Vec<RecordedOperation>,
}

/// Every position after each of a forecast's postings, from its starting positions.
///
/// A forecast records every posting it makes, internal ones included, so replaying
/// all of their rules, `Set` too, gives the positions it reached. A journal leaves
/// internal postings out, so only `running_totals` can be followed through one.
pub(crate) struct Replay<'a> {
    product: &'a AccountType,
    positions: Vec<Decimal>,
}

impl<'a> Replay<'a> {
    pub(crate) fn new(product: &'a AccountType, start: &[Decimal]) -> Self {
        let positions = (0..product.positions.len())
            .map(|index| start.get(index).copied().unwrap_or_default())
            .collect();
        Self { product, positions }
    }

    pub(crate) fn post(&mut self, tx_type: &TransactionType, amount: Decimal) -> EngineResult<()> {
        for (op, name) in &tx_type.rules {
            let index = self
                .product
                .positions
                .iter()
                .position(|position| position == name)
                .ok_or("Unknown position in a transaction type.")?;
            let value = &mut self.positions[index];
            *value = match op {
                Op::Credit => value.checked_add(amount),
                Op::Debit => value.checked_sub(amount),
                Op::Set => Some(amount),
                _ => return Err("Unsupported posting rule in a forecast.".into()),
            }
            .ok_or("Position total overflow.")?;
        }
        Ok(())
    }

    pub(crate) fn positions(&self) -> BTreeMap<&'a str, String> {
        self.product
            .positions
            .iter()
            .zip(&self.positions)
            .map(|(name, value)| (name.as_str(), value.to_string()))
            .collect()
    }
}

impl Journal {
    pub(crate) fn record(
        &mut self,
        runtime: &AccountTypeRuntime,
        account: &mut LiveAccount,
        action_date: Date,
        operation: Option<(&str, Date, Option<String>)>,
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
                        .ok_or("Unknown posting type.")?;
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
                kind: kind.to_owned(),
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

/// Running totals, from `start`, of the positions whose every movement is a visible
/// posting: a posting-order total is reconstructible only when all movements of that
/// position are visible and additive. Other positions are left out rather than derived
/// from incomplete data.
pub(crate) fn running_totals<'a>(
    product: &'a AccountType,
    start: impl Fn(usize) -> Decimal,
) -> BTreeMap<&'a str, Decimal> {
    let mut totals: BTreeMap<_, _> = product
        .positions
        .iter()
        .enumerate()
        .map(|(index, name)| (name.as_str(), start(index)))
        .collect();
    for tx_type in &product.transaction_types {
        for (op, name) in &tx_type.rules {
            if tx_type.internal || !matches!(op, Op::Credit | Op::Debit) {
                totals.remove(name.as_str());
            }
        }
    }
    totals
}

/// Moves the running totals by one posting of `tx_type`.
pub(crate) fn run(
    totals: &mut BTreeMap<&str, Decimal>,
    tx_type: &TransactionType,
    amount: Decimal,
) -> EngineResult<()> {
    for (op, name) in &tx_type.rules {
        if let Some(total) = totals.get_mut(name.as_str()) {
            *total = match op {
                Op::Credit => total.checked_add(amount),
                Op::Debit => total.checked_sub(amount),
                _ => None,
            }
            .ok_or("Position total overflow.")?;
        }
    }
    Ok(())
}

impl Journal {
    pub(crate) fn rows(&self, product: &AccountType) -> EngineResult<Vec<Value>> {
        let mut totals = running_totals(product, |_| Decimal::ZERO);
        let mut posting_totals = BTreeMap::new();
        let known_adjustments: BTreeSet<_> = self
            .operations
            .iter()
            .flat_map(|operation| operation.adjustments.keys().map(String::as_str))
            .collect();
        self.entries
            .iter()
            .map(|posting| {
                let tx_type = product
                    .transaction_types
                    .get(usize::from(posting.transaction_type))
                    .ok_or("Unknown posting type.")?;
                run(&mut totals, tx_type, posting.amount)?;
                let positions: BTreeMap<_, _> = totals
                    .iter()
                    .map(|(&name, value)| (name, value.to_string()))
                    .collect();
                let reported: BTreeMap<_, _> = posting
                    .positions_after
                    .iter()
                    .filter_map(|(index, value)| {
                        product
                            .position_name(*index)
                            .map(|name| (name, value.to_string()))
                    })
                    .collect();
                let sequence = posting.sequence.to_string();
                let total = posting_totals
                    .entry((posting.value_date, posting.transaction_type))
                    .or_insert(Decimal::ZERO);
                let previous = *total;
                *total = total
                    .checked_add(posting.amount)
                    .ok_or("Posting total overflow.")?;
                let legacy_adjustment = (posting.adjustment
                    && !known_adjustments.contains(sequence.as_str()))
                .then(|| AdjustmentAmounts {
                    previous_amount: previous.to_string(),
                    recalculated_amount: total.to_string(),
                });
                Ok(json!({
                    "sequence": sequence,
                    "parent": posting.parent.map(|value| value.to_string()),
                    "type": tx_type.name,
                    "actionDate": self.action_dates.get(&sequence),
                    "valueDate": posting.value_date,
                    "amount": posting.amount.to_string(),
                    "adjustment": posting.adjustment,
                    "systemGenerated": posting.system_generated,
                    "frozen": tx_type.frozen,
                "fullPrecision": tx_type.maximum_precision,
                    "positions": positions,
                    "reportedPositions": reported,
                    "legacyAdjustment": legacy_adjustment,
                }))
            })
            .collect()
    }
}
