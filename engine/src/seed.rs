//! The demo catalog, in the order of `src/demo-catalog.ts`.

use crate::api_error::{ApiError, ApiResult};
use crate::presentation::recipe::OpeningForm;
use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize, Clone)]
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
    seeds: &'static [&'static str],
    presentation: &'static str,
}

impl Bundle {
    /// The accounts opened on the bundle's one revision.
    pub fn seeds(&self) -> ApiResult<Vec<Seed>> {
        self.seeds
            .iter()
            .map(|seed| serde_json::from_str(seed).map_err(|_| ApiError::internal()))
            .collect()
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
    ($configuration:literal, [$($seed:literal),+], $presentation:literal) => {
        Bundle {
            configuration: fixture!($configuration),
            seeds: &[$(fixture!($seed)),+],
            presentation: fixture!($presentation),
        }
    };
}

// One bundle per line, so that branches appending bundles merge cleanly.
#[rustfmt::skip]
pub(crate) const BUNDLES: &[Bundle] = &[
    bundle!("tiered-savings-monthly.json", ["tiered-savings.seed.json"], "tiered-savings-monthly.presentation.json"),
    bundle!("tiered-savings-v2.json", ["tiered-savings-forecast.seed.json"], "tiered-savings.presentation.json"),
    bundle!("mortgage.json", ["mortgage.seed.json", "mortgage-forecast.seed.json"], "mortgage.presentation.json"),
    bundle!("calendar-mortgage.json", ["calendar-mortgage.seed.json"], "calendar-mortgage.presentation.json"),
    bundle!("credit-card.json", ["credit-card.seed.json", "credit-card-twin.seed.json"], "credit-card.presentation.json"),
    bundle!("catalog/01-everyday-checking.json", ["catalog/01-everyday-checking.seed.json"], "catalog/01-everyday-checking.presentation.json"),
    bundle!("catalog/03-certificate-of-deposit.json", ["catalog/03-certificate-of-deposit.seed.json"], "catalog/03-certificate-of-deposit.presentation.json"),
    bundle!("catalog/08-balloon-mortgage.json", ["catalog/08-balloon-mortgage.seed.json"], "catalog/08-balloon-mortgage.presentation.json"),
    bundle!("catalog/04-goal-saver.json", ["catalog/04-goal-saver.seed.json"], "catalog/04-goal-saver.presentation.json"),
    bundle!("catalog/07-interest-only-mortgage.json", ["catalog/07-interest-only-mortgage.seed.json"], "catalog/07-interest-only-mortgage.presentation.json"),
    bundle!("catalog/06-tracker-mortgage.json", ["catalog/06-tracker-mortgage.seed.json"], "catalog/06-tracker-mortgage.presentation.json"),
    bundle!("catalog/09-personal-loan.json", ["catalog/09-personal-loan.seed.json"], "catalog/09-personal-loan.presentation.json"),
    bundle!("catalog/10-equipment-lease.json", ["catalog/10-equipment-lease.seed.json"], "catalog/10-equipment-lease.presentation.json"),
    bundle!("catalog/11-deferred-interest-financing.json", ["catalog/11-deferred-interest-financing.seed.json", "catalog/11-deferred-interest-financing-carried.seed.json"], "catalog/11-deferred-interest-financing.presentation.json"),
    bundle!("catalog/12-student-loan.json", ["catalog/12-student-loan.seed.json"], "catalog/12-student-loan.presentation.json"),
    bundle!("catalog/13-overdraft.json", ["catalog/13-overdraft.seed.json"], "catalog/13-overdraft.presentation.json"),
    bundle!("catalog/15-revolving-credit-facility.json", ["catalog/15-revolving-credit-facility.seed.json"], "catalog/15-revolving-credit-facility.presentation.json"),
    bundle!("catalog/16-invoice-factoring.json", ["catalog/16-invoice-factoring.seed.json"], "catalog/16-invoice-factoring.presentation.json"),
    bundle!("catalog/17-escrow.json", ["catalog/17-escrow.seed.json"], "catalog/17-escrow.presentation.json"),
    bundle!("catalog/18-treasury-bond.json", ["catalog/18-treasury-bond.seed.json"], "catalog/18-treasury-bond.presentation.json"),
    bundle!("catalog/19-brokerage-margin.json", ["catalog/19-brokerage-margin.seed.json"], "catalog/19-brokerage-margin.presentation.json"),
    bundle!("catalog/20-treasury-sweep.json", ["catalog/20-treasury-sweep.seed.json"], "catalog/20-treasury-sweep.presentation.json"),
];

/// A bundled seed and its bundle, by seed id.
pub(crate) fn find_seed(id: &str) -> Option<(&'static Bundle, Seed)> {
    BUNDLES.iter().find_map(|bundle| {
        bundle
            .seeds()
            .ok()?
            .into_iter()
            .find(|seed| seed.id == id)
            .map(|seed| (bundle, seed))
    })
}
