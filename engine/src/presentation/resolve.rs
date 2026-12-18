//! Fills every gap of a stored document from the descriptor, so that clients
//! render from `Display` alone. Without a document the result is the opening
//! form and screens as they were before documents existed.

use super::*;
use std::collections::{BTreeMap, BTreeSet};

/// Resolves a validated document, or none, against the engine's names.
pub fn resolve(presentation: Option<&Presentation>, names: &EngineNames) -> Display {
    let p = presentation.cloned().unwrap_or_default();
    let positions = names
        .positions
        .iter()
        .map(|name| {
            let authored = p.positions.get(name);
            NamedLabel {
                name: name.clone(),
                label: authored
                    .and_then(|a| a.label.clone())
                    .unwrap_or_else(|| display_name(name)),
                description: authored.and_then(|a| a.description.clone()),
                // A position is always an amount in the account's currency.
                unit: None,
            }
        })
        .collect::<Vec<_>>();
    let properties = labels(&names.properties, &p.properties);
    let dates = labels(&names.dates, &p.dates);
    let transaction_types = transaction_types(&p, names);
    let opening = opening(
        p.opening.unwrap_or_default(),
        names,
        &properties,
        &dates,
        &transaction_types,
    );
    let actions = actions(p.actions, &opening.modes, names);
    let account_type = named(&names.name, p.account_type.as_ref());
    Display {
        account_type,
        overview: overview(p.overview, &names.positions),
        positions,
        properties,
        dates,
        transaction_types,
        opening,
        actions,
        ledger: ledger(p.ledger),
        schedule: schedule(p.schedule, names.instalments),
    }
}

fn named(name: &str, authored: Option<&Label>) -> NamedLabel {
    NamedLabel {
        name: name.into(),
        label: authored
            .and_then(|a| a.label.clone())
            .unwrap_or_else(|| display_name(name)),
        description: authored.and_then(|a| a.description.clone()),
        unit: authored.and_then(|a| a.unit),
    }
}

/// One label per engine name, in engine order.
fn labels(names: &[String], authored: &BTreeMap<String, Label>) -> Vec<NamedLabel> {
    names
        .iter()
        .map(|name| named(name, authored.get(name)))
        .collect()
}

fn transaction_types(p: &Presentation, names: &EngineNames) -> Vec<NamedTransaction> {
    names
        .transaction_types
        .iter()
        .map(|name| {
            let authored = p.transaction_types.get(name);
            NamedTransaction {
                name: name.clone(),
                label: authored
                    .and_then(|a| a.label.clone())
                    .unwrap_or_else(|| display_name(name)),
                description: authored.and_then(|a| a.description.clone()),
                accrual: authored.and_then(|a| a.accrual).unwrap_or(false),
                external: names.external_transaction_types.contains(name),
            }
        })
        .collect()
}

/// The document's modes that the account type supports, in the document's order.
fn offered_modes(authored: Option<Vec<Mode>>, names: &EngineNames) -> Vec<Mode> {
    let mut offered = Vec::new();
    for mode in authored.unwrap_or_else(|| names.modes.clone()) {
        if names.modes.contains(&mode) && !offered.contains(&mode) {
            offered.push(mode);
        }
    }
    offered
}

/// A field the fallback generates.
fn field(id: String, label: &str, kind: FieldType, unit: Option<Unit>) -> Field {
    Field {
        id,
        label: label.into(),
        kind,
        unit,
        required: false,
        default: None,
        fixed: None,
        min: None,
        max: None,
        help: None,
        options: Vec::new(),
        modes: Vec::new(),
    }
}

fn opening(
    mut opening: Opening,
    names: &EngineNames,
    properties: &[NamedLabel],
    dates: &[NamedLabel],
    transaction_types: &[NamedTransaction],
) -> DisplayOpening {
    let modes = offered_modes(opening.modes.take(), names);
    let mut fields = std::mem::take(&mut opening.fields);

    for property in properties {
        if opening.properties.contains_key(&property.name) {
            continue;
        }
        let id = format!("property:{}", property.name);
        let mut generated = field(
            id.clone(),
            &property.label,
            FieldType::Decimal,
            property.unit,
        );
        generated.required = true;
        fields.push(generated);
        opening
            .properties
            .insert(property.name.clone(), Source::Field { field: id });
    }
    for date in dates {
        if opening.dates.contains_key(&date.name) {
            continue;
        }
        let id = format!("date:{}", date.name);
        fields.push(field(id.clone(), &date.label, FieldType::Date, None));
        opening
            .dates
            .insert(date.name.clone(), Source::Field { field: id });
    }

    let options: Vec<ChoiceOption> = transaction_types
        .iter()
        .filter(|t| t.external)
        .map(|t| ChoiceOption {
            value: t.name.clone(),
            label: t.label.clone(),
        })
        .collect();
    if opening.opening_transaction.is_none() && modes.contains(&Mode::Live) && !options.is_empty() {
        let mut choice = field(
            "opening:transaction_type".into(),
            "Opening transaction",
            FieldType::Choice,
            None,
        );
        choice.options = options;
        let amount = field(
            "opening:amount".into(),
            "Opening amount",
            FieldType::Decimal,
            Some(Unit::Currency),
        );
        opening.opening_transaction = Some(OpeningTransaction {
            transaction_type: TypeRef::Source(Source::Field {
                field: choice.id.clone(),
            }),
            amount: Source::Field {
                field: amount.id.clone(),
            },
        });
        fields.extend([choice, amount]);
    }

    set_field_modes(&mut fields, &opening, &modes);
    let layout = layout(std::mem::take(&mut opening.layout), &fields);
    let currency = opening.currency.unwrap_or(CurrencySpec {
        default: None,
        fixed: None,
    });
    DisplayOpening {
        modes,
        currency_default: currency
            .default
            .or_else(|| currency.fixed.clone())
            .unwrap_or_else(|| "USD".into()),
        currency_fixed: currency.fixed,
        opened_on_default: opening.opened_on_default,
        fields,
        layout,
        properties: opening.properties,
        dates: opening.dates,
        extensions: opening.extensions,
        opening_transaction: opening.opening_transaction,
        steps: opening.steps,
        calendars: calendars(opening.calendars, &names.calendars),
    }
}

/// Every registered calendar is offered. The document only preselects.
fn calendars(authored: Option<CalendarSpec>, registered: &[String]) -> DisplayCalendars {
    let mut default = Vec::new();
    for name in authored.map(|c| c.default).unwrap_or_default() {
        if registered.contains(&name) && !default.contains(&name) {
            default.push(name);
        }
    }
    let available = registered
        .iter()
        .map(|name| CalendarOption {
            name: name.clone(),
            label: display_name(name),
        })
        .collect();
    DisplayCalendars { available, default }
}

/// A field shows in a mode when a binding active in that mode refers to it.
fn set_field_modes(fields: &mut [Field], opening: &Opening, offered: &[Mode]) {
    // Tier rates are parsed out of the authored change, so they are owned here.
    let tiers: Vec<Source> = opening
        .steps
        .iter()
        .filter_map(|step| match step {
            Step::Override { change, .. } => Some(tier_sources(change)),
            _ => None,
        })
        .flatten()
        .map(|(_, source)| source)
        .collect();
    let mut always = BTreeSet::new();
    for source in &tiers {
        source.collect_fields(&mut always);
    }
    let mut live = BTreeSet::new();
    for source in opening
        .properties
        .values()
        .chain(opening.dates.values())
        .chain(opening.extensions.values())
    {
        source.collect_fields(&mut always);
    }
    if let Some(transaction) = &opening.opening_transaction {
        if let TypeRef::Source(source) = &transaction.transaction_type {
            source.collect_fields(&mut live);
        }
        transaction.amount.collect_fields(&mut live);
    }
    for step in &opening.steps {
        match step {
            Step::Solve { from, fixed, .. } => {
                from.collect_fields(&mut always);
                for entry in fixed {
                    entry
                        .count
                        .iter()
                        .for_each(|c| c.collect_fields(&mut always));
                    entry.amount.collect_fields(&mut always);
                }
            }
            Step::Advance { to } => to.collect_fields(&mut live),
            Step::Override { from, to, .. } => {
                from.collect_fields(&mut always);
                to.iter().for_each(|to| to.collect_fields(&mut always));
            }
        }
    }
    for field in fields {
        let id = field.id.as_str();
        field.modes = offered
            .iter()
            .copied()
            .filter(|mode| {
                always.contains(id)
                    || match mode {
                        Mode::Live => live.contains(id),
                        Mode::Forecast => false,
                    }
            })
            .collect();
    }
}

/// The authored groups, then one untitled group for the fields they leave out.
fn layout(mut groups: Vec<Group>, fields: &[Field]) -> Vec<Group> {
    let placed: BTreeSet<&String> = groups.iter().flat_map(|g| &g.fields).collect();
    let rest: Vec<String> = fields
        .iter()
        .filter(|f| !placed.contains(&f.id))
        .map(|f| f.id.clone())
        .collect();
    if !rest.is_empty() {
        groups.push(Group {
            title: None,
            fields: rest,
        });
    }
    groups
}

fn overview(authored: Option<Overview>, positions: &[String]) -> DisplayOverview {
    let (featured, summary, instalment, chart) = match authored {
        Some(o) => (
            o.featured_positions,
            o.summary_position,
            o.summary_instalment,
            o.chart,
        ),
        None => (None, None, None, None),
    };
    let featured_positions = featured.unwrap_or_else(|| positions.to_vec());
    let summary_position = summary
        .or_else(|| featured_positions.first().cloned())
        .or_else(|| positions.first().cloned())
        .unwrap_or_default();
    DisplayOverview {
        featured_positions,
        summary_position,
        summary_instalment: instalment,
        chart,
    }
}

fn default_label(kind: ActionKind) -> &'static str {
    match kind {
        ActionKind::Post => "Post transaction",
        ActionKind::Advance => "Run day ends",
        ActionKind::Forecast => "Run forecast",
        ActionKind::Solve => "Solve instalments",
        ActionKind::Property => "Set dated property",
        ActionKind::Date => "Set dated date",
        ActionKind::Override => "Add account override",
    }
}

fn action(spec: ActionSpec, offered: &[Mode], instalments: bool) -> DisplayAction {
    let supported = spec.kind.modes(instalments);
    DisplayAction {
        id: spec.id,
        label: spec
            .label
            .unwrap_or_else(|| default_label(spec.kind).into()),
        placement: spec.placement.unwrap_or(match spec.kind {
            ActionKind::Property | ActionKind::Date | ActionKind::Override => Placement::Terms,
            _ => Placement::Header,
        }),
        modes: offered
            .iter()
            .copied()
            .filter(|mode| supported.contains(mode))
            .collect(),
        kind: spec.kind,
        transaction_type: spec.transaction_type,
        property: spec.property,
        date: spec.date,
        inputs: spec.inputs,
    }
}

fn actions(
    authored: Option<Vec<ActionSpec>>,
    offered: &[Mode],
    names: &EngineNames,
) -> Vec<DisplayAction> {
    if let Some(authored) = authored {
        return authored
            .into_iter()
            .map(|spec| action(spec, offered, names.instalments))
            .collect();
    }
    [
        ("post", ActionKind::Post),
        ("advance", ActionKind::Advance),
        ("forecast", ActionKind::Forecast),
        ("solve", ActionKind::Solve),
        ("override", ActionKind::Override),
        ("property", ActionKind::Property),
        ("date", ActionKind::Date),
    ]
    .into_iter()
    .filter(|(_, kind)| match kind {
        ActionKind::Post => !names.external_transaction_types.is_empty(),
        ActionKind::Property => !names.properties.is_empty(),
        ActionKind::Date => !names.dates.is_empty(),
        _ => true,
    })
    .map(|(id, kind)| {
        let spec = ActionSpec {
            id: id.into(),
            kind,
            label: None,
            placement: None,
            transaction_type: None,
            property: None,
            date: None,
            inputs: BTreeMap::new(),
        };
        action(spec, offered, names.instalments)
    })
    .filter(|action| !action.modes.is_empty())
    .collect()
}

fn ledger(authored: Option<Ledger>) -> DisplayLedger {
    let (columns, filters) = match authored {
        Some(l) => (l.columns, l.default_filters),
        None => (None, None),
    };
    DisplayLedger {
        columns: columns.unwrap_or_else(|| {
            [
                "value_date",
                "action_date",
                "transaction_type",
                "origin",
                "amount",
            ]
            .map(String::from)
            .to_vec()
        }),
        default_filters: filters.unwrap_or_else(|| LedgerFilters {
            origins: vec![Origin::External, Origin::Engine, Origin::Adjustment],
            show_accruals: true,
        }),
    }
}

fn schedule(authored: Option<Schedule>, instalments: bool) -> DisplaySchedule {
    let (columns, fixable) = match authored {
        Some(s) => (s.columns, s.fixable),
        None => (None, None),
    };
    DisplaySchedule {
        columns: columns
            .unwrap_or_else(|| ["due_date", "status", "amount"].map(String::from).to_vec()),
        fixable: instalments && fixable.unwrap_or(true),
    }
}
