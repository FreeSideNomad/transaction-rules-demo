use crate::EngineResult;
use serde::Deserialize;
use transaction_rules::{
    AccountChange, AccountRule, AccountType, Date, RateTier, RuleAction, RuleBody, RuleKind,
    ScheduleType, ScheduledTransaction, Timing, TriggeredTransaction,
};

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub(crate) enum Override {
    Rate {
        name: String,
        tiers: Vec<RateTier>,
    },
    ReplaceAmount {
        kind: RuleKind,
        name: String,
        amount_expression: String,
    },
    Suppress {
        kind: RuleKind,
        name: String,
    },
    AddRate {
        name: String,
        tiers: Vec<RateTier>,
    },
    AddSchedule {
        definition: ScheduleType,
    },
    AddScheduledTransaction {
        name: String,
        schedule: Option<String>,
        new_schedule: Option<ScheduleType>,
        timing: Timing,
        transaction_type: String,
        amount_expression: String,
    },
    AddTrigger {
        name: String,
        trigger: String,
        generated: String,
        amount_expression: String,
    },
}

fn check_added_name<'a>(
    name: &str,
    label: &str,
    mut product_names: impl Iterator<Item = &'a String>,
) -> EngineResult<()> {
    if name.trim().is_empty() || name.contains(':') {
        return Err("Enter a rule name without a colon.".into());
    }
    if product_names.any(|existing| existing == name) {
        return Err(
            format!("The product already has a {label} named {name}. Replace it instead.").into(),
        );
    }
    Ok(())
}

fn check_schedule_covers(
    rules: &[AccountRule],
    name: &str,
    from: Date,
    to: Option<Date>,
) -> EngineResult<()> {
    let covered = rules.iter().any(|rule| {
        matches!(&rule.action, RuleAction::Add(RuleBody::Schedule { definition, .. }) if definition.name == name)
            && rule.effective_from <= from
            && rule
                .effective_to
                .is_none_or(|end| to.is_some_and(|to| to <= end))
    });
    if covered {
        Ok(())
    } else {
        Err(format!("The schedule {name} does not cover this effective period.").into())
    }
}

fn add_schedule(product: &AccountType, definition: ScheduleType) -> EngineResult<RuleAction> {
    check_added_name(
        &definition.name,
        "schedule",
        product.schedule_types.iter().map(|rule| &rule.name),
    )?;
    Ok(RuleAction::Add(RuleBody::Schedule {
        definition,
        evaluated: None,
    }))
}

impl Override {
    pub(crate) fn change(
        self,
        product: &AccountType,
        rules: &[AccountRule],
        id: String,
        from: Date,
        to: Option<Date>,
        recorded_on: Date,
    ) -> EngineResult<(String, Vec<AccountChange>)> {
        let attach = |id, action| {
            AccountChange::Attach(AccountRule {
                id,
                effective_from: from,
                effective_to: to,
                recorded_on,
                action,
            })
        };
        let mut changes = Vec::new();
        let (name, action) = match self {
            Self::Rate { name, tiers } => {
                let action = RuleAction::Replace(RuleBody::Rate {
                    name: name.clone(),
                    tiers,
                });
                (name, action)
            }
            Self::ReplaceAmount {
                kind,
                name,
                amount_expression,
            } => {
                let body = match kind {
                    RuleKind::ScheduledTransaction => {
                        let mut rule = product
                            .scheduled_transactions
                            .iter()
                            .find(|rule| rule.name == name)
                            .ok_or("Unknown scheduled transaction.")?
                            .clone();
                        rule.amount_expression = amount_expression;
                        RuleBody::ScheduledTransaction(rule)
                    }
                    RuleKind::Trigger => {
                        let mut rule = product
                            .triggered_transactions
                            .iter()
                            .find(|rule| rule.name == name)
                            .ok_or("Unknown trigger.")?
                            .clone();
                        rule.amount_expression = amount_expression;
                        RuleBody::Trigger(rule)
                    }
                    _ => {
                        return Err(
                            "Only scheduled transactions and triggers have an amount formula."
                                .into(),
                        );
                    }
                };
                (name, RuleAction::Replace(body))
            }
            Self::Suppress { kind, name } => {
                if kind == RuleKind::Rate {
                    return Err("Replace the rate table to change its rates.".into());
                }
                let action = RuleAction::Suppress {
                    kind,
                    name: name.clone(),
                };
                (name, action)
            }
            Self::AddRate { name, tiers } => {
                check_added_name(
                    &name,
                    "rate table",
                    product.rates.iter().map(|rule| &rule.name),
                )?;
                // Formulas read the table as accountRate.<name>.
                if name.starts_with(|first: char| first.is_ascii_digit())
                    || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
                {
                    return Err("Rate table names may use only letters, digits and underscores, and cannot start with a digit.".into());
                }
                let action = RuleAction::Add(RuleBody::Rate {
                    name: name.clone(),
                    tiers,
                });
                (name, action)
            }
            Self::AddSchedule { definition } => {
                (definition.name.clone(), add_schedule(product, definition)?)
            }
            Self::AddScheduledTransaction {
                name,
                schedule,
                new_schedule,
                timing,
                transaction_type,
                amount_expression,
            } => {
                check_added_name(
                    &name,
                    "scheduled posting",
                    product.scheduled_transactions.iter().map(|rule| &rule.name),
                )?;
                let schedule = match (schedule, new_schedule) {
                    (Some(schedule), None) => {
                        if let Some(name) = schedule.strip_prefix("account:") {
                            check_schedule_covers(rules, name, from, to)?;
                        }
                        schedule
                    }
                    (None, Some(definition)) => {
                        let schedule = format!("account:{}", definition.name);
                        changes.push(attach(
                            format!("{id}:schedule"),
                            add_schedule(product, definition)?,
                        ));
                        schedule
                    }
                    _ => {
                        return Err(
                            "Choose exactly one of an existing schedule or a new one.".into()
                        );
                    }
                };
                let body = RuleBody::ScheduledTransaction(ScheduledTransaction {
                    name: name.clone(),
                    schedule,
                    timing,
                    transaction_type,
                    amount_expression,
                });
                (name, RuleAction::Add(body))
            }
            Self::AddTrigger {
                name,
                trigger,
                generated,
                amount_expression,
            } => {
                check_added_name(
                    &name,
                    "trigger",
                    product.triggered_transactions.iter().map(|rule| &rule.name),
                )?;
                let body = RuleBody::Trigger(TriggeredTransaction {
                    name: name.clone(),
                    trigger,
                    generated,
                    amount_expression,
                });
                (name, RuleAction::Add(body))
            }
        };
        changes.push(attach(id, action));
        Ok((name, changes))
    }
}
