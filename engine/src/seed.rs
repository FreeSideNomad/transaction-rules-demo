//! The demo catalog, in the order of `src/demo-catalog.ts`.

use crate::api_error::{ApiError, ApiResult};
use crate::service::OpeningRequest;
use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize)]
pub(crate) struct Seed {
    pub id: String,
    pub label: String,
    pub product_revision: String,
    /// `form` or `inputs`. A type with no document for its calendar choice is
    /// seeded from engine inputs.
    #[serde(flatten)]
    pub opening: OpeningRequest,
    pub actions: Vec<Value>,
}

pub(crate) struct Bundle {
    pub configuration: &'static str,
    pub seed: &'static str,
    presentation: Option<&'static str>,
}

impl Bundle {
    pub fn seed(&self) -> ApiResult<Seed> {
        serde_json::from_str(self.seed).map_err(|_| ApiError::internal())
    }

    pub fn presentation(&self) -> ApiResult<Option<Value>> {
        self.presentation
            .map(serde_json::from_str)
            .transpose()
            .map_err(|_| ApiError::internal())
    }
}

macro_rules! fixture {
    ($file:literal) => {
        include_str!(concat!("../fixtures/", $file))
    };
}

macro_rules! bundle {
    ($configuration:literal, $seed:literal, $presentation:expr) => {
        Bundle {
            configuration: fixture!($configuration),
            seed: fixture!($seed),
            presentation: $presentation,
        }
    };
}

pub(crate) const BUNDLES: [Bundle; 3] = [
    bundle!(
        "tiered-savings-v2.json",
        "tiered-savings.seed.json",
        Some(fixture!("tiered-savings.presentation.json"))
    ),
    bundle!(
        "mortgage.json",
        "mortgage.seed.json",
        Some(fixture!("mortgage.presentation.json"))
    ),
    bundle!(
        "calendar-mortgage.json",
        "calendar-mortgage.seed.json",
        None
    ),
];
