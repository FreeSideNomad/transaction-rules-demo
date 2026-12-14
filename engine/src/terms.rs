use crate::EngineResult;
use serde_json::{Value, json};
use std::collections::BTreeSet;
use transaction_rules::{
    AccountCore, AccountRule, AccountTypeRuntime, Calendar, Date, RuleAction, RuleBody, Source,
};

fn provenance(source: &Source) -> (&'static str, Option<&String>) {
    match source {
        Source::Product => ("product", None),
        Source::Replaced { id } => ("replacement", Some(id)),
        Source::Added { id } => ("account", Some(id)),
        _ => ("unknown", None),
    }
}

/// The body of the account rule the engine reported for a resolved entry.
fn account_body<'a>(rules: &'a [AccountRule], id: Option<&String>) -> Option<&'a RuleBody> {
    let rule = rules.iter().find(|rule| Some(&rule.id) == id)?;
    match &rule.action {
        RuleAction::Add(body) | RuleAction::Replace(body) => Some(body),
        _ => None,
    }
}

fn effective_rates(
    runtime: &AccountTypeRuntime,
    account: &AccountCore,
    date: Date,
    resolved: &[(String, Source)],
) -> EngineResult<Vec<Value>> {
    resolved
        .iter()
        .map(|(name, source)| {
            let (source, rule_id) = provenance(source);
            let tiers = match account_body(runtime.rules(account), rule_id) {
                Some(RuleBody::Rate { tiers, .. }) => Some(tiers),
                _ => runtime
                    .product()
                    .rates
                    .iter()
                    .find(|rate| rate.name == *name)
                    .and_then(|rate| {
                        rate.tiers
                            .range(..=date)
                            .next_back()
                            .or_else(|| rate.tiers.first_key_value())
                    })
                    .map(|(_, tiers)| tiers),
            }
            .ok_or_else(|| format!("No tiers for the rate table {name}."))?;
            Ok(json!({ "name": name, "source": source, "ruleId": rule_id, "tiers": tiers }))
        })
        .collect()
}

fn calendar_bindings(
    runtime: &AccountTypeRuntime,
    calendars: &[Calendar],
    account: &AccountCore,
    date: Date,
    resolved: &[(String, Source)],
) -> EngineResult<Value> {
    let schedules = resolved
        .iter()
        .map(|(name, source)| {
            let (source, rule_id) = provenance(source);
            let definition = match account_body(runtime.rules(account), rule_id) {
                Some(RuleBody::Schedule { definition, .. }) => Some(definition),
                _ => runtime
                    .product()
                    .schedule_types
                    .iter()
                    .find(|schedule| schedule.name == *name),
            }
            .ok_or_else(|| format!("No definition for the schedule {name}."))?;
            Ok(json!({
                "name": name,
                "source": source,
                "adjustment": definition.business_day_adjustment,
                "scheduleSelection": definition.calendar_names,
                "effective": runtime.effective_calendar_names(account, name, date)?,
            }))
        })
        .collect::<EngineResult<Vec<_>>>()?;
    let mut registered = calendars.iter().collect::<Vec<_>>();
    registered.sort_by_key(|calendar| &calendar.name);
    let registered = registered
        .into_iter()
        .map(|calendar| {
            // Calendar keeps its holidays private; its serialized form lists them.
            let value = serde_json::to_value(calendar)?;
            let holidays = value["holidays"].as_array().map_or(&[][..], Vec::as_slice);
            let dates = holidays.iter().filter_map(|holiday| holiday["value"].as_str());
            Ok(json!({
                "name": calendar.name,
                "holidays": holidays.len(),
                "from": dates.clone().min(),
                "to": dates.max(),
            }))
        })
        .collect::<EngineResult<Vec<_>>>()?;
    Ok(json!({
        "accountSelection": account.calendar_names(),
        "runtimeDefault": runtime.default_calendar_names(),
        "registered": registered,
        "schedules": schedules,
    }))
}

pub(crate) fn inspect(
    runtime: &AccountTypeRuntime,
    calendars: &[Calendar],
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
    let effective_rates = effective_rates(runtime, account, date, &resolved.rates)?;
    let bindings = calendar_bindings(runtime, calendars, account, date, &resolved.schedules)?;
    let calendar_names = calendars
        .iter()
        .map(|calendar| &calendar.name)
        .collect::<BTreeSet<_>>();
    let rules = [
        ("schedule", resolved.schedules),
        ("scheduled_transaction", resolved.scheduled_transactions),
        ("trigger", resolved.triggers),
        ("rate", resolved.rates),
    ]
    .into_iter()
    .flat_map(|(kind, entries)| {
        entries.into_iter().map(move |(name, source)| {
            let (source, rule_id) = provenance(&source);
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
            "calendars": calendar_names,
        },
        "effectiveRates": effective_rates,
        "calendars": bindings,
        "overrides": overrides,
    }))
}
