use crate::{EngineResult, journal::Journal};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use transaction_rules::{
    AccountChange, AccountCore, AccountState, AccountType, AccountTypeRuntime, Calendar,
    ChangeableAccount, Date,
    ExternalTransaction, ForecastAccount, LiveAccount, Op, OpenParams, PostOutcome, RuntimeBuilder,
    Timing, Transaction,
    Value as RuleValue, per_account,
};

/// Goal Saver's per-account loyalty input (PRODUCTS.md #4). The engine does not
/// serialize extensions, so the adapter stores them with the account and
/// re-inserts them on every restore.
#[derive(Debug, Clone)]
struct CustomerTier {
    loyalty_boost: Decimal,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq)]
pub(crate) struct Extensions {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    customer: Option<CustomerExtension>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
struct CustomerExtension {
    loyalty_boost: Decimal,
}

impl Extensions {
    fn is_empty(&self) -> bool {
        self.customer.is_none()
    }

    fn attach_live(&self, account: &mut LiveAccount) {
        if let Some(customer) = &self.customer {
            account.insert_extension(CustomerTier {
                loyalty_boost: customer.loyalty_boost,
            });
        }
    }

    fn attach_forecast(&self, account: &mut ForecastAccount) {
        if let Some(customer) = &self.customer {
            account.insert_extension(CustomerTier {
                loyalty_boost: customer.loyalty_boost,
            });
        }
    }
}

#[allow(dead_code)] // used by the Goal Saver tests
/// Test helper: give a live account the customer tier the way a restore does.
#[cfg(test)]
pub(crate) fn attach_customer_tier(account: &mut LiveAccount, loyalty_boost: Decimal) {
    Extensions {
        customer: Some(CustomerExtension { loyalty_boost }),
    }
    .attach_live(account);
}

#[derive(Deserialize)]
pub(crate) struct ProductConfiguration {
    #[serde(flatten)]
    pub(crate) product: AccountType,
    #[serde(default)]
    pub(crate) replay_minimums: BTreeMap<String, Decimal>,
    #[serde(default)]
    pub(crate) calendars: Vec<Calendar>,
}

pub(crate) fn build_runtime(product: AccountType, calendars: &[Calendar]) -> EngineResult<AccountTypeRuntime> {
    let mut builder = AccountTypeRuntime::builder(product);
    // The engine allows one is_default calendar; a joint default (US and DE) is
    // declared through default_calendars instead, so the flags are lifted here.
    let mut defaults = Vec::new();
    for calendar in calendars {
        let mut calendar = calendar.clone();
        if calendar.is_default {
            defaults.push(calendar.name.clone());
            calendar.is_default = false;
        }
        builder = builder.calendar(calendar);
    }
    if !defaults.is_empty() {
        builder = builder.default_calendars(defaults);
    }
    Ok(with_extensions(builder).build()?)
}

/// The extension fields `with_extensions` registers, for the expression palette.
pub(crate) const EXTENSION_FIELDS: &[(&str, &str)] = &[(
    "customer.loyalty_boost",
    "Per-account loyalty boost, an input every account must then be opened with (extensions.customer)",
)];

/// Registers the per-account extension namespaces every runtime offers, so
/// expressions compile the same when published and when checked one by one.
pub(crate) fn with_extensions(builder: RuntimeBuilder) -> RuntimeBuilder {
    builder.namespace(
        per_account::<CustomerTier>("customer").field("loyalty_boost", |tier: &CustomerTier| {
            Ok(RuleValue::Num(tier.loyalty_boost))
        }),
    )
}

/// The engine model and calendars of a stored configuration, read the way
/// every request reads them.
#[cfg(test)]
pub(crate) fn configuration_parts(value: &Value) -> EngineResult<(AccountType, Vec<Calendar>)> {
    let configuration: ProductConfiguration = serde_json::from_value(value.clone())?;
    check_replay_positions(&configuration.product, &configuration.replay_minimums)?;
    Ok((configuration.product, configuration.calendars))
}

fn check_replay_positions(
    product: &AccountType,
    minimums: &BTreeMap<String, Decimal>,
) -> EngineResult<()> {
    for name in minimums.keys() {
        if !product.positions.contains(name)
            || product.transaction_types.iter().any(|kind| {
                kind.rules.iter().any(|(op, position)| {
                    position == name && (kind.internal || !matches!(op, Op::Credit | Op::Debit))
                })
            })
        {
            return Err(
                format!("Replay minimum requires a visible additive position: {name}.").into(),
            );
        }
    }
    Ok(())
}

fn enforce_replay_minimums(
    product: &AccountType,
    journal: &Journal,
    from: Date,
    minimums: &BTreeMap<String, Decimal>,
) -> EngineResult<()> {
    if minimums.is_empty() {
        return Ok(());
    }
    let mut postings = journal.entries.iter().collect::<Vec<_>>();
    postings.sort_by_key(|posting| posting.value_date);
    let mut balances: BTreeMap<&str, Decimal> = minimums
        .keys()
        .map(|name| (name.as_str(), Decimal::ZERO))
        .collect();
    for posting in postings {
        let kind = product
            .transaction_types
            .get(usize::from(posting.transaction_type))
            .ok_or("Unknown posting type.")?;
        for (op, name) in &kind.rules {
            if let Some(balance) = balances.get_mut(name.as_str()) {
                *balance = match op {
                    Op::Credit => balance.checked_add(posting.amount),
                    Op::Debit => balance.checked_sub(posting.amount),
                    _ => None,
                }
                .ok_or("Replay position total overflow.")?;
                if posting.value_date >= from && *balance < minimums[name] {
                    return Err(format!(
                        "Insufficient funds on {}: {name} falls below its configured minimum.",
                        posting.value_date
                    )
                    .into());
                }
            }
        }
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum Mode {
    Live,
    Forecast,
}

#[derive(Deserialize)]
struct OpeningPosting {
    transaction_type: String,
    amount: Decimal,
}

#[derive(Deserialize)]
pub(crate) struct OpenInputs {
    mode: Mode,
    #[serde(default = "default_currency")]
    currency: String,
    opened_on: Date,
    #[serde(default)]
    properties: BTreeMap<String, Decimal>,
    #[serde(default)]
    dates: BTreeMap<String, Date>,
    #[serde(default)]
    extensions: Extensions,
    opening_posting: Option<OpeningPosting>,
    #[serde(default)]
    calendars: Vec<String>,
}

impl OpenInputs {
    pub(crate) fn params(&self) -> OpenParams {
        let mut params = OpenParams::new(self.opened_on);
        for (name, value) in &self.properties {
            params = params.with_property(name, *value);
        }
        for (name, value) in &self.dates {
            params = params.with_date(name, *value);
        }
        params.calendar_names = self.calendars.clone();
        params
    }

    pub(crate) fn opening_transaction(&self) -> Option<ExternalTransaction> {
        self.opening_posting
            .as_ref()
            .map(|posting| ExternalTransaction {
                transaction_type: posting.transaction_type.clone(),
                amount: posting.amount,
                value_date: self.opened_on,
            })
    }
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub(crate) enum AccountAction {
    Post(ExternalTransaction),
    Override {
        id: String,
        from: Date,
        to: Option<Date>,
        change: Box<crate::overrides::Override>,
    },
    Property {
        name: String,
        from: Date,
        value: Decimal,
    },
    Date {
        name: String,
        from: Date,
        value: Date,
    },
    Advance {
        to: Date,
    },
    Forecast {
        to: Date,
    },
    Solve {
        from: Date,
        fixed: BTreeMap<Date, Decimal>,
        adjust_final: bool,
        #[serde(default)]
        fixed_instalments: Vec<FixedInstalments>,
    },
}

#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum InstalmentEnd {
    First,
    Last,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct FixedInstalments {
    at: InstalmentEnd,
    #[serde(default = "one")]
    count: usize,
    amount: Decimal,
}

fn one() -> usize {
    1
}

#[derive(Deserialize, Serialize)]
struct StoredAccount {
    product_revision: String,
    #[serde(default = "default_currency")]
    currency: String,
    #[serde(default, skip_serializing_if = "Extensions::is_empty")]
    extensions: Extensions,
    #[serde(flatten)]
    account: StoredMode,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "mode", rename_all = "snake_case")]
enum StoredMode {
    Live {
        snapshot: Box<AccountState>,
        #[serde(flatten)]
        journal: Journal,
        #[serde(default, skip_serializing_if = "BTreeSet::is_empty")]
        fixed_dates: BTreeSet<Date>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        adjusted_on: Option<Date>,
    },
    Forecast {
        snapshot: Box<ForecastAccount>,
        #[serde(default)]
        fixed_dates: BTreeSet<Date>,
        #[serde(default)]
        adjusted_on: Option<Date>,
    },
}

fn default_currency() -> String {
    "USD".into()
}

fn is_external(product: &AccountType, name: &str) -> bool {
    product
        .transaction_types
        .iter()
        .any(|kind| kind.name == name && !kind.internal)
        && !product
            .scheduled_transactions
            .iter()
            .any(|rule| rule.transaction_type == name)
        && !product
            .triggered_transactions
            .iter()
            .any(|rule| rule.generated == name)
        && !product
            .instalment
            .as_ref()
            .is_some_and(|rule| rule.transaction_type == name)
}

fn require_external(product: &AccountType, name: &str) -> EngineResult<()> {
    if is_external(product, name) {
        Ok(())
    } else {
        Err(format!("Transaction type {name} is unavailable for external posting.").into())
    }
}

pub(crate) fn describe(configuration: ProductConfiguration) -> EngineResult<Value> {
    check_replay_positions(&configuration.product, &configuration.replay_minimums)?;
    let runtime = build_runtime(configuration.product, &configuration.calendars)?;
    let product = runtime.product();
    let calculates_instalments = product.instalment.is_some();
    let transaction_types = product
        .transaction_types
        .iter()
        .filter(|transaction| is_external(product, &transaction.name))
        .map(|transaction| &transaction.name)
        .collect::<Vec<_>>();
    Ok(json!({
        "name": product.name,
        "positions": product.positions,
        "properties": product.properties,
        "dates": product.dates,
        "modes": ["live", "forecast"],
        "transactionTypes": transaction_types,
        "calendars": configuration.calendars.iter().map(|calendar| &calendar.name).collect::<BTreeSet<_>>(),
        "capabilities": {
            "backValuationDays": product.max_back_value_days,
            "instalments": calculates_instalments,
        },
    }))
}

pub(crate) fn open(
    configuration: ProductConfiguration,
    product_revision: String,
    inputs: OpenInputs,
) -> EngineResult<Value> {
    let runtime = build_runtime(configuration.product, &configuration.calendars)?;
    if inputs.currency.len() != 3
        || !inputs
            .currency
            .bytes()
            .all(|letter| letter.is_ascii_uppercase())
    {
        return Err("Enter a three-letter currency code.".into());
    }
    let params = inputs.params();
    let account = match inputs.mode {
        Mode::Live => {
            let mut account = runtime.open_live(params)?;
            inputs.extensions.attach_live(&mut account);
            if let Some(transaction) = inputs.opening_transaction() {
                require_external(runtime.product(), &transaction.transaction_type)?;
                match runtime.post(&mut account, &transaction)? {
                    PostOutcome::Posted => {}
                    PostOutcome::Rejected { reason, .. } => return Err(reason.into()),
                    _ => return Err("The opening transaction did not complete.".into()),
                }
            }
            let mut journal = Journal::default();
            journal.record(&runtime, &mut account, inputs.opened_on, None)?;
            StoredMode::Live {
                snapshot: Box::new(runtime.save_state(&account)?),
                journal,
                fixed_dates: BTreeSet::new(),
                adjusted_on: None,
            }
        }
        Mode::Forecast => {
            if inputs.opening_posting.is_some() {
                return Err("Use planned transactions when running a forecast.".into());
            }
            let mut account = runtime.open(params)?;
            inputs.extensions.attach_forecast(&mut account);
            StoredMode::Forecast {
                snapshot: Box::new(account),
                fixed_dates: BTreeSet::new(),
                adjusted_on: None,
            }
        }
    };
    view(
        &runtime,
        StoredAccount {
            product_revision,
            currency: inputs.currency,
            extensions: inputs.extensions,
            account,
        },
    )
}

pub(crate) fn inspect(
    configuration: ProductConfiguration,
    product_revision: &str,
    serialized: &str,
) -> EngineResult<Value> {
    view(
        &build_runtime(configuration.product, &configuration.calendars)?,
        restore(product_revision, serialized)?,
    )
}

pub(crate) fn inspect_terms(
    configuration: ProductConfiguration,
    revision: &str,
    state: &str,
    date: Date,
) -> EngineResult<Value> {
    let runtime = build_runtime(configuration.product, &configuration.calendars)?;
    let calendars = &configuration.calendars;
    let stored = restore(revision, state)?;
    match stored.account {
        StoredMode::Live { snapshot, .. } => {
            let mut account = runtime.load_state(*snapshot)?;
            stored.extensions.attach_live(&mut account);
            crate::terms::inspect(&runtime, calendars, &*account, date)
        }
        StoredMode::Forecast { snapshot, .. } => {
            let mut account = runtime.reopen(*snapshot)?;
            stored.extensions.attach_forecast(&mut account);
            crate::terms::inspect(&runtime, calendars, &*account, date)
        }
    }
}

/// What an account's chart needs from the engine, computed on a copy that is never stored:
/// the opening and business dates, the chart's last date, the `limit` property's value on
/// the business date, and the postings a forecast through the last date makes. The last
/// date is the value of the `until` date (the last one in effect), or the last scheduled
/// instalment if a business-day rule moves it later; without a value, the chart is
/// open-ended. Projected postings carry the running totals of the positions they can
/// derive, from the positions the forecast starts with; nothing else reports them, since
/// the engine reports positions after a posting only for live postings.
pub(crate) fn chart(
    configuration: ProductConfiguration,
    product_revision: &str,
    serialized: &str,
    until: Option<&str>,
    limit: Option<&str>,
) -> EngineResult<Value> {
    let runtime = build_runtime(configuration.product, &configuration.calendars)?;
    let stored = restore(product_revision, serialized)?;
    let (opened, business, last_instalment, mut copy) = match stored.account {
        StoredMode::Live { snapshot, .. } => {
            let mut account = runtime.load_state(*snapshot)?;
            stored.extensions.attach_live(&mut account);
            let last_instalment = runtime.instalments(&account).last().map(|(date, _)| *date);
            let copy = runtime.projection(&account)?;
            (
                account.start_date(),
                Some(account.open_day()),
                last_instalment,
                copy,
            )
        }
        StoredMode::Forecast { snapshot, .. } => {
            let mut account = runtime.reopen(*snapshot)?;
            stored.extensions.attach_forecast(&mut account);
            let last_instalment = runtime.instalments(&account).last().map(|(date, _)| *date);
            (account.start_date(), None, last_instalment, account)
        }
    };
    let product = runtime.product();
    let through = match until {
        Some(name) => date_value(product, &copy, name)?
            .map(|until| last_instalment.map_or(until, |due| due.max(until))),
        None => None,
    };
    let at = business.unwrap_or(opened);
    let limit = limit
        .map(|name| property_value(product, &copy, name, at))
        .transpose()?;
    let mut postings = Vec::new();
    let mut horizon = None;
    if let Some(to) = through.filter(|to| *to > at) {
        // A live projection resumes from today's positions; a forecast account starts
        // over from its start date with zero balances.
        let start = match business {
            Some(_) => copy.positions().to_vec(),
            None => Vec::new(),
        };
        // `forecast` stops before the end of `to`'s day. As the solver does, an end-of-day
        // instalment includes that day's end, and so does a type without an instalment,
        // whose maturity postings (a deposit's payout, say) come at the end of the day:
        // run one day further and keep what is dated on or before `to`. A start-of-day
        // instalment's last one repays the balance at the start of the day; the end of that
        // day would capitalise interest the solver does not count.
        let end_of_day = product
            .instalment
            .as_ref()
            .is_none_or(|instalment| instalment.timing == Timing::EndOfDay);
        let run_to = if end_of_day { next_day(to)? } else { to };
        runtime.forecast(&mut copy, run_to)?;
        horizon = Some(run_to);
        let mut totals = crate::journal::running_totals(product, |index| {
            start.get(index).copied().unwrap_or_default()
        });
        let transactions: Vec<_> = copy
            .transactions()
            .iter()
            .filter(|posting| posting.value_date <= to)
            .cloned()
            .collect();
        postings = posting_rows(&runtime, &transactions)?;
        for (row, posting) in postings.iter_mut().zip(&transactions) {
            let tx_type = product
                .transaction_types
                .get(usize::from(posting.transaction_type))
                .ok_or("Unknown transaction type in account history.")?;
            crate::journal::run(&mut totals, tx_type, posting.amount)?;
            row["positions"] = json!(
                totals
                    .iter()
                    .map(|(name, value)| (*name, value.to_string()))
                    .collect::<BTreeMap<_, _>>()
            );
        }
    }
    Ok(json!({
        "openedOn": opened,
        "businessDate": business,
        "through": through,
        "horizon": horizon,
        "limit": limit.map(|value| value.to_string()),
        "postings": postings,
    }))
}

/// The value the date `name` ends up with: the last of its value-dated series, else the
/// value in effect on the start date; `None` when the account gives it no value.
fn date_value(
    product: &AccountType,
    account: &AccountCore,
    name: &str,
) -> EngineResult<Option<Date>> {
    let index = product
        .dates
        .iter()
        .position(|date| date == name)
        .ok_or_else(|| format!("Unknown date '{name}'."))?;
    let dated = account
        .dated_dates()
        .get(index)
        .and_then(Option::as_ref)
        .and_then(|series| series.values().next_back().copied());
    Ok(dated.or_else(|| account.dates().get(index).copied()))
}

/// `date_value` for a date the account was given no value for: the account's type with
/// one more date than the account holds.
#[cfg(test)]
pub(crate) fn value_of_an_unset_date(
    configuration: ProductConfiguration,
    product_revision: &str,
    serialized: &str,
) -> EngineResult<Option<Date>> {
    let runtime = build_runtime(configuration.product, &configuration.calendars)?;
    let StoredMode::Live { snapshot, .. } = restore(product_revision, serialized)?.account else {
        return Err("A live account is needed.".into());
    };
    let account = runtime.load_state(*snapshot)?;
    let mut product = runtime.product().clone();
    product.dates.push("unset".into());
    date_value(&product, &account, "unset")
}

/// The value of the property `name` in effect on `at`.
fn property_value(
    product: &AccountType,
    account: &AccountCore,
    name: &str,
    at: Date,
) -> EngineResult<Decimal> {
    let index = product
        .properties
        .iter()
        .position(|property| property == name)
        .ok_or_else(|| format!("Unknown property '{name}'."))?;
    if let Some(series) = account
        .dated_properties()
        .get(index)
        .and_then(Option::as_ref)
    {
        let value = series
            .range(..=at)
            .next_back()
            .or_else(|| series.iter().next())
            .map(|(_, value)| *value);
        if let Some(value) = value {
            return Ok(value);
        }
    }
    account
        .properties()
        .get(index)
        .copied()
        .ok_or_else(|| format!("The account has no property '{name}'.").into())
}

fn restore(product_revision: &str, serialized: &str) -> EngineResult<StoredAccount> {
    let stored: StoredAccount = serde_json::from_str(serialized)?;
    if stored.product_revision != product_revision {
        return Err("The account belongs to a different Account Type revision.".into());
    }
    Ok(stored)
}

pub(crate) fn preview(
    configuration: ProductConfiguration,
    product_revision: &str,
    serialized: &str,
    action: AccountAction,
) -> EngineResult<Value> {
    let runtime = build_runtime(configuration.product, &configuration.calendars)?;
    let mut stored = restore(product_revision, serialized)?;
    let projection = apply(&runtime, &configuration.replay_minimums, &mut stored, action)?;
    let mut result = view(&runtime, stored)?;
    if let Some(projection) = projection {
        result["projection"] = projection;
    }
    Ok(result)
}

/// Runs `actions` in order on one runtime and one restored account, and renders the view
/// once at the end. Seeding uses it: a demo account's history is dozens of actions, and
/// rebuilding the runtime and re-rendering the journal after each one is most of the cost.
pub(crate) fn preview_all(
    configuration: ProductConfiguration,
    product_revision: &str,
    serialized: &str,
    actions: Vec<AccountAction>,
) -> EngineResult<Value> {
    let runtime = build_runtime(configuration.product, &configuration.calendars)?;
    let mut stored = restore(product_revision, serialized)?;
    let mut projection = None;
    for action in actions {
        projection = apply(&runtime, &configuration.replay_minimums, &mut stored, action)?;
    }
    let mut result = view(&runtime, stored)?;
    if let Some(projection) = projection {
        result["projection"] = projection;
    }
    Ok(result)
}

/// Applies one action to a stored account; returns the action's projection, if any.
fn apply(
    runtime: &AccountTypeRuntime,
    replay_minimums: &BTreeMap<String, Decimal>,
    stored: &mut StoredAccount,
    action: AccountAction,
) -> EngineResult<Option<Value>> {
    let runtime = runtime;
    let mut projection = None;
    match (&mut stored.account, action) {
        (
            StoredMode::Live {
                snapshot,
                journal,
                fixed_dates,
                adjusted_on,
            },
            action,
        ) => {
            let mut account = runtime.load_state((**snapshot).clone())?;
            stored.extensions.attach_live(&mut account);
            let action_date = account.open_day();
            match action {
                AccountAction::Post(transaction) => {
                    require_external(runtime.product(), &transaction.transaction_type)?;
                    let outcome = if transaction.value_date < account.open_day() {
                        {
                            let window = journal
                                .entries
                                .iter()
                                .filter(|posting| {
                                    (transaction.value_date..=action_date)
                                        .contains(&posting.value_date)
                                })
                                .cloned()
                                .collect::<Vec<_>>();
                            runtime.post_back_valued(&mut account, &transaction, &window)?
                        }
                    } else {
                        runtime.post(&mut account, &transaction)?
                    };
                    match outcome {
                        PostOutcome::Posted => {}
                        PostOutcome::Rejected { reason, .. } => return Err(reason.into()),
                        _ => return Err("The transaction did not complete.".into()),
                    }
                    journal.record(
                        &runtime,
                        &mut account,
                        action_date,
                        Some((
                            &transaction.transaction_type,
                            transaction.value_date,
                            Some(transaction.amount.to_string()),
                        )),
                    )?;
                    if transaction.value_date < action_date {
                        enforce_replay_minimums(
                            runtime.product(),
                            journal,
                            transaction.value_date,
                            replay_minimums,
                        )?;
                    }
                }
                AccountAction::Property { name, from, value } => {
                    let history = journal
                        .entries
                        .iter()
                        .filter(|posting| (from..=action_date).contains(&posting.value_date))
                        .cloned()
                        .collect::<Vec<_>>();
                    let applied = runtime.apply_changes(
                        &mut account,
                        &[AccountChange::Property {
                            name: name.clone(),
                            from,
                            value,
                        }],
                        &history,
                    )?;
                    journal.record(
                        &runtime,
                        &mut account,
                        action_date,
                        Some((&name, from, Some(value.to_string()))),
                    )?;
                    retain_existing_slots(runtime, &account, fixed_dates);
                    if applied.solved.is_some() {
                        projection = Some(resolve_live_after_change(
                            runtime,
                            &mut account,
                            action_date,
                            fixed_dates,
                            adjusted_on,
                            from,
                        )?);
                    }
                }
                AccountAction::Date { name, from, value } => {
                    let history = journal
                        .entries
                        .iter()
                        .filter(|posting| (from..=action_date).contains(&posting.value_date))
                        .cloned()
                        .collect::<Vec<_>>();
                    let applied = runtime.apply_changes(
                        &mut account,
                        &[AccountChange::Date {
                            name: name.clone(),
                            from,
                            value,
                        }],
                        &history,
                    )?;
                    journal.record(
                        &runtime,
                        &mut account,
                        action_date,
                        Some((&name, from, Some(value.to_string()))),
                    )?;
                    retain_existing_slots(runtime, &account, fixed_dates);
                    if applied.solved.is_some() {
                        projection = Some(resolve_live_after_change(
                            runtime,
                            &mut account,
                            action_date,
                            fixed_dates,
                            adjusted_on,
                            from,
                        )?);
                    }
                }
                AccountAction::Override {
                    id,
                    from,
                    to,
                    change,
                } => {
                    let (name, changes) = change.change(
                        runtime.product(),
                        runtime.rules(&account),
                        id,
                        from,
                        to,
                        action_date,
                    )?;
                    let history = journal
                        .entries
                        .iter()
                        .filter(|posting| (from..=action_date).contains(&posting.value_date))
                        .cloned()
                        .collect::<Vec<_>>();
                    let applied = runtime.apply_changes(&mut account, &changes, &history)?;
                    runtime.check_rules(
                        runtime.rules(&account),
                        account.calendar_names(),
                    )?;
                    journal.record(
                        &runtime,
                        &mut account,
                        action_date,
                        Some((&name, from, None)),
                    )?;
                    retain_existing_slots(runtime, &account, fixed_dates);
                    if applied.solved.is_some() {
                        projection = Some(resolve_live_after_change(
                            runtime,
                            &mut account,
                            action_date,
                            fixed_dates,
                            adjusted_on,
                            from,
                        )?);
                    }
                    if from < action_date {
                        enforce_replay_minimums(
                            runtime.product(),
                            journal,
                            from,
                            replay_minimums,
                        )?;
                    }
                }
                AccountAction::Advance { to } => {
                    if to <= action_date {
                        return Err(
                            "Target business date must be after the current business date.".into(),
                        );
                    }
                    while account.open_day() < to {
                        let day = account.open_day();
                        let pending = runtime.pending(&account)?;
                        runtime.roll(&mut account, &pending)?;
                        journal.record(
                            &runtime,
                            &mut account,
                            day,
                            Some(("day_end", day, None)),
                        )?;
                    }
                }
                AccountAction::Solve {
                    from,
                    fixed,
                    adjust_final,
                    fixed_instalments,
                } => {
                    let solved = solve_slots(
                        runtime,
                        &mut account,
                        Some(action_date),
                        fixed_dates,
                        adjusted_on,
                        from,
                        fixed,
                        adjust_final,
                        fixed_instalments,
                    )?;
                    let solve = Some(("solve", from, None));
                    journal.record(runtime, &mut account, action_date, solve)?;
                    projection = Some(solved);
                }
                AccountAction::Forecast { to } => {
                    if to <= action_date {
                        return Err("Forecast through a date after the business date.".into());
                    }
                    let mut copy = runtime.projection(&account)?;
                    runtime.forecast(&mut copy, to)?;
                    projection = Some(json!({
                        "through": to,
                        "positions": positions(runtime, &copy),
                        "postings": posting_rows(runtime, copy.transactions())?,
                    }));
                }
            }
            **snapshot = runtime.save_state(&account)?;
        }
        (
            StoredMode::Forecast {
                snapshot,
                fixed_dates,
                adjusted_on,
            },
            action,
        ) => {
            let mut account = runtime.reopen((**snapshot).clone())?;
            stored.extensions.attach_forecast(&mut account);
            match action {
                AccountAction::Override {
                    id,
                    from,
                    to,
                    change,
                } => {
                    let (_, changes) = change.change(
                        runtime.product(),
                        runtime.rules(&account),
                        id,
                        from,
                        to,
                        account.start_date(),
                    )?;
                    let result = runtime.apply_changes(&mut account, &changes, &[])?;
                    runtime.check_rules(
                        runtime.rules(&account),
                        account.calendar_names(),
                    )?;
                    let solved = result
                        .solved
                        .map(|_| runtime.calculate_payment_from(&mut account, from, true))
                        .transpose()?;
                    let slots = runtime.instalments(&account);
                    fixed_dates.retain(|date| slots.iter().any(|(slot, _)| slot == date));
                    if let Some(solved) = solved {
                        *adjusted_on = slots
                            .iter()
                            .rev()
                            .find(|(date, _)| *date >= from && !fixed_dates.contains(date))
                            .filter(|(_, amount)| *amount != solved.payment)
                            .map(|(date, _)| *date);
                        projection = Some(json!({
                            "payment": solved.payment.to_string(),
                            "finalPayment": solved.last_payment.to_string(),
                            "endingPosition": solved.balance.to_string(),
                        }));
                    }
                    **snapshot = account;
                }
                action @ (AccountAction::Date { .. } | AccountAction::Property { .. }) => {
                    let (change, from) = match action {
                        AccountAction::Date { name, from, value } => {
                            (AccountChange::Date { name, from, value }, from)
                        }
                        AccountAction::Property { name, from, value } => {
                            (AccountChange::Property { name, from, value }, from)
                        }
                        _ => unreachable!(),
                    };
                    let result = runtime.apply_changes(&mut account, &[change], &[])?;
                    runtime.check_rules(
                        runtime.rules(&account),
                        account.calendar_names(),
                    )?;
                    let solved = result
                        .solved
                        .map(|_| runtime.calculate_payment_from(&mut account, from, true))
                        .transpose()?;
                    let slots = runtime.instalments(&account);
                    fixed_dates.retain(|date| slots.iter().any(|(slot, _)| slot == date));
                    if let Some(solved) = solved {
                        *adjusted_on = slots
                            .iter()
                            .rev()
                            .find(|(date, _)| *date >= from && !fixed_dates.contains(date))
                            .filter(|(_, amount)| *amount != solved.payment)
                            .map(|(date, _)| *date);
                        projection = Some(json!({
                            "payment": solved.payment.to_string(),
                            "finalPayment": solved.last_payment.to_string(),
                            "endingPosition": solved.balance.to_string(),
                        }));
                    }
                    **snapshot = account;
                }
                AccountAction::Forecast { to } => {
                    runtime.forecast(&mut account, to)?;
                    projection = Some(json!({
                        "through": to,
                        "positions": positions(&runtime, &account),
                        "postings": posting_rows(&runtime, account.transactions())?,
                    }));
                }
                AccountAction::Solve {
                    from,
                    fixed,
                    adjust_final,
                    fixed_instalments,
                } => {
                    let solved = solve_slots(
                        runtime,
                        &mut account,
                        None,
                        fixed_dates,
                        adjusted_on,
                        from,
                        fixed,
                        adjust_final,
                        fixed_instalments,
                    )?;
                    projection = Some(solved);
                    **snapshot = account;
                }
                _ => return Err("This action requires a live account.".into()),
            }
        }
    }
    Ok(projection)
}

/// The day after `date`: on a live account, the first day whose instalment may still change.
fn next_day(date: Date) -> EngineResult<Date> {
    Ok(date
        .tomorrow()
        .map_err(|_| "The date is past the engine's horizon.")?)
}

/// Forgets fixed dates whose slot a change removed, whether or not the change re-solved.
fn retain_existing_slots(
    runtime: &AccountTypeRuntime,
    account: &LiveAccount,
    fixed_dates: &mut BTreeSet<Date>,
) {
    let slots = runtime.instalments(account);
    fixed_dates.retain(|date| slots.iter().any(|(slot, _)| slot == date));
}

/// Re-solves a live account after a dated change that re-solved its schedule. Fixed slots after
/// the business date keep their amounts; history is not re-fixed. The change re-derives the
/// slots after the business date under the new terms, so a fixed date that no longer has a slot
/// is dropped before the solve (otherwise unfixing it fails and rejects the whole change).
fn resolve_live_after_change(
    runtime: &AccountTypeRuntime,
    account: &mut LiveAccount,
    action_date: Date,
    fixed_dates: &mut BTreeSet<Date>,
    adjusted_on: &mut Option<Date>,
    from: Date,
) -> EngineResult<Value> {
    let slots = runtime.instalments(account);
    fixed_dates.retain(|date| slots.iter().any(|(slot, _)| slot == date));
    let kept: BTreeMap<Date, Decimal> = slots
        .into_iter()
        .filter(|(date, _)| fixed_dates.contains(date) && *date > action_date)
        .collect();
    solve_slots(
        runtime,
        account,
        Some(action_date),
        fixed_dates,
        adjusted_on,
        from.max(action_date),
        kept,
        true,
        Vec::new(),
    )
}

/// Fixes, unfixes and re-solves the instalments from `from`. `business_date` is set on a live
/// account: slots on or before it are history, so `from` must not be before it, every fixed
/// date must be after it, and the solve starts the day after it. Forecast accounts pass `None`
/// and keep the engine's own errors. These checks run before any engine call, so a live account
/// never shows the engine's `InvalidParams` text.
#[allow(clippy::too_many_arguments)]
fn solve_slots<A: ChangeableAccount>(
    runtime: &AccountTypeRuntime,
    account: &mut A,
    business_date: Option<Date>,
    fixed_dates: &mut BTreeSet<Date>,
    adjusted_on: &mut Option<Date>,
    from: Date,
    mut fixed: BTreeMap<Date, Decimal>,
    adjust_final: bool,
    fixed_instalments: Vec<FixedInstalments>,
) -> EngineResult<Value> {
    // A fixed date that is now history stays fixed and recorded; it is no longer the user's to
    // unfix, and the engine freezes it.
    let posted: BTreeSet<Date> = business_date
        .map(|today| fixed_dates.iter().copied().filter(|d| *d <= today).collect())
        .unwrap_or_default();
    let from = match business_date {
        Some(today) => {
            if from < today {
                return Err(format!(
                    "Past instalments cannot change. Solve from {today} or later."
                )
                .into());
            }
            if let Some(date) = fixed.keys().find(|date| **date <= today) {
                let is_slot = runtime
                    .instalments(account)
                    .iter()
                    .any(|(slot, _)| slot == date);
                return Err(if is_slot {
                    format!("The instalment on {date} is already posted.")
                } else {
                    format!("There is no instalment on {date}.")
                }
                .into());
            }
            from.max(next_day(today)?)
        }
        None => from,
    };
    if !fixed_instalments.is_empty() {
        let slots: Vec<Date> = runtime
            .instalments(account)
            .into_iter()
            .map(|(date, _)| date)
            .filter(|date| *date >= from)
            .collect();
        for entry in fixed_instalments {
            if entry.count > slots.len() {
                return Err(format!(
                    "There are only {} instalments on or after {from}.",
                    slots.len()
                )
                .into());
            }
            let picked = match entry.at {
                InstalmentEnd::First => &slots[..entry.count],
                InstalmentEnd::Last => &slots[slots.len() - entry.count..],
            };
            for &date in picked {
                if fixed.insert(date, entry.amount).is_some() {
                    return Err(format!("The instalment on {date} is fixed twice.").into());
                }
            }
        }
    }
    for &date in fixed_dates
        .iter()
        .filter(|date| !fixed.contains_key(date) && !posted.contains(date))
    {
        runtime.unfix_instalment(account, date)?;
    }
    for (&date, &amount) in &fixed {
        if amount < Decimal::ZERO || amount.round_dp(2) != amount {
            return Err(format!("Enter a non-negative amount in cents for {date}.").into());
        }
        runtime.fix_instalment(account, date, amount)?;
    }
    *fixed_dates = posted.into_iter().chain(fixed.into_keys()).collect();
    let solved = runtime.calculate_payment_from(account, from, adjust_final)?;
    *adjusted_on = runtime
        .instalments(account)
        .into_iter()
        .rev()
        .find(|(date, _)| *date >= from && !fixed_dates.contains(date))
        .filter(|(_, amount)| *amount != solved.payment)
        .map(|(date, _)| date);
    Ok(json!({
        "payment": solved.payment.to_string(),
        "finalPayment": solved.last_payment.to_string(),
        "endingPosition": solved.balance.to_string(),
    }))
}

fn view(runtime: &AccountTypeRuntime, stored: StoredAccount) -> EngineResult<Value> {
    let state = serde_json::to_string(&stored)?;
    let product_revision = stored.product_revision;
    let extensions = stored.extensions;
    let mut result = match stored.account {
        StoredMode::Live {
            snapshot,
            journal,
            fixed_dates,
            adjusted_on,
        } => {
            let mut account = runtime.load_state(*snapshot)?;
            extensions.attach_live(&mut account);
            let mut live = json!({
                "mode": "live",
                "openedOn": account.start_date(),
                "businessDate": account.open_day(),
                "positions": positions(runtime, &account),
                "postings": journal.rows(runtime.product())?,
                "operations": journal.operations,
            });
            if runtime.product().instalment.is_some() {
                let today = account.open_day();
                live["instalments"] = runtime
                    .instalments(&account)
                    .into_iter()
                    .map(|(date, amount)| {
                        json!({
                            "date": date,
                            "amount": amount.to_string(),
                            "fixed": fixed_dates.contains(&date),
                            "adjusted": adjusted_on == Some(date),
                            // History: posted, or (end-of-day timing) posting at today's day end.
                            "posted": date <= today,
                        })
                    })
                    .collect::<Vec<_>>()
                    .into();
            }
            live
        }
        StoredMode::Forecast {
            snapshot,
            fixed_dates,
            adjusted_on,
        } => {
            let mut account = runtime.reopen(*snapshot)?;
            extensions.attach_forecast(&mut account);
            let instalments = runtime
                .instalments(&account)
                .into_iter()
                .map(|(date, amount)| json!({ "date": date, "amount": amount.to_string(), "fixed": fixed_dates.contains(&date), "adjusted": adjusted_on == Some(date), "posted": false }))
                .collect::<Vec<_>>();
            json!({
                "mode": "forecast",
                "openedOn": account.start_date(),
                "positions": positions(runtime, &account),
                "instalments": instalments,
            })
        }
    };
    result["currency"] = json!(stored.currency);
    result["productRevision"] = json!(product_revision);
    result["state"] = json!(state);
    Ok(result)
}

/// Whether the schedule `name` is due on `date` for the stored account `state`.
#[cfg(test)]
pub(crate) fn schedule_due(
    configuration: &Value,
    state: &str,
    name: &str,
    date: Date,
) -> EngineResult<bool> {
    let (product, calendars) = configuration_parts(configuration)?;
    let runtime = build_runtime(product, &calendars)?;
    let stored: StoredAccount = serde_json::from_str(state)?;
    Ok(match stored.account {
        StoredMode::Live { snapshot, .. } => {
            let account = runtime.load_state(*snapshot)?;
            runtime.is_schedule_due(&account, name, date)?
        }
        StoredMode::Forecast { snapshot, .. } => {
            let account = runtime.reopen(*snapshot)?;
            runtime.is_schedule_due(&account, name, date)?
        }
    })
}

fn positions(runtime: &AccountTypeRuntime, account: &AccountCore) -> Vec<Value> {
    runtime
        .product()
        .positions
        .iter()
        .zip(account.positions())
        .map(|(name, amount)| {
            let full_precision = runtime.product().transaction_types.iter().any(|kind| {
                kind.maximum_precision && kind.rules.iter().any(|(_, position)| position == name)
            });
            json!({ "name": name, "amount": amount.to_string(), "fullPrecision": full_precision })
        })
        .collect()
}

fn posting_rows(
    runtime: &AccountTypeRuntime,
    postings: &[Transaction],
) -> EngineResult<Vec<Value>> {
    postings
        .iter()
        .map(|posting| {
            let product = runtime.product();
            let transaction_type = product
                .transaction_type_name(posting.transaction_type)
                .ok_or("Unknown transaction type in account history.")?;
            Ok(json!({
                "sequence": posting.sequence.to_string(),
                "parent": posting.parent.map(|sequence| sequence.to_string()),
                "type": transaction_type,
                "valueDate": posting.value_date,
                "amount": posting.amount.to_string(),
                "adjustment": posting.adjustment,
                "systemGenerated": posting.system_generated,
                "fullPrecision": product.transaction_types[usize::from(posting.transaction_type)].maximum_precision,
            }))
        })
        .collect()
}
