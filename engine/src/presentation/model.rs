//! Serde types of the authored presentation document and of the resolved
//! `Display` document returned to clients.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    Live,
    Forecast,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Unit {
    Currency,
    Rate,
    Percent,
    Number,
    Years,
    Months,
    Days,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FieldType {
    Decimal,
    Integer,
    Date,
    Choice,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ActionKind {
    Post,
    Advance,
    Forecast,
    Solve,
    Property,
    Date,
    Override,
}

impl ActionKind {
    /// The account modes in which the action can run.
    pub(super) fn modes(self, instalments: bool) -> &'static [Mode] {
        match self {
            ActionKind::Post | ActionKind::Advance => &[Mode::Live],
            ActionKind::Property => &[Mode::Live, Mode::Forecast],
            ActionKind::Date => &[Mode::Live, Mode::Forecast],
            ActionKind::Forecast => &[Mode::Live, Mode::Forecast],
            ActionKind::Solve if instalments => &[Mode::Live, Mode::Forecast],
            ActionKind::Solve => &[],
            ActionKind::Override => &[Mode::Live, Mode::Forecast],
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Placement {
    Header,
    Terms,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Origin {
    External,
    Engine,
    Adjustment,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Convert {
    Percent,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Presentation {
    pub presentation_version: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account_type: Option<Label>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub positions: BTreeMap<String, PositionLabel>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub properties: BTreeMap<String, Label>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub dates: BTreeMap<String, Label>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub transaction_types: BTreeMap<String, TransactionLabel>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opening: Option<Opening>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub overview: Option<Overview>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub actions: Option<Vec<ActionSpec>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ledger: Option<Ledger>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub schedule: Option<Schedule>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Label {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit: Option<Unit>,
}

/// A position is always an amount in the account's currency, so its label has no unit.
/// Documents saved when a position could carry one still read: the unit is taken and
/// dropped, whatever it says, and is never written back.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PositionLabel {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, rename = "unit", skip_serializing, deserialize_with = "dropped")]
    retired_unit: (),
}

fn dropped<'de, D: serde::Deserializer<'de>>(deserializer: D) -> Result<(), D::Error> {
    serde::de::IgnoredAny::deserialize(deserializer).map(|_| ())
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TransactionLabel {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accrual: Option<bool>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Opening {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub modes: Option<Vec<Mode>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub currency: Option<CurrencySpec>,
    /// "today" or YYYY-MM-DD.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opened_on_default: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub fields: Vec<Field>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub layout: Vec<Group>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub properties: BTreeMap<String, Source>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub dates: BTreeMap<String, Source>,
    /// Per-account extension inputs, keyed `customer.loyalty_boost`.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub extensions: BTreeMap<String, Source>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opening_transaction: Option<OpeningTransaction>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub steps: Vec<Step>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub calendars: Option<CalendarSpec>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CalendarSpec {
    /// The calendars an account gets when the opening form does not choose.
    #[serde(default)]
    pub default: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CurrencySpec {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fixed: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Field {
    pub id: String,
    pub label: String,
    #[serde(rename = "type")]
    pub kind: FieldType,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit: Option<Unit>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub required: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fixed: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub help: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub options: Vec<ChoiceOption>,
    /// Set only in `Display`; an authored document containing it is rejected.
    #[serde(default, skip_deserializing, skip_serializing_if = "Vec::is_empty")]
    pub modes: Vec<Mode>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ChoiceOption {
    pub value: String,
    pub label: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Group {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub fields: Vec<String>,
}

/// Where a bound value comes from.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "source", rename_all = "snake_case", deny_unknown_fields)]
pub enum Source {
    Field {
        field: String,
    },
    Fixed {
        value: String,
    },
    // Braces, not a unit variant, so that extra keys are rejected.
    OpenedOn {},
    DateOffset {
        from: Box<Source>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        years: Option<Box<Source>>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        months: Option<Box<Source>>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        days: Option<Box<Source>>,
    },
    Percent {
        of: Box<Source>,
    },
}

impl Source {
    /// Adds the id of every field the source refers to, at any depth.
    pub(super) fn collect_fields<'a>(&'a self, ids: &mut BTreeSet<&'a str>) {
        match self {
            Source::Field { field } => {
                ids.insert(field);
            }
            Source::Fixed { .. } | Source::OpenedOn {} => {}
            Source::DateOffset {
                from,
                years,
                months,
                days,
            } => {
                from.collect_fields(ids);
                for offset in [years, months, days].into_iter().flatten() {
                    offset.collect_fields(ids);
                }
            }
            Source::Percent { of } => of.collect_fields(ids),
        }
    }
}

/// A transaction type named directly, or chosen through a source.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum TypeRef {
    Name(String),
    Source(Source),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OpeningTransaction {
    pub transaction_type: TypeRef,
    pub amount: Source,
}

/// An action run on the candidate account after it opens.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Step {
    Solve {
        from: Source,
        adjust_final: bool,
        /// Instalments held at an amount while the solve finds the rest.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        fixed: Vec<FixedInstalment>,
    },
    Advance {
        to: Source,
    },
    Override {
        id: String,
        from: Source,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        to: Option<Source>,
        /// An account override's change; a rate tier's `rate` may be a source.
        change: serde_json::Value,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InstalmentEnd {
    First,
    Last,
}

/// Holds `count` instalments at one end of the schedule at `amount`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FixedInstalment {
    pub at: InstalmentEnd,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub count: Option<Source>,
    pub amount: Source,
}

/// The rate sources of an override change's tiers, with each tier's position.
/// A tier whose `rate` is not an object is plain text and has none.
pub(super) fn tier_sources(change: &serde_json::Value) -> Vec<(usize, Source)> {
    let Some(tiers) = change.get("tiers").and_then(|t| t.as_array()) else {
        return Vec::new();
    };
    tiers
        .iter()
        .enumerate()
        .filter(|(_, tier)| tier["rate"].is_object())
        .filter_map(|(t, tier)| {
            serde_json::from_value(tier["rate"].clone())
                .ok()
                .map(|source| (t, source))
        })
        .collect()
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Overview {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub featured_positions: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub summary_position: Option<String>,
    /// What the account list shows for a forecast account instead of the
    /// summary position: its first instalment, under this label.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub summary_instalment: Option<SummaryInstalment>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chart: Option<Chart>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SummaryInstalment {
    pub label: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Chart {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub future: Option<ChartFuture>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub areas: Vec<ChartArea>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub lines: Vec<ChartLine>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub limit: Option<String>,
    pub scales: Scales,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ChartFuture {
    pub until: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ChartArea {
    pub id: String,
    pub label: String,
    pub add: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub subtract: Vec<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub below: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ChartLine {
    pub id: String,
    pub label: String,
    pub positions: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Scales {
    Shared,
    Separate,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ActionSpec {
    pub id: String,
    pub kind: ActionKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub placement: Option<Placement>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transaction_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub property: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
    /// Keys: amount, value_date, to, from, value.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub inputs: BTreeMap<String, ActionInput>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ActionInput {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub help: Option<String>,
    /// A literal, "business_date", "opened_on" or "as_of".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default: Option<String>,
    #[serde(default, rename = "type", skip_serializing_if = "Option::is_none")]
    pub kind: Option<FieldType>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit: Option<Unit>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub convert: Option<Convert>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Ledger {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub columns: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_filters: Option<LedgerFilters>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LedgerFilters {
    pub origins: Vec<Origin>,
    pub show_accruals: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Schedule {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub columns: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fixable: Option<bool>,
}

// ---- The resolved document returned to clients ----

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct NamedLabel {
    pub name: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unit: Option<Unit>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct NamedTransaction {
    pub name: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub accrual: bool,
    pub external: bool,
}

/// The presentation document with every gap filled from the descriptor.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Display {
    /// `name` is the engine type name.
    pub account_type: NamedLabel,
    pub positions: Vec<NamedLabel>,
    pub properties: Vec<NamedLabel>,
    pub dates: Vec<NamedLabel>,
    pub transaction_types: Vec<NamedTransaction>,
    pub opening: DisplayOpening,
    pub overview: DisplayOverview,
    pub actions: Vec<DisplayAction>,
    pub ledger: DisplayLedger,
    pub schedule: DisplaySchedule,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DisplayOpening {
    pub modes: Vec<Mode>,
    pub currency_default: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub currency_fixed: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub opened_on_default: Option<String>,
    /// Every field has a non-empty `modes`.
    pub fields: Vec<Field>,
    /// Covers every field exactly once.
    pub layout: Vec<Group>,
    pub properties: BTreeMap<String, Source>,
    pub dates: BTreeMap<String, Source>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub extensions: BTreeMap<String, Source>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub opening_transaction: Option<OpeningTransaction>,
    pub steps: Vec<Step>,
    pub calendars: DisplayCalendars,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DisplayCalendars {
    /// Empty when the account type registers no calendars.
    pub available: Vec<CalendarOption>,
    pub default: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CalendarOption {
    pub name: String,
    pub label: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DisplayOverview {
    pub featured_positions: Vec<String>,
    pub summary_position: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary_instalment: Option<SummaryInstalment>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chart: Option<Chart>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DisplayAction {
    pub id: String,
    pub kind: ActionKind,
    pub label: String,
    pub placement: Placement,
    pub modes: Vec<Mode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub transaction_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub property: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
    pub inputs: BTreeMap<String, ActionInput>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DisplayLedger {
    pub columns: Vec<String>,
    pub default_filters: LedgerFilters,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DisplaySchedule {
    pub columns: Vec<String>,
    pub fixable: bool,
}
