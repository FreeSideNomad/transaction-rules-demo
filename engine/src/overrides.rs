use crate::EngineResult;
use serde::Deserialize;
use transaction_rules::{
    AccountChange, AccountRule, AccountType, Date, RateTier, RuleAction, RuleBody, RuleKind,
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
}

impl Override {
    pub(crate) fn change(
        self,
        product: &AccountType,
        id: String,
        from: Date,
        to: Option<Date>,
        recorded_on: Date,
    ) -> EngineResult<(String, AccountChange)> {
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
        };
        Ok((
            name,
            AccountChange::Attach(AccountRule {
                id,
                effective_from: from,
                effective_to: to,
                recorded_on,
                action,
            }),
        ))
    }
}
