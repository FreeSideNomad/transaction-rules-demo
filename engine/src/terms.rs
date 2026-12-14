use crate::EngineResult;
use serde_json::{Value, json};
use transaction_rules::{AccountCore, AccountTypeRuntime, Date, RuleAction, RuleBody, Source};

pub(crate) fn inspect(
    runtime: &AccountTypeRuntime,
    account: &AccountCore,
    date: Date,
) -> EngineResult<Value> {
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
    let resolved = runtime.resolved_on(account, date)?;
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
    let product = runtime.product();
    let rates = product
        .rates
        .iter()
        .map(|rate| {
            let active_tiers = rate
                .tiers
                .range(..=date)
                .next_back()
                .or_else(|| rate.tiers.first_key_value());
            json!({ "name": rate.name, "tiers": active_tiers.map(|(_, tiers)| tiers) })
        })
        .collect::<Vec<_>>();
    let targets = product.schedule_types.iter().map(|rule| json!({ "kind": "Schedule", "name": rule.name }))
        .chain(product.scheduled_transactions.iter().map(|rule| json!({
            "kind": "ScheduledTransaction", "name": rule.name, "amountExpression": rule.amount_expression,
        }))).chain(product.triggered_transactions.iter().map(|rule| json!({
            "kind": "Trigger", "name": rule.name, "amountExpression": rule.amount_expression,
        }))).collect::<Vec<_>>();
    let transaction_types = product
        .transaction_types
        .iter()
        .map(|kind| &kind.name)
        .collect::<Vec<_>>();
    let mut schedules = product
        .schedule_types
        .iter()
        .map(|schedule| schedule.name.clone())
        .collect::<Vec<_>>();
    for rule in runtime.rules(account) {
        if let RuleAction::Add(RuleBody::Schedule { definition, .. }) = &rule.action {
            let name = format!("account:{}", definition.name);
            if !schedules.contains(&name) {
                schedules.push(name);
            }
        }
    }
    let overrides = runtime.rules(account).iter().map(|rule| json!({
        "id": rule.id, "name": rule.name(), "from": rule.effective_from, "to": rule.effective_to,
        "active": rule.effective_from <= date && rule.effective_to.is_none_or(|end| date < end),
    })).collect::<Vec<_>>();
    Ok(json!({
        "openedOn": account.start_date(),
        "properties": properties,
        "rules": rules,
        "overrideOptions": {
            "rates": rates,
            "rules": targets,
            "transactionTypes": transaction_types,
            "schedules": schedules,
        },
        "overrides": overrides,
    }))
}
