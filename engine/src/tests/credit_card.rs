use crate::engine_call;
use rust_decimal::Decimal;
use serde_json::{Value, json};
use std::str::FromStr;
use transaction_rules::*;

/// Stands in for `rust_decimal_macros::dec!`, which the crate does not depend on.
macro_rules! dec {
    ($literal:tt) => {
        Decimal::from_str(&stringify!($literal).replace('_', "")).unwrap()
    };
}

/// The builder code of catalog product 14 (PRODUCTS.md in transaction-rules 0.4.0).
fn blueprint() -> AccountType {
    let d = |y, m, day| Date::new(y, m, day).unwrap();
    let mut p = AccountType::new("tsys_credit_card");
    for pos in [
        "purchases",
        "cash_advances",
        "balance_transfers",
        "billed_interest",
        "fees",
        "payment_clearing",
        "accrued_purchase_interest",
        "accrued_cash_interest",
        "accrued_bt_interest",
        "statement_balance",
        "cycle_payments",
    ] {
        p.add_position_type(pos);
    }
    p.add_property_type("credit_limit");
    p.add_property_type("min_due_floor");
    p.add_rate_type("purchase_apr")
        .add_tier(d(2026, 1, 1), dec!(1_000_000), dec!(0.1825)); // 0.05%/day
    p.add_rate_type("cash_apr")
        .add_tier(d(2026, 1, 1), dec!(1_000_000), dec!(0.2555)); // 0.07%/day
    p.add_rate_type("bt_apr")
        .add_tier(d(2026, 1, 1), dec!(1_000_000), dec!(0.1460)); // 0.04%/day
    p.add_rate_type("cash_advance_fee")
        .add_tier(d(2026, 1, 1), dec!(1_000_000), dec!(0.03));

    p.add_transaction_type("purchase", false)
        .credit("purchases")
        .validate("transaction.amount > 0", "positive_amount");
    p.add_transaction_type("cash_advance", false)
        .credit("cash_advances")
        .validate("transaction.amount > 0", "positive_amount");
    p.add_transaction_type("balance_transfer", false)
        .credit("balance_transfers")
        .validate("transaction.amount > 0", "positive_amount");
    p.add_transaction_type("cash_adv_fee", false).credit("fees");
    p.add_transaction_type("late_fee", false)
        .credit("fees")
        .frozen();
    p.add_transaction_type("payment", false)
        .credit("payment_clearing")
        .credit("cycle_payments")
        .validate("transaction.amount > 0", "positive_amount");

    // 5-stage payment allocation waterfall (depth-1 triggers, zero cycles):
    p.add_transaction_type("pay_billed_interest", false)
        .debit("billed_interest")
        .debit("payment_clearing");
    p.add_transaction_type("pay_fees", false)
        .debit("fees")
        .debit("payment_clearing");
    p.add_transaction_type("pay_cash", false)
        .debit("cash_advances")
        .debit("payment_clearing");
    p.add_transaction_type("pay_purchases", false)
        .debit("purchases")
        .debit("payment_clearing");
    p.add_transaction_type("pay_bt", false)
        .debit("balance_transfers")
        .debit("payment_clearing");

    p.add_transaction_type("accrue_purch", true)
        .credit("accrued_purchase_interest");
    p.add_transaction_type("accrue_cash", true)
        .credit("accrued_cash_interest");
    p.add_transaction_type("accrue_bt", true)
        .credit("accrued_bt_interest");
    p.add_transaction_type("cap_purch_int", false)
        .credit("billed_interest")
        .debit("accrued_purchase_interest")
        .frozen();
    p.add_transaction_type("waive_purch_int", true)
        .debit("accrued_purchase_interest")
        .internal();
    p.add_transaction_type("cap_cash_int", false)
        .credit("billed_interest")
        .debit("accrued_cash_interest")
        .frozen();
    p.add_transaction_type("cap_bt_int", false)
        .credit("billed_interest")
        .debit("accrued_bt_interest")
        .frozen();
    p.add_transaction_type("snapshot_stmt", false)
        .set("statement_balance")
        .internal();
    p.add_transaction_type("reset_cycle_pmt", false)
        .set("cycle_payments")
        .internal();

    p.add_constraint(
        "credit_limit",
        "account.purchases + account.cash_advances + account.balance_transfers + account.fees + account.billed_interest <= account.credit_limit",
        "credit_limit_exceeded",
    );

    p.add_trigger_transaction(
        "cash_fee",
        "cash_advance",
        "cash_adv_fee",
        "max(10, accountType.cash_advance_fee.get_fee(value_date, 0, transaction.amount))",
    );
    p.add_trigger_transaction(
        "alloc_1_int",
        "payment",
        "pay_billed_interest",
        "min(account.payment_clearing, max(0, account.billed_interest))",
    );
    p.add_trigger_transaction(
        "alloc_2_fee",
        "payment",
        "pay_fees",
        "min(account.payment_clearing, max(0, account.fees))",
    );
    p.add_trigger_transaction(
        "alloc_3_cash",
        "payment",
        "pay_cash",
        "min(account.payment_clearing, max(0, account.cash_advances))",
    );
    p.add_trigger_transaction(
        "alloc_4_purch",
        "payment",
        "pay_purchases",
        "min(account.payment_clearing, max(0, account.purchases))",
    );
    p.add_trigger_transaction(
        "alloc_5_bt",
        "payment",
        "pay_bt",
        "min(account.payment_clearing, max(0, account.balance_transfers))",
    );

    p.add_schedule_type(ScheduleType::new(
        "daily",
        Frequency::Daily,
        EndType::NoEnd,
        "1",
        "account.start_date",
    ));
    p.add_schedule_type(ScheduleType::new(
        "cycle_cut",
        Frequency::Monthly,
        EndType::NoEnd,
        "1",
        "account.start_date",
    ).with_day_of_month("31"));
    p.add_schedule_type(
        ScheduleType::new(
            "due_date",
            Frequency::Monthly,
            EndType::NoEnd,
            "1",
            "account.start_date + months(1) + days(14)",
        )
        .with_adjustment(BusinessDayCalculation::NextBusinessDay),
    );

    p.add_scheduled_transaction("accrue_purch", "daily", Timing::EndOfDay, "accrue_purch",
        "account.purchases * accountType.purchase_apr.get_rate(value_date, account.purchases) / 365");
    p.add_scheduled_transaction("accrue_cash", "daily", Timing::EndOfDay, "accrue_cash",
        "account.cash_advances * accountType.cash_apr.get_rate(value_date, account.cash_advances) / 365");
    p.add_scheduled_transaction("accrue_bt", "daily", Timing::EndOfDay, "accrue_bt",
        "account.balance_transfers * accountType.bt_apr.get_rate(value_date, account.balance_transfers) / 365");
    p.add_scheduled_transaction("cap_purch", "cycle_cut", Timing::EndOfDay, "cap_purch_int",
        "account.cycle_payments < account.statement_balance ? account.accrued_purchase_interest : 0");
    p.add_scheduled_transaction("waive_purch", "cycle_cut", Timing::EndOfDay, "waive_purch_int",
        "account.cycle_payments >= account.statement_balance ? account.accrued_purchase_interest : 0");
    p.add_scheduled_transaction(
        "cap_cash",
        "cycle_cut",
        Timing::EndOfDay,
        "cap_cash_int",
        "account.accrued_cash_interest",
    );
    p.add_scheduled_transaction(
        "cap_bt",
        "cycle_cut",
        Timing::EndOfDay,
        "cap_bt_int",
        "account.accrued_bt_interest",
    );
    p.add_scheduled_transaction("snap_stmt", "cycle_cut", Timing::EndOfDay, "snapshot_stmt",
        "account.purchases + account.cash_advances + account.balance_transfers + account.fees + account.billed_interest");
    p.add_scheduled_transaction(
        "reset_pmt",
        "cycle_cut",
        Timing::EndOfDay,
        "reset_cycle_pmt",
        "0",
    );
    p.add_scheduled_transaction("late_fee", "due_date", Timing::EndOfDay, "late_fee",
        "account.statement_balance > 0 && account.cycle_payments < min(account.statement_balance, max(account.min_due_floor, round(account.statement_balance * 0.03, 2))) ? 35 : 0");

    p
}

const FIXTURE: &str = include_str!("../../fixtures/credit-card.json");

#[test]
fn the_fixture_is_the_catalog_blueprint() {
    let mut fixture: Value = serde_json::from_str(FIXTURE).unwrap();
    let calendars = fixture
        .as_object_mut()
        .unwrap()
        .remove("calendars")
        .expect("calendars");
    assert_eq!(fixture, serde_json::to_value(blueprint()).unwrap());
    assert_eq!(calendars[0]["name"], "US");
    assert_eq!(calendars[0]["is_default"], true);
}

fn amount(view: &Value, name: &str) -> Decimal {
    let row = view["positions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["name"] == name)
        .unwrap_or_else(|| panic!("no position {name}"));
    Decimal::from_str(row["amount"].as_str().unwrap()).unwrap()
}

#[test]
fn the_adapter_reproduces_the_catalog_example() {
    let configuration: Value = serde_json::from_str(FIXTURE).unwrap();
    let base = json!({ "configuration": configuration, "product_revision": "credit-card-test-v1" });
    let with = |extra: Value| {
        let mut merged = base.as_object().unwrap().clone();
        merged.extend(extra.as_object().unwrap().clone());
        Value::Object(merged)
    };
    let preview = |view: &Value, action: Value| {
        engine_call(with(json!({
            "operation": "preview_account", "state": view["state"], "action": action
        })))
        .unwrap()
    };
    let post = |view: &Value, kind: &str, value: &str, date: &str| {
        preview(
            view,
            json!({
                "kind": "post", "transaction_type": kind, "amount": value, "value_date": date
            }),
        )
    };
    let advance = |view: &Value, to: &str| preview(view, json!({ "kind": "advance", "to": to }));
    let dec = |text: &str| Decimal::from_str(text).unwrap();

    let opened = engine_call(with(json!({
        "operation": "open_account",
        "inputs": {
            "mode": "live", "opened_on": "2027-01-01", "currency": "USD",
            "properties": { "credit_limit": "2500", "min_due_floor": "25" }, "dates": {}
        }
    })))
    .unwrap();

    // Cycle 1: the purchase is within its grace period, so interest is waived.
    let view = post(&opened, "purchase", "1000", "2027-01-01");
    let view = advance(&view, "2027-02-01");
    assert_eq!(amount(&view, "statement_balance"), dec("1000"));
    assert_eq!(amount(&view, "billed_interest"), dec("0"));

    // Cycle 2: 0% balance-transfer promotion, a limit increase, a transfer and a cash advance.
    let view = preview(
        &view,
        json!({
            "kind": "override", "id": "bt-0pct", "from": "2027-02-01", "to": "2027-03-01",
            "change": { "type": "rate", "name": "bt_apr", "tiers": [{ "from": "0", "to": "1000000", "rate": "0" }] }
        }),
    );
    let view = preview(
        &view,
        json!({
            "kind": "property", "name": "credit_limit", "from": "2027-02-01", "value": "5000"
        }),
    );
    let view = post(&view, "balance_transfer", "1000", "2027-02-01");
    let view = post(&view, "cash_advance", "200", "2027-02-01");
    assert_eq!(amount(&view, "fees"), dec("10"));

    // The payment on the shifted due date clears the fee, then the cash advance.
    let view = advance(&view, "2027-02-16");
    let view = post(&view, "payment", "100", "2027-02-16");
    assert_eq!(amount(&view, "fees"), dec("0"));
    assert_eq!(amount(&view, "cash_advances"), dec("110"));
    assert_eq!(amount(&view, "purchases"), dec("1000"));

    let postings = view["postings"].as_array().unwrap();
    let payment = postings
        .iter()
        .rev()
        .find(|row| row["type"] == "payment")
        .unwrap();
    for waterfall in ["pay_fees", "pay_cash"] {
        let row = postings
            .iter()
            .rev()
            .find(|row| row["type"] == waterfall)
            .unwrap();
        assert_eq!(row["parent"], payment["sequence"], "{waterfall}");
    }

    // Cycle 2 ends: no late fee, and 14.00 + 3.10 of interest is billed.
    let view = advance(&view, "2027-03-01");
    assert_eq!(amount(&view, "fees"), dec("0"));
    assert_eq!(amount(&view, "billed_interest"), dec("17.10"));
}
