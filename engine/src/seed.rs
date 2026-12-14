//! The demo catalog, in the order of `src/demo-catalog.ts`.

use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize)]
pub(crate) struct Seed {
    pub id: String,
    pub label: String,
    pub product_revision: String,
    pub inputs: Value,
    pub actions: Vec<Value>,
}

pub(crate) struct Bundle {
    pub configuration: &'static str,
    pub seed: &'static str,
}

macro_rules! bundle {
    ($configuration:literal, $seed:literal) => {
        Bundle {
            configuration: include_str!(concat!("../fixtures/", $configuration)),
            seed: include_str!(concat!("../fixtures/", $seed)),
        }
    };
}

pub(crate) const BUNDLES: [Bundle; 3] = [
    bundle!("tiered-savings-v2.json", "tiered-savings.seed.json"),
    bundle!("mortgage.json", "mortgage.seed.json"),
    bundle!("calendar-mortgage.json", "calendar-mortgage.seed.json"),
];
