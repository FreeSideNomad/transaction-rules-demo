//! The demo catalog, in the order of `src/demo-catalog.ts`.

use crate::api_error::{ApiError, ApiResult};
use crate::presentation::recipe::OpeningForm;
use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize)]
pub(crate) struct Seed {
    pub id: String,
    pub label: String,
    pub product_revision: String,
    /// The form of the type's opening recipe.
    pub form: OpeningForm,
    pub actions: Vec<Value>,
}

pub(crate) struct Bundle {
    pub configuration: &'static str,
    pub seed: &'static str,
    presentation: &'static str,
}

impl Bundle {
    pub fn seed(&self) -> ApiResult<Seed> {
        serde_json::from_str(self.seed).map_err(|_| ApiError::internal())
    }

    pub fn presentation(&self) -> ApiResult<Value> {
        serde_json::from_str(self.presentation).map_err(|_| ApiError::internal())
    }
}

macro_rules! fixture {
    ($file:literal) => {
        include_str!(concat!("../fixtures/", $file))
    };
}

macro_rules! bundle {
    ($configuration:literal, $seed:literal, $presentation:literal) => {
        Bundle {
            configuration: fixture!($configuration),
            seed: fixture!($seed),
            presentation: fixture!($presentation),
        }
    };
}

pub(crate) const BUNDLES: [Bundle; 3] = [
    bundle!(
        "tiered-savings-v2.json",
        "tiered-savings.seed.json",
        "tiered-savings.presentation.json"
    ),
    bundle!(
        "mortgage.json",
        "mortgage.seed.json",
        "mortgage.presentation.json"
    ),
    bundle!(
        "calendar-mortgage.json",
        "calendar-mortgage.seed.json",
        "calendar-mortgage.presentation.json"
    ),
];
