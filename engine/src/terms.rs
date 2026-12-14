use crate::EngineResult;
use serde_json::{Value, json};
use transaction_rules::{AccountCore, AccountTypeRuntime, Date, Source};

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
    Ok(json!({
        "openedOn": account.start_date(),
        "properties": properties,
        "rules": rules,
    }))
}
