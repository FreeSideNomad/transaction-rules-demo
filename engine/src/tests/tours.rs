use crate::tours::{self, Tour};
use serde_json::json;

#[test]
fn every_bundled_tour_is_valid() {
    let all = tours::all();
    assert!(!all.is_empty());
    for tour in &all {
        assert_eq!(tours::problems(tour), Vec::<String>::new(), "{}", tour.id);
    }
}

#[test]
fn tours_are_listed_in_order_and_found_by_id() {
    let all = tours::all();
    let orders: Vec<u32> = all.iter().map(|tour| tour.order).collect();
    let mut sorted = orders.clone();
    sorted.sort();
    assert_eq!(orders, sorted);
    assert_eq!(
        tours::find("tiered-savings-backdate").unwrap().seed,
        "tiered-savings"
    );
    assert!(tours::find("nope").is_none());
}

fn broken(change: impl FnOnce(&mut serde_json::Value)) -> Vec<String> {
    let mut document =
        serde_json::to_value(tours::find("tiered-savings-backdate").unwrap()).unwrap();
    change(&mut document);
    let tour: Tour = serde_json::from_value(document).unwrap();
    tours::problems(&tour)
}

#[test]
fn a_tour_names_a_bundled_seed_and_known_screens() {
    assert_eq!(broken(|d| d["seed"] = json!("nope")), ["unknown seed nope"]);
    assert_eq!(
        broken(|d| d["steps"][0]["screen"] = json!("overview")),
        ["step intro: unknown screen overview"]
    );
}

#[test]
fn an_action_step_matches_its_control_and_names_declared_things() {
    assert_eq!(
        broken(|d| d["steps"][2]["control"] = json!("withdraw")),
        ["step post-backdated: control withdraw does not post deposit"]
    );
    assert_eq!(
        broken(|d| d["steps"][2]["control"] = json!("nope")),
        ["step post-backdated: unknown control nope"]
    );
    assert_eq!(
        broken(|d| d["steps"][2]["expect"]["positions"]["nope"] = json!("1")),
        ["step post-backdated: unknown position nope"]
    );
    assert_eq!(
        broken(|d| d["steps"][2]["expect"]["new_postings"]["nope"] = json!(1)),
        ["step post-backdated: unknown transaction type nope"]
    );
    assert_eq!(
        broken(|d| d["steps"][2]["action"] = json!(null)),
        ["step post-backdated: control, values and action go together"]
    );
}

#[test]
#[ignore = "Task 4 pins the figures"]
fn no_tour_has_unpinned_figures() {
    for tour in tours::all() {
        let text = serde_json::to_string(&tour).unwrap();
        assert!(
            !text.contains("\"PIN\""),
            "{} has figures to pin (Task 4)",
            tour.id
        );
    }
}
