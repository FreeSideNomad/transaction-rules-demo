# Studio Walkthroughs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two guided tours that build an Account Type from a blank Product Studio draft, piece by piece, publish it, open an account and show it working: Simple Savings and Term Loan.

**Architecture:** Tour documents gain `kind: "studio"`, a `start`, and per-step `build` lists of typed pieces. The engine checks pieces in `tours::problems`, folds them into a configuration and presentation in `tours::fold`, and a native runner publishes the fold, opens the account and pins every figure. In the browser, `src/lib/studio-pieces.ts` matches pieces against the draft in `localStorage`. The tour provider polls the run's draft, ticks a checklist and advances. `src/components/tour/studio-play.ts` plays pieces through `data-tour` anchors on the real Studio controls, the way `tour-driver.ts` plays account dialogs.

**Tech Stack:** Rust (serde, axum service, rust_decimal) compiled to WASM; React 19 + TypeScript; Bun test; Playwright; OpenAPI 3.1 with `openapi-typescript` (`bun run generate:api`).

**Spec:** [2026-12-16-studio-walkthroughs-design.md](../specs/2026-12-16-studio-walkthroughs-design.md). Background: [guided tour design](../specs/2026-12-15-guided-tour-design.md), [Product Studio revamp design](../specs/2026-12-15-product-studio-revamp-design.md).

## Global Constraints

- **Hard precondition:** no code for this plan is written until the Product Studio revamp is on `main` **and verified on the deployed GitHub Pages site** (https://freesidenomad.github.io/transaction-rules-demo/). That includes revamp tasks 15 (Opening form), 16 (Account screen), 18 (Publish), 20 (Revision view) and 22 (tour drivers). Task 0 checks this.
- Rust: `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`.
- Unit and build: `bun test src`, `bun run build`.
- After editing `api/openapi.yaml`: `bun run generate:api` and `bun run lint:api`.
- Browsers: local WebKit is broken on this machine (OPFS fails, the disk is 96% full). Run Chromium and Firefox locally. Run WebKit with `gh workflow run browsers.yml --ref <pushed branch>`.
- Use an untracked `playwright.local.config.ts` with its own port, 4387 (Task 0 creates it). Never commit it.
- Before `main`: an Opus whole-branch review plus at most two Codex passes. Run Codex from its own worktree copy. `codex exec review --base X` cannot take a prompt.
- `data-tour` values are role keys, never CSS selectors and never labels. Tour documents never contain CSS.
- Every figure in `expect` comes from the native runner and is pinned there. No tour ships with `"PIN"` in it.
- The configuration must be editable without JSON: the tours never open the JSON section.
- Plain, clear prose in tour text: short sentences, no jargon without a gloss.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- A lane touches only the files its lane lists. A lane that needs a change to a foundation file stops and reports to the controller; the fix lands on the base branch and the lanes rebase.

---

## Parallel execution

```
Task 0  precondition (controller)          serial
F1 → F2 → F3 → F4 → F5  shared foundation  serial, on claude/studio-walkthroughs
        └─ interfaces frozen after F5 ─┐
   ┌───────────────┬───────────────┬───┴───────────┐
Lane A          Lane B          Lane C          Lane D        parallel, one worktree each
Simple Savings  Term Loan       step card       entry points
   └───────────────┴───────┬───────┴───────────────┘
                    I  integrate and ship        serial, controller
```

| Lane | Branch | Depends on | Runs at the same time as |
|---|---|---|---|
| Foundation (F1–F5) | `claude/studio-walkthroughs` | Task 0 | nothing |
| A: Simple Savings | `claude/studio-walkthroughs-savings` | F5 | B, C, D |
| B: Term Loan | `claude/studio-walkthroughs-loan` | F5 | A, C, D |
| C: Step card | `claude/studio-walkthroughs-card` | F5 | A, B, D |
| D: Entry points | `claude/studio-walkthroughs-entry` | F5 | A, B, C |
| I: Integrate and ship | `claude/studio-walkthroughs` → `main` | A, B, C, D | nothing |

Each lane branches from the tip of `claude/studio-walkthroughs` after F5, in its own worktree, and the controller starts one session or agent per lane. **Integration order: D, then C, then A, then B.** D and C change only UI files, so they go first. A and B each add only their own fixture and spec, so they merge without conflicts.

### File ownership

| Owner | Owns (may create or change) | Must not touch |
|---|---|---|
| Foundation | everything listed in F1–F5 | — |
| Lane A | `engine/fixtures/tours/build-simple-savings.tour.json`, `e2e/studio-tour-savings.spec.ts` | every other file. Steps `intro`, `identity` and `positions` keep their ids, order and pieces, because Lane C's spec uses them. |
| Lane B | `engine/fixtures/tours/build-term-loan.tour.json`, `e2e/studio-tour-loan.spec.ts` | every other file |
| Lane C | `src/components/tour/tour-checklist.tsx`, `src/components/tour/tour-checklist.css`, `src/components/tour/tour-checklist.test.tsx`, `e2e/studio-tour.spec.ts` | every other file, including `tour-overlay.tsx` (F5 already renders `<TourChecklist>` with its final props) |
| Lane D | `src/components/tour/tour-list.tsx`, `src/components/studio/catalog.tsx`, `e2e/tour-list.spec.ts` | every other file |
| Integration | `PLAN.md`, `INFORMATION-ARCHITECTURE.md`, the two specs, merge commits | lane files, except to resolve a merge |

### Frozen interfaces (after F5)

- Rust: `tours::{Kind, Start, Piece, Tier, Built, fold, constraint_reason, problems}`, `Step::{title, why, build}`, `Expect::{valid, refused}`, `Tour::{kind, start, seed: Option<String>}`.
- TS: `src/lib/studio-pieces.ts` exports `Piece`, `ChecklistItem`, `pieceHeld`, `pieceLabel`, `checklist`, `nextRunNumber`, `constraintReason`, `actionMatches`, `actionIds`. `src/lib/tour.ts` exports `TourProgress` with `draftId?`, `revision?`, `lineage?`, `accountId?`, `controls?`, plus `stepPath`.
- `ActiveTour` adds `kind`, `draftId?`, `checklist?`, `valid?`, `anchor`, `refused(message)`. `accountId` becomes optional.
- `<TourChecklist items={ChecklistItem[]} checkpoint={boolean} valid={boolean | undefined} why={string | undefined} />` in `src/components/tour/tour-checklist.tsx`.
- `playPieces(step, { draftId, reducedMotion?, signal? })`, `playOpen(step, options)`, `playPublish(step)` in `src/components/tour/studio-play.ts`.
- The anchor contract in F4.

---

### Task 0: Precondition and setup (controller)

**Files:**
- Create (untracked): `playwright.local.config.ts`

- [ ] **Step 1: Check that the revamp is on `main`.** Run:

```bash
git fetch origin
for f in src/components/studio/tour-drivers.ts src/components/studio/publish-dialog.tsx \
         src/components/studio/sections/opening src/components/studio/sections/screen; do
  git cat-file -e origin/main:$f && echo "ok $f" || echo "MISSING $f"
done
git grep -n 'studio:open-account' origin/main -- src | head -1
git grep -n 'date_offset' origin/main -- src/components/studio | head -1
git grep -n 'percent' origin/main -- src/components/studio/sections/opening.tsx src/components/studio/sections/opening/ | head -1
git grep -n 'studioNext\|studio-flag' origin/main -- src | head -1
for f in e2e/studio-walkthrough.spec.ts e2e/studio-no-json.spec.ts; do git cat-file -e origin/main:$f && echo "ok $f" || echo "MISSING $f"; done
```

Expected: four `ok` lines, then two more for the specs at the end. Each of the three greps after the first loop prints a line. The last grep prints nothing, because revamp task 23 removed the switch. If any check fails, **stop**: report which revamp task is missing to the controller and write no code.

- [ ] **Step 2: Check the deployed Pages site.**

```bash
gh run list --workflow pages.yml --branch main --limit 1
```

Expected: the newest run is `completed success`, and its commit is `origin/main`'s head (`git rev-parse --short origin/main`). Then open https://freesidenomad.github.io/transaction-rules-demo/#/studio/account-types in the browser pane. Check that the catalog shows **New Account Type**. Open a draft of Tiered savings, and check that the section nav lists Opening form and Account screen and that **Publish…** is enabled. If any of this fails, **stop** and report.

- [ ] **Step 3: Create the base branch and worktree.**

```bash
git fetch origin
git worktree add ../studio-walkthroughs -b claude/studio-walkthroughs claude/vigilant-noether-906475
cd ../studio-walkthroughs
git rebase origin/main
```

`claude/vigilant-noether-906475` holds only the spec and this plan, on top of the revamp's `main` (a64a66d). The rebase is a no-op unless `main` has moved since.

- [ ] **Step 4: Create `playwright.local.config.ts`** (untracked, port 4387):

```ts
import base from './playwright.config';
import { defineConfig } from '@playwright/test';

const port = 4387;
const path = '/transaction-rules-demo/';
export default defineConfig({
  ...base,
  use: { ...base.use, baseURL: `http://127.0.0.1:${port}${path}` },
  webServer: {
    ...(Array.isArray(base.webServer) ? base.webServer[0] : base.webServer),
    command: `bun run build --base ${path} --outDir dist-e2e-local --emptyOutDir && bunx vite preview --base ${path} --outDir dist-e2e-local --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}${path}`,
    reuseExistingServer: false,
  },
  projects: (base.projects ?? []).filter(project => project.name !== 'webkit'),
});
```

Open `playwright.config.ts` first and match its `base` path and `webServer` shape. If they differ, keep this file's intent: same build, port 4387, no WebKit. Add `playwright.local.config.ts` and `dist-e2e-local/` to `.git/info/exclude`.

- [ ] **Step 5: Baseline.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`, `bun test src`, `bun run build` and `bunx playwright test -c playwright.local.config.ts e2e/tour.spec.ts`. Expected: all PASS. Record any pre-existing failure in the report rather than fixing it.

---

### Task F1: Tour document format, piece checks and the fold (engine)

**Files:**
- Modify: `engine/src/tours.rs`
- Modify: `engine/src/service.rs:710-745` (`list_tours`, `open_tour_account`)
- Modify: `engine/src/tests/tours.rs` (account-only runner, new problem tests)
- Create: `engine/src/tests/studio_tours.rs`
- Modify: `engine/src/tests/mod.rs` (add `mod studio_tours;`)
- Create: `engine/fixtures/tours/build-simple-savings.tour.json` (stub, steps 1–3)
- Create: `engine/fixtures/tours/build-term-loan.tour.json` (stub, steps 1–3)

**Interfaces:**
- Produces: `tours::Kind { Account, Studio }`, `tours::Start { name_prefix, label }`, `tours::Tier { from, to, rate }`, `tours::Piece` (19 variants), `tours::Built { step, configuration, presentation, calendars }`, `tours::fold(&Tour) -> Vec<Built>`, `tours::constraint_reason(&Tour, &str) -> Option<String>`. `Tour.seed` becomes `Option<String>`. `Step` gains `title`, `why`, `build`. `Expect` gains `valid: bool` and `refused: Option<String>`, and derives `Default`.

- [ ] **Step 1: Write the stub fixtures.** These are the first three steps of each tour, which Lanes A and B extend. `engine/fixtures/tours/build-simple-savings.tour.json`:

```json
{
  "id": "build-simple-savings",
  "kind": "studio",
  "title": "Build a savings account",
  "summary": "Design a savings product from a blank page: positions, a tiered rate, interest rules and a safety check. Then publish it and open an account.",
  "order": 4,
  "start": { "name_prefix": "simple_savings_tour", "label": "Simple Savings" },
  "steps": [
    { "id": "intro", "screen": "studio:overview", "anchor": "studio:nav:overview", "title": "A blank Account Type",
      "text": "This is a new, empty draft. An Account Type is the recipe every account of a product follows. The sections on the left hold its parts. You will fill them in order, and the bar at the bottom checks the draft as you go." },
    { "id": "identity", "screen": "studio:overview", "anchor": "studio:identity:description", "title": "Say what it is",
      "text": "The tour has named the product for you. Add a one-line description, so anyone choosing a product knows what this one does.",
      "build": [ { "kind": "identity", "description": "A simple savings account that pays tiered interest at each month end." } ] },
    { "id": "positions", "screen": "studio:overview", "anchor": "studio:positions", "title": "Where the money sits",
      "text": "A position is a running total the engine keeps for each account. This product needs two.",
      "why": "Interest builds up in accrued_interest every day and moves into balance at month end, so the balance the customer sees only changes when interest is paid.",
      "build": [
        { "kind": "position", "name": "balance", "label": "Balance", "unit": "currency", "replay_minimum": "0" },
        { "kind": "position", "name": "accrued_interest", "label": "Accrued interest", "unit": "currency" }
      ] }
  ]
}
```

`engine/fixtures/tours/build-term-loan.tour.json`:

```json
{
  "id": "build-term-loan",
  "kind": "studio",
  "title": "Build a term loan",
  "summary": "Design a loan from a blank page: a fee, daily interest and a monthly payment solved to repay it exactly. Then publish it and open a loan.",
  "order": 5,
  "start": { "name_prefix": "term_loan_tour", "label": "Term Loan" },
  "steps": [
    { "id": "intro", "screen": "studio:overview", "anchor": "studio:nav:overview", "title": "A blank Account Type",
      "text": "This is a new, empty draft. You will build a loan that pays out on the day it opens, charges a fee, and is repaid in equal monthly payments." },
    { "id": "identity", "screen": "studio:overview", "anchor": "studio:identity:description", "title": "Say what it is",
      "text": "The tour has named the product for you. Add a one-line description.",
      "build": [ { "kind": "identity", "description": "A fixed-rate loan repaid in equal monthly payments, with a one-off origination fee." } ] },
    { "id": "positions", "screen": "studio:overview", "anchor": "studio:positions", "title": "What the borrower owes",
      "text": "Three running totals: what is still owed, the interest building up since the last payment, and the fees charged.",
      "why": "Keeping fees in their own position lets the account screen show them apart, even though the fee is also added to what is owed.",
      "build": [
        { "kind": "position", "name": "principal", "label": "Outstanding principal", "unit": "currency" },
        { "kind": "position", "name": "accrued_interest", "label": "Accrued interest", "unit": "currency" },
        { "kind": "position", "name": "fees", "label": "Fees charged", "unit": "currency" }
      ] }
  ]
}
```

- [ ] **Step 2: Write the failing tests.** Create `engine/src/tests/studio_tours.rs`:

```rust
use crate::presentation::recipe::OpeningForm;
use crate::service::{OpeningRequest, Publication, Service};
use crate::tours::{self, Kind, Tour};
use futures::executor::block_on;
use rust_decimal::Decimal;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::str::FromStr;
use std::sync::Arc;

type Added = BTreeMap<String, u32>;

fn studio_tours() -> Vec<Tour> {
    tours::all().into_iter().filter(|tour| tour.kind == Kind::Studio).collect()
}

fn studio_tour_with(edit: impl FnOnce(&mut Value)) -> Tour {
    let mut document = serde_json::to_value(tours::find("build-simple-savings").unwrap()).unwrap();
    edit(&mut document);
    serde_json::from_value(document).unwrap()
}

#[test]
fn every_studio_tour_is_valid() {
    let all = studio_tours();
    assert_eq!(all.len(), 2);
    for tour in &all {
        assert_eq!(tours::problems(tour), Vec::<String>::new(), "{}", tour.id);
    }
}

#[test]
fn a_studio_tour_needs_a_start_and_no_seed() {
    let tour = studio_tour_with(|d| {
        d.as_object_mut().unwrap().remove("start");
        d["seed"] = json!("tiered-savings");
    });
    let problems = tours::problems(&tour);
    assert!(problems.contains(&"a studio tour needs a start".to_owned()), "{problems:?}");
    assert!(problems.contains(&"a studio tour names no seed".to_owned()), "{problems:?}");
}

#[test]
fn a_piece_names_only_what_earlier_steps_add() {
    let tour = studio_tour_with(|d| {
        d["steps"][2]["build"] = json!([
            { "kind": "transaction_type", "name": "deposit", "label": "Deposit", "rules": [["Credit", "nope"]] }
        ]);
    });
    assert_eq!(tours::problems(&tour), ["step positions: unknown position nope"]);
}

#[test]
fn a_name_is_added_once() {
    let tour = studio_tour_with(|d| {
        d["steps"][2]["build"][1]["name"] = json!("balance");
    });
    assert_eq!(tours::problems(&tour), ["step positions: position balance is added twice"]);
}

#[test]
fn a_checkpoint_comes_after_a_piece() {
    let early = studio_tour_with(|d| d["steps"][0]["expect"] = json!({ "valid": true }));
    assert_eq!(tours::problems(&early), ["step intro: a checkpoint before any piece"]);
}

#[test]
fn an_account_screen_needs_the_open_step() {
    let tour = studio_tour_with(|d| d["steps"][0]["screen"] = json!("history"));
    assert_eq!(tours::problems(&tour), ["step intro: an account screen before the open step"]);
}

#[test]
fn an_unknown_piece_kind_does_not_parse() {
    let mut document = serde_json::to_value(tours::find("build-simple-savings").unwrap()).unwrap();
    document["steps"][2]["build"][0]["kind"] = json!("nope");
    assert!(serde_json::from_value::<Tour>(document).is_err());
}

#[test]
fn folding_builds_the_configuration_and_presentation_step_by_step() {
    let built = tours::fold(&tours::find("build-simple-savings").unwrap());
    assert_eq!(built.len(), 3);
    assert_eq!(built[0].configuration["name"], "simple_savings_tour_1");
    assert_eq!(built[0].presentation["account_type"]["label"], "Simple Savings (tour 1)");
    let last = &built[2];
    assert_eq!(last.configuration["positions"], json!(["balance", "accrued_interest"]));
    assert_eq!(last.configuration["replay_minimums"], json!({ "balance": "0" }));
    assert_eq!(last.presentation["positions"]["balance"], json!({ "label": "Balance", "unit": "currency" }));
    assert_eq!(
        last.presentation["account_type"]["description"],
        "A simple savings account that pays tiered interest at each month end."
    );
}

#[test]
fn folding_turns_percent_rates_into_fractions() {
    let tour = studio_tour_with(|d| {
        d["steps"][2]["build"] = json!([
            { "kind": "rate", "name": "interest", "effective": "2026-01-01",
              "tiers": [ { "from": "0", "to": "10000", "rate": "2.50" } ] }
        ]);
    });
    let built = tours::fold(&tour);
    assert_eq!(
        built[2].configuration["rates"],
        json!([{ "name": "interest", "tiers": { "2026-01-01": [ { "from": "0", "to": "10000", "rate": "0.025" } ] } }])
    );
}

#[test]
fn an_account_tour_cannot_open_a_studio_tour_account() {
    let service = Service::new(Arc::new(crate::tests::seeded_store()));
    let error = block_on(service.open_tour_account("build-simple-savings")).unwrap_err();
    assert_eq!((error.status.as_u16(), error.code), (409, "tour_kind"));
}

#[test]
fn listing_tours_names_each_kind() {
    let service = Service::new(Arc::new(crate::tests::seeded_store()));
    let listed = service.list_tours();
    let kind = |id: &str| listed.iter().find(|t| t["id"] == id).unwrap()["kind"].clone();
    assert_eq!(kind("tiered-savings-backdate"), "account");
    assert_eq!(kind("build-term-loan"), "studio");
}

/// What happened at one action step of a studio tour.
#[derive(Debug)]
struct Outcome {
    step: String,
    positions: Value,
    instalments: Value,
    added: Added,
    refused: Option<String>,
}

fn count(rows: &[Value]) -> Added {
    let mut added = Added::new();
    for row in rows {
        *added.entry(row["type"].as_str().unwrap().to_owned()).or_insert(0) += 1;
        if row["adjustment"] == true {
            *added.entry("adjustment".to_owned()).or_insert(0) += 1;
        }
    }
    added
}

fn latest_calendar(service: &Service, lineage: &str) -> (String, Value) {
    let list = block_on(service.list_calendars(Some(lineage))).unwrap();
    let latest = list
        .iter()
        .max_by_key(|c| c["number"].as_i64().unwrap())
        .unwrap_or_else(|| panic!("no calendar {lineage}"));
    (latest["revision"].as_str().unwrap().to_owned(), latest["calendar"].clone())
}

/// Folds the tour, checks each checkpoint with describe, publishes, opens the account and runs every
/// later action step. Returns one outcome per open or account action step.
fn replay(tour: &Tour) -> Vec<Outcome> {
    let service = Service::new(Arc::new(crate::tests::seeded_store()));
    let built = tours::fold(tour);
    let mut revision: Option<String> = None;
    let mut account: Option<(String, i64, Vec<Value>)> = None;
    let mut outcomes = Vec::new();
    for (step, now) in tour.steps.iter().zip(&built) {
        let bound: Vec<(String, Value)> = now.calendars.iter().map(|l| latest_calendar(&service, l)).collect();
        if step.expect.as_ref().is_some_and(|e| e.valid) {
            let mut configuration = now.configuration.clone();
            configuration["calendars"] = Value::Array(bound.iter().map(|(_, body)| body.clone()).collect());
            if let Err(error) = block_on(service.validate_type(configuration, Some(now.presentation.clone()))) {
                panic!("{} {}: not valid: {} {:?}", tour.id, step.id, error.detail, error.diagnostics);
            }
        }
        let Some(action) = step.action.clone() else { continue };
        match action["kind"].as_str().unwrap() {
            "publish" => {
                let publication = Publication {
                    configuration: now.configuration.clone(),
                    presentation: Some(now.presentation.clone()),
                    base_revision: None,
                    note: action["note"].as_str().map(str::to_owned),
                    calendars: Some(bound.iter().map(|(id, _)| id.clone()).collect()),
                };
                let published = block_on(service.publish_type(publication))
                    .unwrap_or_else(|e| panic!("{} {}: publish: {} {:?}", tour.id, step.id, e.detail, e.diagnostics));
                revision = Some(published["product_revision"].as_str().unwrap().to_owned());
            }
            "open" => {
                let form: OpeningForm = serde_json::from_value(action["form"].clone()).unwrap();
                let product = revision.as_deref().expect("publish comes before open");
                let preview = block_on(service.preview_opening(product, OpeningRequest::Form(form)))
                    .unwrap_or_else(|e| panic!("{} {}: open: {} {:?}", tour.id, step.id, e.detail, e.diagnostics));
                let label = action["label"].as_str().unwrap();
                let opened = block_on(service.open_account(label, preview["id"].as_str().unwrap(), None)).unwrap();
                let rows = opened["snapshot"]["postings"].as_array().cloned().unwrap_or_default();
                outcomes.push(Outcome {
                    step: step.id.clone(),
                    positions: opened["snapshot"]["positions"].clone(),
                    instalments: opened["snapshot"]["instalments"].clone(),
                    added: count(&rows),
                    refused: None,
                });
                account = Some((opened["id"].as_str().unwrap().to_owned(), opened["revision"].as_i64().unwrap(), rows));
            }
            _ => {
                let (id, at, before) = account.as_mut().expect("an account step comes after open");
                let attempt = block_on(service.preview_action(id, *at, action.clone()))
                    .and_then(|preview| block_on(service.apply_action(id, *at, preview["id"].as_str().unwrap())));
                match attempt {
                    Err(error) => {
                        let still = block_on(service.get_account(id)).unwrap();
                        assert_eq!(still["record"]["revision"].as_i64().unwrap(), *at, "{} {}: a refused step changed the account", tour.id, step.id);
                        outcomes.push(Outcome {
                            step: step.id.clone(), positions: Value::Null, instalments: Value::Null,
                            added: Added::new(), refused: Some(error.detail),
                        });
                    }
                    Ok(applied) => {
                        let rows = applied["snapshot"]["postings"].as_array().cloned().unwrap_or_default();
                        assert_eq!(&rows[..before.len()], &before[..], "{} {}: earlier postings changed", tour.id, step.id);
                        outcomes.push(Outcome {
                            step: step.id.clone(),
                            positions: applied["snapshot"]["positions"].clone(),
                            instalments: applied["snapshot"]["instalments"].clone(),
                            added: count(&rows[before.len()..]),
                            refused: None,
                        });
                        *at = applied["revision"].as_i64().unwrap();
                        *before = rows;
                    }
                }
            }
        }
    }
    outcomes
}

fn decimal(text: &str) -> Decimal {
    Decimal::from_str(text).unwrap().normalize()
}

#[test]
fn every_studio_tour_reaches_its_expected_figures() {
    for tour in studio_tours() {
        for outcome in replay(&tour) {
            let step = tour.steps.iter().find(|s| s.id == outcome.step).unwrap();
            let expect = step.expect.clone().unwrap_or_default();
            if let Some(name) = &expect.refused {
                let reason = tours::constraint_reason(&tour, name).unwrap();
                assert!(
                    outcome.refused.as_deref().is_some_and(|message| message.contains(&reason)),
                    "{} {}: expected a refusal with {reason:?}, got {:?}", tour.id, step.id, outcome.refused
                );
                continue;
            }
            assert!(outcome.refused.is_none(), "{} {}: refused: {:?}", tour.id, step.id, outcome.refused);
            for (name, value) in &expect.positions {
                let found = outcome.positions.as_array().unwrap().iter().find(|p| p["name"] == name.as_str())
                    .unwrap_or_else(|| panic!("{} {}: no position {name}", tour.id, step.id));
                assert_eq!(decimal(found["amount"].as_str().unwrap()), decimal(value), "{} {}: {name}", tour.id, step.id);
            }
            for (name, count) in &expect.new_postings {
                assert_eq!(outcome.added.get(name).copied().unwrap_or(0), *count, "{} {}: {name} rows", tour.id, step.id);
            }
            for (date, value) in &expect.instalments {
                let row = outcome.instalments.as_array().into_iter().flatten().find(|r| r["date"] == date.as_str())
                    .unwrap_or_else(|| panic!("{} {}: no instalment on {date}", tour.id, step.id));
                assert_eq!(decimal(row["amount"].as_str().unwrap()), decimal(value), "{} {}: instalment {date}", tour.id, step.id);
            }
        }
    }
}

#[test]
#[ignore = "prints the figures to pin; run with --ignored --nocapture"]
fn print_studio_tour_figures() {
    for tour in studio_tours() {
        for outcome in replay(&tour) {
            println!("{} {}: refused={:?} {} {:?}", tour.id, outcome.step, outcome.refused, outcome.positions, outcome.added);
            for row in outcome.instalments.as_array().into_iter().flatten().take(14) {
                println!("  {} {}", row["date"], row["amount"]);
            }
        }
    }
}
```

Add `mod studio_tours;` after `mod service;` in `engine/src/tests/mod.rs`. In `engine/src/tests/tours.rs`, make `run`, `every_tour_reaches_its_expected_figures` and `print_tour_figures` iterate account tours only. Replace `for tour in tours::all() {` in those two tests with:

```rust
    for tour in tours::all().into_iter().filter(|t| t.kind == tours::Kind::Account) {
```

Also change the seed assertion in `tours_are_listed_in_order_and_found_by_id` to `tours::find("tiered-savings-backdate").unwrap().seed.as_deref(), Some("tiered-savings")`.

- [ ] **Step 3: Run the tests to check that they fail.**

Run: `cargo test -j 4 --manifest-path engine/Cargo.toml studio_tours -- --test-threads 4`
Expected: compile errors for `Kind`, `fold`, `constraint_reason` and the stub documents (unknown fields `kind`, `start`, `build`).

- [ ] **Step 4: Implement the format in `engine/src/tours.rs`.** Add the two stub documents to `DOCUMENTS`, one per line:

```rust
    tour!("build-simple-savings.tour.json"),
    tour!("build-term-loan.tour.json"),
```

Add the screens and types below `SCREENS`:

```rust
#[cfg_attr(not(test), allow(dead_code))]
pub(crate) const STUDIO_SCREENS: &[&str] = &[
    "studio:overview", "studio:rates", "studio:schedules", "studio:rules",
    "studio:instalment", "studio:opening", "studio:screen", "studio:publish", "studio:revision",
];

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    #[default]
    Account,
    Studio,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Start {
    pub name_prefix: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Tier {
    pub from: String,
    pub to: String,
    /// Percent a year, as the rate editor shows it.
    pub rate: String,
}

/// One thing a studio step adds to the draft. Field names follow the configuration and
/// presentation documents.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Piece {
    Identity { description: String },
    Position {
        name: String, label: String, unit: String,
        #[serde(default, skip_serializing_if = "Option::is_none")] replay_minimum: Option<String>,
    },
    Property { name: String, label: String, unit: String },
    Date { name: String, label: String },
    Rate { name: String, effective: String, tiers: Vec<Tier> },
    Calendar { name: String },
    Schedule {
        name: String, frequency: String, interval: String, start: String, end_type: String,
        #[serde(default, skip_serializing_if = "Option::is_none")] end: Option<String>,
        adjustment: String,
        #[serde(default, skip_serializing_if = "Option::is_none")] calendar: Option<String>,
    },
    TransactionType {
        name: String, label: String, rules: Vec<(String, String)>,
        #[serde(default, skip_serializing_if = "Option::is_none")] accrual: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")] maximum_precision: Option<bool>,
    },
    Rule { name: String, schedule: String, timing: String, transaction_type: String, amount: String },
    Trigger { name: String, trigger: String, generated: String, amount: String },
    Constraint { name: String, expression: String, reason: String },
    Instalment { schedule: String, transaction_type: String, solve_for_zero_position: String, solve_for_date: String, timing: String },
    Field {
        id: String, label: String,
        #[serde(rename = "type")] field_type: String,
        #[serde(default, skip_serializing_if = "Option::is_none")] unit: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")] required: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")] min: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")] default: Option<String>,
    },
    /// `target` is `property:<name>` or `date:<name>`; `value` is a presentation source.
    Source { target: String, value: Value },
    OpeningTransaction { transaction_type: String, amount: Value },
    OpeningStep { step: Value },
    Overview {
        featured_positions: Vec<String>, summary_position: String,
        #[serde(default, skip_serializing_if = "Option::is_none")] summary_instalment_label: Option<String>,
    },
    Action {
        id: String, action: String, label: String,
        #[serde(default, skip_serializing_if = "Option::is_none")] transaction_type: Option<String>,
    },
    ScheduleView {
        #[serde(default, skip_serializing_if = "Option::is_none")] columns: Option<Vec<String>>,
        fixable: bool,
    },
}
```

Change `Expect`, `Step` and `Tour`:

```rust
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct Expect {
    #[serde(default)]
    pub positions: BTreeMap<String, String>,
    #[serde(default)]
    pub new_postings: BTreeMap<String, u32>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub instalments: BTreeMap<String, String>,
    /// A studio checkpoint: the draft describes without problems.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub valid: bool,
    /// The engine refuses the step's post with this constraint.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub refused: Option<String>,
}
```

In `Step` add, after `anchor`:

```rust
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub why: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub build: Vec<Piece>,
```

In `Tour` replace `pub seed: String,` with:

```rust
    #[serde(default)]
    pub kind: Kind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seed: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start: Option<Start>,
```

- [ ] **Step 5: Split `problems`.** Rename the existing `pub fn problems` to `fn account_problems` and change its first lines to read the optional seed:

```rust
fn account_problems(tour: &Tour) -> Vec<String> {
    let Some(seed_id) = tour.seed.as_deref() else {
        return vec!["an account tour needs a seed".to_owned()];
    };
    let Some((bundle, tour_seed)) = seed::find_seed(seed_id) else {
        return vec![format!("unknown seed {seed_id}")];
    };
```

At the end of its step loop, before `}` closing `for step in &tour.steps`, add:

```rust
        if !step.build.is_empty() || step.title.is_some() || step.why.is_some() {
            problems.push(format!("step {}: build, title and why are for studio tours", step.id));
        }
```

Then add the new entry point and the studio checks:

```rust
/// What is wrong with a tour, as one line per problem.
#[cfg_attr(not(test), allow(dead_code))]
pub fn problems(tour: &Tour) -> Vec<String> {
    match tour.kind {
        Kind::Account => account_problems(tour),
        Kind::Studio => studio_problems(tour),
    }
}

/// The names a studio tour has added so far, by what they name.
#[derive(Default)]
struct Declared {
    names: BTreeMap<&'static str, Vec<String>>,
    instalment: bool,
    pieces: usize,
}

impl Declared {
    fn has(&self, what: &'static str, name: &str) -> bool {
        self.names.get(what).is_some_and(|list| list.iter().any(|n| n == name))
    }
    fn add(&mut self, what: &'static str, name: &str) -> Option<String> {
        if self.has(what, name) {
            return Some(format!("{what} {name} is added twice"));
        }
        self.names.entry(what).or_default().push(name.to_owned());
        None
    }
}

const TIMINGS: &[&str] = &["StartOfDay", "EndOfDay"];
const FREQUENCIES: &[&str] = &["Daily", "Monthly", "MonthEnd"];
const END_TYPES: &[&str] = &["NoEnd", "EndDate", "EndRepeats"];
const OPERATIONS: &[&str] = &["Credit", "Debit", "Set"];

/// The field ids a presentation source reads, at any depth.
fn source_fields(value: &Value) -> Vec<String> {
    let mut found = Vec::new();
    if value["source"] == "field" {
        if let Some(field) = value["field"].as_str() {
            found.push(field.to_owned());
        }
    }
    if let Some(object) = value.as_object() {
        for nested in object.values().filter(|v| v.is_object()) {
            found.extend(source_fields(nested));
        }
    }
    found
}

fn piece_problems(piece: &Piece, d: &mut Declared) -> Vec<String> {
    let mut out = Vec::new();
    let need = |d: &Declared, what: &'static str, name: &str, out: &mut Vec<String>| {
        if !d.has(what, name) {
            out.push(format!("unknown {what} {name}"));
        }
    };
    let one_of = |what: &str, value: &str, allowed: &[&str], out: &mut Vec<String>| {
        if !allowed.contains(&value) {
            out.push(format!("{what} {value} is not one of {}", allowed.join(", ")));
        }
    };
    match piece {
        Piece::Identity { .. } => {}
        Piece::Position { name, .. } => out.extend(d.add("position", name)),
        Piece::Property { name, .. } => out.extend(d.add("property", name)),
        Piece::Date { name, .. } => out.extend(d.add("date", name)),
        Piece::Rate { name, tiers, .. } => {
            out.extend(d.add("rate", name));
            if tiers.is_empty() {
                out.push(format!("rate {name} has no tiers"));
            }
        }
        Piece::Calendar { name } => out.extend(d.add("calendar", name)),
        Piece::Schedule { name, frequency, end_type, end, calendar, .. } => {
            one_of("frequency", frequency, FREQUENCIES, &mut out);
            one_of("end type", end_type, END_TYPES, &mut out);
            if (end_type == "NoEnd") != end.is_none() {
                out.push(format!("schedule {name}: end goes with an EndDate or EndRepeats end type"));
            }
            if let Some(calendar) = calendar {
                need(d, "calendar", calendar, &mut out);
            }
            out.extend(d.add("schedule", name));
        }
        Piece::TransactionType { name, rules, .. } => {
            for (operation, position) in rules {
                one_of("operation", operation, OPERATIONS, &mut out);
                need(d, "position", position, &mut out);
            }
            out.extend(d.add("transaction type", name));
        }
        Piece::Rule { name, schedule, timing, transaction_type, .. } => {
            need(d, "schedule", schedule, &mut out);
            need(d, "transaction type", transaction_type, &mut out);
            one_of("timing", timing, TIMINGS, &mut out);
            out.extend(d.add("rule", name));
        }
        Piece::Trigger { name, trigger, generated, .. } => {
            need(d, "transaction type", trigger, &mut out);
            need(d, "transaction type", generated, &mut out);
            out.extend(d.add("rule", name));
        }
        Piece::Constraint { name, .. } => out.extend(d.add("constraint", name)),
        Piece::Instalment { schedule, transaction_type, solve_for_zero_position, solve_for_date, timing } => {
            need(d, "schedule", schedule, &mut out);
            need(d, "transaction type", transaction_type, &mut out);
            need(d, "position", solve_for_zero_position, &mut out);
            need(d, "date", solve_for_date, &mut out);
            one_of("timing", timing, TIMINGS, &mut out);
            if d.instalment {
                out.push("the instalment is added twice".to_owned());
            }
            d.instalment = true;
        }
        Piece::Field { id, .. } => out.extend(d.add("field", id)),
        Piece::Source { target, value } => {
            match target.split_once(':') {
                Some(("property", name)) => need(d, "property", name, &mut out),
                Some(("date", name)) => need(d, "date", name, &mut out),
                _ => out.push(format!("source target {target} is not property:<name> or date:<name>")),
            }
            for field in source_fields(value) {
                need(d, "field", &field, &mut out);
            }
        }
        Piece::OpeningTransaction { transaction_type, amount } => {
            need(d, "transaction type", transaction_type, &mut out);
            for field in source_fields(amount) {
                need(d, "field", &field, &mut out);
            }
        }
        Piece::OpeningStep { step } => {
            // The Studio's "Add step" makes a step of a kind with its defaults, and a tour plays only that.
            let defaults = [
                json!({ "kind": "solve", "from": { "source": "opened_on" }, "adjust_final": true }),
                json!({ "kind": "advance", "to": { "source": "opened_on" } }),
            ];
            if !defaults.contains(step) {
                out.push("an opening step is a solve or advance step as the Studio adds it".to_owned());
            }
        }
        Piece::Overview { featured_positions, summary_position, summary_instalment_label } => {
            for position in featured_positions.iter().chain(std::iter::once(summary_position)) {
                need(d, "position", position, &mut out);
            }
            if summary_instalment_label.is_some() && !d.instalment {
                out.push("a summary instalment needs the instalment".to_owned());
            }
        }
        Piece::Action { id, action, transaction_type, .. } => {
            if !INPUTS.iter().any(|(kind, _)| kind == action) {
                out.push(format!("action {id}: unknown action kind {action}"));
            }
            if let Some(name) = transaction_type {
                need(d, "transaction type", name, &mut out);
            }
            out.extend(d.add("action", id));
        }
        Piece::ScheduleView { .. } => {
            if !d.instalment {
                out.push("a schedule view needs the instalment".to_owned());
            }
        }
    }
    d.pieces += 1;
    out
}

fn studio_problems(tour: &Tour) -> Vec<String> {
    let mut problems = Vec::new();
    if tour.start.is_none() {
        problems.push("a studio tour needs a start".to_owned());
    }
    if tour.seed.is_some() {
        problems.push("a studio tour names no seed".to_owned());
    }
    let mut declared = Declared::default();
    let mut actions: BTreeMap<String, (String, Option<String>)> = BTreeMap::new();
    let (mut published, mut opened) = (false, false);
    let mut seen = std::collections::HashSet::new();
    for step in &tour.steps {
        let mut say = |problem: String| problems.push(format!("step {}: {problem}", step.id));
        if !seen.insert(step.id.as_str()) {
            say(format!("duplicate step id {}", step.id));
        }
        let studio_screen = STUDIO_SCREENS.contains(&step.screen.as_str());
        let account_screen = SCREENS.contains(&step.screen.as_str());
        if !studio_screen && !account_screen {
            say(format!("unknown screen {}", step.screen));
        } else if account_screen && !opened {
            say("an account screen before the open step".to_owned());
        } else if studio_screen && opened {
            say("a studio screen after the open step".to_owned());
        }
        if step.with.is_some() {
            say("with is for account tours".to_owned());
        }
        for piece in &step.build {
            for problem in piece_problems(piece, &mut declared) {
                say(problem);
            }
            if let Piece::Action { id, action, transaction_type, .. } = piece {
                actions.insert(id.clone(), (action.clone(), transaction_type.clone()));
            }
        }
        if !step.build.is_empty() && (published || matches!(step.screen.as_str(), "studio:publish" | "studio:revision")) {
            say("pieces belong on a draft section before publishing".to_owned());
        }
        let values = step.values.clone().unwrap_or_default();
        for name in placeholders(&step.text) {
            if !values.contains_key(&name) {
                say(format!("placeholder {name} has no value"));
            }
        }
        let expect = step.expect.clone().unwrap_or_default();
        if expect.valid && declared.pieces == 0 {
            say("a checkpoint before any piece".to_owned());
        }
        let kind = step.action.as_ref().and_then(|a| a["kind"].as_str()).unwrap_or("");
        match kind {
            "" => {
                if step.control.is_some() || step.values.is_some() {
                    say("control and values need an action".to_owned());
                }
            }
            "publish" => {
                if step.screen != "studio:publish" {
                    say("publish is on the studio:publish screen".to_owned());
                }
                if published {
                    say("the tour publishes twice".to_owned());
                }
                published = true;
            }
            "open" => {
                if step.screen != "studio:revision" {
                    say("open is on the studio:revision screen".to_owned());
                }
                if !published {
                    say("open before publish".to_owned());
                }
                let action = step.action.as_ref().unwrap();
                if !action["label"].is_string() || !action["form"]["opened_on"].is_string() {
                    say("open needs a label and a form with opened_on".to_owned());
                }
                opened = true;
            }
            other => {
                if !opened {
                    say(format!("{other} before the open step"));
                }
                match step.control.as_ref().and_then(|c| actions.get(c).map(|found| (c, found))) {
                    None => say(format!("unknown control {}", step.control.as_deref().unwrap_or(""))),
                    Some((control, (action_kind, fixed))) => {
                        let action = step.action.as_ref().unwrap();
                        let same = action_kind == other
                            && fixed.as_deref().is_none_or(|t| action["transaction_type"] == t);
                        if !same {
                            say(format!("control {control} does not {other}"));
                        }
                    }
                }
            }
        }
        if let Some(name) = &expect.refused {
            if kind != "post" {
                say("refused is only for a post".to_owned());
            }
            if !declared.has("constraint", name) {
                say(format!("unknown constraint {name}"));
            }
        }
        for name in expect.positions.keys().filter(|n| !declared.has("position", n)) {
            say(format!("unknown position {name}"));
        }
        for name in expect.new_postings.keys().filter(|n| *n != "adjustment" && !declared.has("transaction type", n)) {
            say(format!("unknown transaction type {name}"));
        }
        if !expect.instalments.is_empty() && !declared.instalment {
            say("instalment expectations need the instalment".to_owned());
        }
    }
    problems
}

/// The reason of a constraint a studio tour adds, which the engine's refusal message carries.
pub fn constraint_reason(tour: &Tour, name: &str) -> Option<String> {
    tour.steps.iter().flat_map(|step| &step.build).find_map(|piece| match piece {
        Piece::Constraint { name: n, reason, .. } if n == name => Some(reason.clone()),
        _ => None,
    })
}
```

- [ ] **Step 6: Implement `fold`** in `engine/src/tours.rs` (add `use rust_decimal::Decimal; use std::str::FromStr; use serde_json::json;` at the top):

```rust
/// The configuration, presentation and bound calendar names a studio tour has built after one step.
#[derive(Debug, Clone, PartialEq)]
pub struct Built {
    pub step: String,
    pub configuration: Value,
    pub presentation: Value,
    pub calendars: Vec<String>,
}

/// Applies each step's pieces, in order, to the empty draft a run starts with (run number 1).
pub fn fold(tour: &Tour) -> Vec<Built> {
    let start = tour.start.as_ref().expect("a studio tour has a start");
    let mut configuration = json!({
        "name": format!("{}_1", start.name_prefix),
        "positions": [], "properties": [], "dates": [], "rates": [], "transaction_types": [],
        "schedule_types": [], "scheduled_transactions": [], "triggered_transactions": [],
    });
    let mut presentation = json!({
        "presentation_version": 1,
        "account_type": { "label": format!("{} (tour 1)", start.label) },
    });
    let mut calendars = Vec::new();
    let mut built = Vec::new();
    for step in &tour.steps {
        for piece in &step.build {
            apply(piece, &mut configuration, &mut presentation, &mut calendars);
        }
        built.push(Built {
            step: step.id.clone(),
            configuration: configuration.clone(),
            presentation: presentation.clone(),
            calendars: calendars.clone(),
        });
    }
    built
}

fn push(target: &mut Value, key: &str, item: Value) {
    if !target[key].is_array() {
        target[key] = json!([]);
    }
    target[key].as_array_mut().unwrap().push(item);
}

fn fraction(percent: &str) -> String {
    (Decimal::from_str(percent).expect("a decimal rate") / Decimal::from(100)).normalize().to_string()
}

fn apply(piece: &Piece, c: &mut Value, p: &mut Value, calendars: &mut Vec<String>) {
    match piece {
        Piece::Identity { description } => p["account_type"]["description"] = json!(description),
        Piece::Position { name, label, unit, replay_minimum } => {
            push(c, "positions", json!(name));
            p["positions"][name] = json!({ "label": label, "unit": unit });
            if let Some(minimum) = replay_minimum {
                c["replay_minimums"][name] = json!(minimum);
            }
        }
        Piece::Property { name, label, unit } => {
            push(c, "properties", json!(name));
            p["properties"][name] = json!({ "label": label, "unit": unit });
        }
        Piece::Date { name, label } => {
            push(c, "dates", json!(name));
            p["dates"][name] = json!({ "label": label });
        }
        Piece::Rate { name, effective, tiers } => {
            let rows: Vec<Value> = tiers
                .iter()
                .map(|t| json!({ "from": t.from, "to": t.to, "rate": fraction(&t.rate) }))
                .collect();
            let mut by_date = Map::new();
            by_date.insert(effective.clone(), Value::Array(rows));
            push(c, "rates", json!({ "name": name, "tiers": by_date }));
        }
        Piece::Calendar { name } => calendars.push(name.clone()),
        Piece::Schedule { name, frequency, interval, start, end_type, end, adjustment, calendar } => {
            let mut schedule = json!({
                "name": name, "frequency": frequency, "interval_expression": interval,
                "start_date_expression": start, "end_type": end_type,
                "end_date_expression": if end_type == "EndDate" { json!(end) } else { Value::Null },
                "number_of_repeats_expression": if end_type == "EndRepeats" { json!(end) } else { Value::Null },
                "business_day_adjustment": adjustment,
            });
            if let Some(calendar) = calendar {
                schedule["calendar_names"] = json!([calendar]);
            }
            push(c, "schedule_types", schedule);
        }
        Piece::TransactionType { name, label, rules, accrual, maximum_precision } => {
            push(c, "transaction_types", json!({
                "name": name, "rules": rules, "maximum_precision": maximum_precision.unwrap_or(false),
            }));
            p["transaction_types"][name] = json!({ "label": label });
            if *accrual == Some(true) {
                p["transaction_types"][name]["accrual"] = json!(true);
            }
        }
        Piece::Rule { name, schedule, timing, transaction_type, amount } => push(c, "scheduled_transactions", json!({
            "name": name, "schedule": schedule, "timing": timing,
            "transaction_type": transaction_type, "amount_expression": amount,
        })),
        Piece::Trigger { name, trigger, generated, amount } => push(c, "triggered_transactions", json!({
            "name": name, "trigger": trigger, "generated": generated, "amount_expression": amount,
        })),
        Piece::Constraint { name, expression, reason } => {
            push(c, "constraints", json!({ "name": name, "expression": expression, "reason": reason }));
        }
        Piece::Instalment { schedule, transaction_type, solve_for_zero_position, solve_for_date, timing } => {
            c["instalment"] = json!({
                "schedule": schedule, "transaction_type": transaction_type,
                "solve_for_zero_position": solve_for_zero_position, "solve_for_date": solve_for_date, "timing": timing,
            });
        }
        Piece::Field { id, label, field_type, unit, required, min, default } => {
            let mut field = json!({ "id": id, "label": label, "type": field_type });
            if let Some(unit) = unit { field["unit"] = json!(unit); }
            if *required == Some(true) { field["required"] = json!(true); }
            if let Some(min) = min { field["min"] = json!(min); }
            if let Some(default) = default { field["default"] = json!(default); }
            push(&mut p["opening"], "fields", field);
        }
        Piece::Source { target, value } => {
            let (kind, name) = target.split_once(':').expect("a checked source target");
            let key = if kind == "property" { "properties" } else { "dates" };
            p["opening"][key][name] = value.clone();
        }
        Piece::OpeningTransaction { transaction_type, amount } => {
            p["opening"]["opening_transaction"] = json!({ "transaction_type": transaction_type, "amount": amount });
        }
        Piece::OpeningStep { step } => push(&mut p["opening"], "steps", step.clone()),
        Piece::Overview { featured_positions, summary_position, summary_instalment_label } => {
            p["overview"] = json!({ "featured_positions": featured_positions, "summary_position": summary_position });
            if let Some(label) = summary_instalment_label {
                p["overview"]["summary_instalment"] = json!({ "label": label });
            }
        }
        Piece::Action { id, action, label, transaction_type } => {
            let mut item = json!({ "id": id, "kind": action, "label": label });
            if let Some(name) = transaction_type {
                item["transaction_type"] = json!(name);
            }
            push(p, "actions", item);
        }
        Piece::ScheduleView { columns, fixable } => {
            p["schedule"]["fixable"] = json!(fixable);
            if let Some(columns) = columns {
                p["schedule"]["columns"] = json!(columns);
            }
        }
    }
}
```

`serde_json`'s `IndexMut` turns a `Null` into an object when indexed by a string key, so `p["opening"]["properties"][name] = …` builds missing objects. The `Map` import already exists.

- [ ] **Step 7: Update `service.rs`.** In `list_tours` add `"kind": tour.kind,` to the `json!`. At the top of `open_tour_account`, after `find`:

```rust
        if tour.kind == crate::tours::Kind::Studio {
            return Err(ApiError::new(
                StatusCode::CONFLICT,
                "tour_kind",
                "This tour builds its account in the Product Studio.",
            ));
        }
        let seed_id = tour.seed.as_deref().ok_or_else(ApiError::internal)?;
        let (_, seed) = seed::find_seed(seed_id).ok_or_else(ApiError::internal)?;
```

and delete the old `let (_, seed) = …` line.

- [ ] **Step 8: Run the tests to check that they pass.**

Run: `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`
Expected: PASS, including `every_bundled_tour_is_valid`, `every_tour_reaches_its_expected_figures` (account tours), and the new `studio_tours` tests. `every_studio_tour_reaches_its_expected_figures` passes trivially on the stubs, which have no action steps. If `deny_unknown_fields` on the tagged `Piece` enum is rejected by serde at compile time, drop it from `Piece` only, and keep `an_unknown_piece_kind_does_not_parse` passing.

- [ ] **Step 9: Commit.**

```bash
git add engine/src/tours.rs engine/src/service.rs engine/src/tests/tours.rs engine/src/tests/studio_tours.rs engine/src/tests/mod.rs engine/fixtures/tours/build-simple-savings.tour.json engine/fixtures/tours/build-term-loan.tour.json
git commit -m "Let a tour build an Account Type in Studio, checked and replayed natively

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task F2: OpenAPI and the typed client

**Files:**
- Modify: `api/openapi.yaml` (`TourSummary`, `Tour`, `TourStep`, new `TourStart`, `TourPiece`, `TourStudioAction`)
- Regenerate: `src/generated/*` (via `bun run generate:api`)
- Modify: `src/account-api.ts` (export `TourPiece`, `TourKind`)
- Test: `engine/src/tests/conformance.rs` (existing; must still pass)

**Interfaces:**
- Produces: TS types `TourSummary.kind: 'account' | 'studio'`, `Tour.kind`, `Tour.start?: { name_prefix: string; label: string }`, `Tour.seed?: string`, `TourStep.title?`, `TourStep.why?`, `TourStep.build?: TourPiece[]`, `TourStep.expect.valid?`, `TourStep.expect.refused?`, `TourStep.action` that may be `{ kind: 'publish'; note?: string }` or `{ kind: 'open'; label: string; form: OpeningForm }`.

- [ ] **Step 1: Run the conformance test to see it fail on the stubs.**

Run: `cargo test -j 4 --manifest-path engine/Cargo.toml conformance -- --test-threads 4`
Expected: FAIL. `GET /tours` and `GET /tours/build-simple-savings` do not match the schema (`kind`, `start`, `build`, `studio:*` screens).

- [ ] **Step 2: Edit `api/openapi.yaml`.** Replace the `TourSummary`, `Tour` and `TourStep` schemas with:

```yaml
    TourSummary:
      type: object
      additionalProperties: false
      required: [id, kind, title, summary, order, steps]
      properties:
        id: { type: string }
        kind: { $ref: '#/components/schemas/TourKind' }
        title: { type: string }
        summary: { type: string }
        order: { type: integer }
        steps: { type: integer, description: Number of steps. }

    TourKind:
      type: string
      enum: [account, studio]
      description: An account tour runs on a seeded account; a studio tour builds an Account Type in Product Studio.

    TourStart:
      type: object
      additionalProperties: false
      required: [name_prefix, label]
      properties:
        name_prefix: { type: string, description: 'Each run builds the lineage <name_prefix>_<n>.' }
        label: { type: string, description: 'Each run is labelled "<label> (tour n)".' }

    Tour:
      type: object
      additionalProperties: false
      required: [id, kind, title, summary, order, steps]
      properties:
        id: { type: string }
        kind: { $ref: '#/components/schemas/TourKind' }
        title: { type: string }
        summary: { type: string }
        order: { type: integer }
        seed: { type: string, description: The bundled seed an account tour opens from. }
        start: { $ref: '#/components/schemas/TourStart' }
        steps: { type: array, items: { $ref: '#/components/schemas/TourStep' } }

    TourPiece:
      type: object
      description: >
        One thing a studio step adds to the draft. `kind` says which; the other fields follow the
        piece table in docs/superpowers/specs/2026-12-16-studio-walkthroughs-design.md.
      required: [kind]
      additionalProperties: true
      properties:
        kind:
          type: string
          enum: [identity, position, property, date, rate, calendar, schedule, transaction_type, rule, trigger,
                 constraint, instalment, field, source, opening_transaction, opening_step, overview, action, schedule_view]

    TourStudioAction:
      oneOf:
        - type: object
          additionalProperties: false
          required: [kind]
          properties:
            kind: { type: string, const: publish }
            note: { type: string }
        - type: object
          additionalProperties: false
          required: [kind, label, form]
          properties:
            kind: { type: string, const: open }
            label: { type: string }
            form: { $ref: '#/components/schemas/OpeningForm' }

    TourStep:
      type: object
      additionalProperties: false
      required: [id, screen, anchor, text]
      properties:
        id: { type: string }
        screen:
          type: string
          enum: [history, terms, compare, schedule, 'studio:overview', 'studio:rates', 'studio:schedules', 'studio:rules',
                 'studio:instalment', 'studio:opening', 'studio:screen', 'studio:publish', 'studio:revision']
        anchor: { type: string, description: A data-tour key on that screen. }
        with: { type: string, description: 'A seed account to compare with; compare screen only.' }
        title: { type: string, description: A studio step's heading. }
        text: { type: string, description: 'Plain text; {name} placeholders take the step values.' }
        why: { type: string, description: A studio step's design note. }
        build: { type: array, items: { $ref: '#/components/schemas/TourPiece' } }
        control: { type: string, description: The id of the display action the step uses. }
        values: { type: object, additionalProperties: { type: string } }
        action:
          oneOf:
            - $ref: '#/components/schemas/AccountAction'
            - $ref: '#/components/schemas/TourStudioAction'
        expect:
          type: object
          additionalProperties: false
          properties:
            positions: { type: object, additionalProperties: { type: string } }
            new_postings: { type: object, additionalProperties: { type: integer } }
            instalments: { type: object, additionalProperties: { type: string } }
            valid: { type: boolean, description: A studio checkpoint. The draft describes without problems. }
            refused: { type: string, description: The engine refuses this post with the named constraint. }
```

Check the name of the opening form schema with `grep -n "OpeningForm:" api/openapi.yaml`, and use it in `TourStudioAction`. Under `POST /tours/{id}/accounts`, add a `'409'` response that refers to the shared problem response used by other 409s in the file (`grep -n "'409'" api/openapi.yaml | head -3` shows the pattern), described as "A studio tour opens its account in Product Studio."

- [ ] **Step 3: Regenerate and lint.**

Run: `bun run generate:api && bun run lint:api`
Expected: the generator writes `src/generated/*`, and lint prints no errors.

- [ ] **Step 4: Export the new types** in `src/account-api.ts`, below `export type TourStep = …`:

```ts
export type TourPiece = Schemas['TourPiece'];
export type TourKind = Schemas['TourKind'];
```

- [ ] **Step 5: Run every check.**

Run: `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4 && bun run build`
Expected: PASS. `bun run build` fails wherever code reads `tour.seed` as a `string`. Fix each one by reading `tour.seed ?? ''` only where an account tour is certain, or by guarding on `tour.kind === 'account'`.

- [ ] **Step 6: Commit.**

```bash
git add api/openapi.yaml src/generated src/account-api.ts
git commit -m "Describe studio tours in the API contract

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task F3: Piece matching, run numbers and tour progress (browser library)

**Files:**
- Create: `src/lib/studio-pieces.ts`, `src/lib/studio-pieces.test.ts`
- Modify: `src/lib/tour.ts`, `src/lib/tour.test.ts`

**Interfaces:**
- Consumes: `Draft` (`src/lib/studio-drafts.ts`), `compareDecimal`, `shiftDecimal` (`src/lib/rate-tables.ts`), `studioPaths` (`src/components/studio/studio-routes.ts`), `SectionId` (`src/lib/studio-diagnostics.ts`).
- Produces:

```ts
// src/lib/studio-pieces.ts
export type Piece = /* discriminated union below */;
export type DraftLike = Pick<Draft, 'configuration' | 'presentation' | 'bindings'>;
export type ChecklistItem = { label: string; held: boolean };
export function pieceHeld(piece: Piece, draft: DraftLike): boolean;
export function pieceLabel(piece: Piece): string;
export function checklist(pieces: readonly Piece[], draft: DraftLike | undefined): ChecklistItem[];
export function nextRunNumber(prefix: string, lineages: readonly string[]): number;
export function constraintReason(tour: { steps: { build?: unknown[] }[] }, name: string): string | undefined;
export function actionMatches(piece: Extract<Piece, { kind: 'action' }>, action: { kind?: unknown; label?: unknown; transaction_type?: unknown }): boolean;
export function actionIds(pieces: readonly Piece[], actions: readonly { id: string }[]): Record<string, string>;
// src/lib/tour.ts
export type TourProgress = { tourId: string; step: number; accountId?: string; draftId?: string; revision?: string; lineage?: string; controls?: Record<string, string> };
export function stepPath(step: TourStep, progress: TourProgress): string | undefined;
export const completesOnApply: (step: TourStep) => boolean; // false for publish and open
```

- [ ] **Step 1: Write the failing tests.** `src/lib/studio-pieces.test.ts`:

```ts
import { expect, test } from 'bun:test';
import { asConfiguration } from './configuration-doc';
import { actionIds, checklist, constraintReason, nextRunNumber, pieceHeld, pieceLabel, type DraftLike, type Piece } from './studio-pieces';

const draft = (configuration: Record<string, unknown>, presentation: Record<string, unknown> = {}, bindings: DraftLike['bindings'] = []): DraftLike =>
  ({ configuration: asConfiguration({ name: 'x_1', ...configuration }), presentation: { presentation_version: 1, ...presentation } as DraftLike['presentation'], bindings });

const balance: Piece = { kind: 'position', name: 'balance', label: 'Balance', unit: 'currency', replay_minimum: '0' };

test('a position is held when its name, label, unit and replay minimum match', () => {
  const ok = draft({ positions: ['balance'], replay_minimums: { balance: '0.00' } }, { positions: { balance: { label: ' Balance ', unit: 'currency' } } });
  expect(pieceHeld(balance, ok)).toBe(true);
  const wrongLabel = draft({ positions: ['balance'], replay_minimums: { balance: '0' } }, { positions: { balance: { label: 'Bal', unit: 'currency' } } });
  expect(pieceHeld(balance, wrongLabel)).toBe(false);
  expect(pieceHeld(balance, draft({}))).toBe(false);
});

test('a rate compares percent tiers with the stored fractions, by from', () => {
  const piece: Piece = { kind: 'rate', name: 'interest', effective: '2026-01-01', tiers: [
    { from: '0', to: '10000', rate: '2.50' }, { from: '10000', to: '1000000000', rate: '3' }] };
  const stored = draft({ rates: [{ name: 'interest', tiers: { '2026-01-01': [
    { from: '10000', to: '1000000000', rate: '0.03' }, { from: '0', to: '10000.00', rate: '0.025' }] } }] });
  expect(pieceHeld(piece, stored)).toBe(true);
  const short = draft({ rates: [{ name: 'interest', tiers: { '2026-01-01': [{ from: '0', to: '10000', rate: '0.025' }] } }] });
  expect(pieceHeld(piece, short)).toBe(false);
});

test('expressions match without whitespace and only named fields count', () => {
  const rule: Piece = { kind: 'rule', name: 'accrual', schedule: 'daily', timing: 'EndOfDay', transaction_type: 'accrual',
    amount: 'round(accountType.interest.get_fee(value_date, 0, account.balance) / 365, 10)' };
  const stored = draft({ scheduled_transactions: [{ name: 'accrual', schedule: 'daily', timing: 'EndOfDay', transaction_type: 'accrual',
    amount_expression: 'round( accountType.interest.get_fee(value_date,0,account.balance) /365, 10 )' }] });
  expect(pieceHeld(rule, stored)).toBe(true);
});

test('a calendar is held when the draft binds it; sources and actions match their presentation', () => {
  expect(pieceHeld({ kind: 'calendar', name: 'US' }, draft({}, {}, [{ name: 'US', revision: 'cal-1' }]))).toBe(true);
  const source: Piece = { kind: 'source', target: 'date:maturity', value: { source: 'date_offset', from: { source: 'opened_on' }, months: { source: 'field', field: 'term_months' } } };
  expect(pieceHeld(source, draft({}, { opening: { dates: { maturity: { months: { field: 'term_months', source: 'field' }, from: { source: 'opened_on' }, source: 'date_offset' } } } }))).toBe(true);
  const action: Piece = { kind: 'action', id: 'deposit', action: 'post', label: 'Deposit', transaction_type: 'deposit' };
  expect(pieceHeld(action, draft({}, { actions: [{ id: 'action_1', kind: 'post', label: 'Deposit', transaction_type: 'deposit' }] }))).toBe(true);
  expect(actionIds([action], [{ id: 'advance', kind: 'advance' }, { id: 'action_1', kind: 'post', label: 'Deposit', transaction_type: 'deposit' }])).toEqual({ deposit: 'action_1' });
  const featured: Piece = { kind: 'overview', featured_positions: ['balance', 'accrued_interest'], summary_position: 'balance' };
  expect(pieceHeld(featured, draft({ positions: ['balance', 'accrued_interest'] }, { overview: { summary_position: 'balance' } }))).toBe(true);
});

test('the checklist ticks each piece and treats a missing draft as nothing held', () => {
  const pieces: Piece[] = [balance, { kind: 'position', name: 'accrued_interest', label: 'Accrued interest', unit: 'currency' }];
  const stored = draft({ positions: ['balance'], replay_minimums: { balance: '0' } }, { positions: { balance: { label: 'Balance', unit: 'currency' } } });
  expect(checklist(pieces, stored).map(item => item.held)).toEqual([true, false]);
  expect(checklist(pieces, undefined).map(item => item.held)).toEqual([false, false]);
  expect(pieceLabel(balance)).toBe('balance · Balance · currency · replay minimum 0');
});

test('the next run number follows the highest in use', () => {
  expect(nextRunNumber('simple_savings_tour', [])).toBe(1);
  expect(nextRunNumber('simple_savings_tour', ['simple_savings_tour_1', 'simple_savings_tour_3', 'other_9', 'simple_savings_tour_x'])).toBe(4);
});

test('a constraint reason is found by name', () => {
  const tour = { steps: [{ build: [{ kind: 'constraint', name: 'covered', expression: 'account.balance >= 0', reason: 'Insufficient funds' }] }] };
  expect(constraintReason(tour, 'covered')).toBe('Insufficient funds');
  expect(constraintReason(tour, 'nope')).toBeUndefined();
});
```

Add to `src/lib/tour.test.ts`:

```ts
import { readProgress, stepPath, completesOnApply } from './tour';

test('progress keeps a studio run and still reads an account run', () => {
  const store = new Map<string, string>();
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } as unknown as Storage;
  store.set('tour', JSON.stringify({ tourId: 'build-simple-savings', step: 2, draftId: 'abc', lineage: 'simple_savings_tour_1' }));
  expect(readProgress(storage)).toEqual({ tourId: 'build-simple-savings', step: 2, draftId: 'abc', lineage: 'simple_savings_tour_1' });
  store.set('tour', JSON.stringify({ tourId: 't', step: 0, accountId: 'a1' }));
  expect(readProgress(storage)).toEqual({ tourId: 't', step: 0, accountId: 'a1' });
  store.set('tour', JSON.stringify({ tourId: 't', step: 0 }));
  expect(readProgress(storage)).toBeUndefined();
});

test('a studio step routes to its draft section or the published revision', () => {
  const step = (screen: string) => ({ id: 's', screen, anchor: 'a', text: '' }) as never;
  const progress = { tourId: 't', step: 0, draftId: 'd1', revision: 'r1' };
  expect(stepPath(step('studio:rates'), progress)).toBe('#/studio/drafts/d1/rates');
  expect(stepPath(step('studio:overview'), progress)).toBe('#/studio/drafts/d1');
  expect(stepPath(step('studio:publish'), progress)).toBe('#/studio/drafts/d1');
  expect(stepPath(step('studio:revision'), progress)).toBe('#/studio/account-types/r1');
  expect(stepPath(step('history'), { ...progress, accountId: 'a1' })).toBe('#/accounts/detail/a1');
  expect(stepPath(step('history'), progress)).toBeUndefined();
});

test('publish and open do not complete on an account apply', () => {
  expect(completesOnApply({ id: 's', screen: 'studio:publish', anchor: 'a', text: '', action: { kind: 'publish' } } as never)).toBe(false);
});
```

Check the existing `src/lib/tour.test.ts` for its storage helper and reuse it instead of the inline one when it exists.

- [ ] **Step 2: Run the tests to check that they fail.**

Run: `bun test src/lib/studio-pieces.test.ts src/lib/tour.test.ts`
Expected: FAIL, because `./studio-pieces` does not exist and `stepPath` is not exported.

- [ ] **Step 3: Implement `src/lib/studio-pieces.ts`:**

```ts
import type { Draft } from './studio-drafts';
import { compareDecimal, shiftDecimal } from './rate-tables';

type Source = Record<string, unknown>;
export type Piece =
  | { kind: 'identity'; description: string }
  | { kind: 'position'; name: string; label: string; unit: string; replay_minimum?: string }
  | { kind: 'property'; name: string; label: string; unit: string }
  | { kind: 'date'; name: string; label: string }
  | { kind: 'rate'; name: string; effective: string; tiers: { from: string; to: string; rate: string }[] }
  | { kind: 'calendar'; name: string }
  | { kind: 'schedule'; name: string; frequency: string; interval: string; start: string; end_type: string; end?: string; adjustment: string; calendar?: string }
  | { kind: 'transaction_type'; name: string; label: string; rules: [string, string][]; accrual?: boolean; maximum_precision?: boolean }
  | { kind: 'rule'; name: string; schedule: string; timing: string; transaction_type: string; amount: string }
  | { kind: 'trigger'; name: string; trigger: string; generated: string; amount: string }
  | { kind: 'constraint'; name: string; expression: string; reason: string }
  | { kind: 'instalment'; schedule: string; transaction_type: string; solve_for_zero_position: string; solve_for_date: string; timing: string }
  | { kind: 'field'; id: string; label: string; type: string; unit?: string; required?: boolean; min?: string; default?: string }
  | { kind: 'source'; target: string; value: Source }
  | { kind: 'opening_transaction'; transaction_type: string; amount: Source }
  | { kind: 'opening_step'; step: Source }
  | { kind: 'overview'; featured_positions: string[]; summary_position: string; summary_instalment_label?: string }
  | { kind: 'action'; id: string; action: string; label: string; transaction_type?: string }
  | { kind: 'schedule_view'; columns?: string[]; fixable: boolean };

export type DraftLike = Pick<Draft, 'configuration' | 'presentation' | 'bindings'>;
export type ChecklistItem = { label: string; held: boolean };

// The presentation document is typed by the API schema; pieces read it loosely by key.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = Record<string, any>;

const text = (value: unknown) => (typeof value === 'string' ? value : '').trim();
const sameText = (a: unknown, b: unknown) => text(a) === text(b);
const sameExpression = (a: unknown, b: unknown) => text(a).replace(/\s+/g, '') === text(b).replace(/\s+/g, '');
function sameDecimal(a: unknown, b: unknown): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  try { return compareDecimal(a.trim(), b.trim()) === 0; } catch { return false; }
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical((value as Loose)[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const byName = <T extends { name?: unknown }>(list: readonly T[] | undefined, name: string) => list?.find(item => item.name === name);

export function pieceHeld(piece: Piece, draft: DraftLike): boolean {
  const c = draft.configuration as Loose;
  const p = (draft.presentation ?? {}) as Loose;
  switch (piece.kind) {
    case 'identity': return sameText(p.account_type?.description, piece.description);
    case 'position': return c.positions.includes(piece.name)
      && sameText(p.positions?.[piece.name]?.label, piece.label) && p.positions?.[piece.name]?.unit === piece.unit
      && (piece.replay_minimum === undefined || sameDecimal(c.replay_minimums?.[piece.name], piece.replay_minimum));
    case 'property': return c.properties.includes(piece.name)
      && sameText(p.properties?.[piece.name]?.label, piece.label) && p.properties?.[piece.name]?.unit === piece.unit;
    case 'date': return c.dates.includes(piece.name) && sameText(p.dates?.[piece.name]?.label, piece.label);
    case 'rate': {
      const rows: Loose[] | undefined = byName(c.rates as Loose[], piece.name)?.tiers?.[piece.effective];
      if (!rows || rows.length !== piece.tiers.length) return false;
      return piece.tiers.every(tier => rows.some(row => sameDecimal(row.from, tier.from) && sameDecimal(row.to, tier.to)
        && sameDecimal(row.rate, shiftDecimal(tier.rate, -2))));
    }
    case 'calendar': return draft.bindings.some(binding => binding.name === piece.name);
    case 'schedule': {
      const s = byName(c.schedule_types as Loose[], piece.name);
      if (!s) return false;
      const end = piece.end_type === 'EndDate' ? s.end_date_expression : s.number_of_repeats_expression;
      return s.frequency === piece.frequency && sameExpression(s.interval_expression, piece.interval)
        && sameExpression(s.start_date_expression, piece.start) && s.end_type === piece.end_type
        && (piece.end === undefined || sameExpression(end, piece.end))
        && (s.business_day_adjustment ?? 'AnyDay') === piece.adjustment
        && (piece.calendar === undefined || (s.calendar_names ?? []).includes(piece.calendar));
    }
    case 'transaction_type': {
      const t = byName(c.transaction_types as Loose[], piece.name);
      return !!t && same(t.rules, piece.rules) && sameText(p.transaction_types?.[piece.name]?.label, piece.label)
        && (piece.accrual === undefined || Boolean(p.transaction_types?.[piece.name]?.accrual) === piece.accrual)
        && (piece.maximum_precision === undefined || Boolean(t.maximum_precision) === piece.maximum_precision);
    }
    case 'rule': {
      const r = byName(c.scheduled_transactions as Loose[], piece.name);
      return !!r && r.schedule === piece.schedule && r.timing === piece.timing && r.transaction_type === piece.transaction_type
        && sameExpression(r.amount_expression, piece.amount);
    }
    case 'trigger': {
      const r = byName(c.triggered_transactions as Loose[], piece.name);
      return !!r && r.trigger === piece.trigger && r.generated === piece.generated && sameExpression(r.amount_expression, piece.amount);
    }
    case 'constraint': {
      const r = byName(c.constraints as Loose[] | undefined, piece.name);
      return !!r && sameExpression(r.expression, piece.expression) && sameText(r.reason, piece.reason);
    }
    case 'instalment': {
      const i = c.instalment as Loose | null | undefined;
      return !!i && i.schedule === piece.schedule && i.transaction_type === piece.transaction_type
        && i.solve_for_zero_position === piece.solve_for_zero_position && i.solve_for_date === piece.solve_for_date && i.timing === piece.timing;
    }
    case 'field': {
      const f = (p.opening?.fields as Loose[] | undefined)?.find(item => item.id === piece.id);
      return !!f && sameText(f.label, piece.label) && f.type === piece.type
        && (piece.unit === undefined || f.unit === piece.unit)
        && (piece.required === undefined || Boolean(f.required) === piece.required)
        && (piece.min === undefined || sameDecimal(f.min, piece.min))
        && (piece.default === undefined || sameText(f.default, piece.default));
    }
    case 'source': {
      const [kind, name] = piece.target.split(':');
      return same(p.opening?.[kind === 'property' ? 'properties' : 'dates']?.[name], piece.value);
    }
    case 'opening_transaction': {
      const o = p.opening?.opening_transaction;
      return !!o && o.transaction_type === piece.transaction_type && same(o.amount, piece.amount);
    }
    case 'opening_step': return ((p.opening?.steps as unknown[] | undefined) ?? []).some(step => same(step, piece.step));
    // Until the author orders them, the engine features every position in order.
    case 'overview': return same(p.overview?.featured_positions ?? c.positions, piece.featured_positions)
      && p.overview?.summary_position === piece.summary_position
      && (piece.summary_instalment_label === undefined || sameText(p.overview?.summary_instalment?.label, piece.summary_instalment_label));
    // A piece's id is the tour's own key: the Studio names actions action_<k> and cannot rename them.
    case 'action': return ((p.actions as Loose[] | undefined) ?? []).some(a => actionMatches(piece, a));
    case 'schedule_view': return (piece.columns === undefined || same(p.schedule?.columns, piece.columns))
      && Boolean(p.schedule?.fixable) === piece.fixable;
  }
}

const sourceText = (value: Source): string => {
  if (value.source === 'field') return 'field ' + String(value.field);
  if (value.source === 'fixed') return String(value.value);
  if (value.source === 'opened_on') return 'the opening date';
  if (value.source === 'percent') return 'percent of ' + sourceText(value.of as Source);
  if (value.source === 'date_offset') {
    const parts = (['years', 'months', 'days'] as const).filter(unit => value[unit]).map(unit => sourceText(value[unit] as Source) + ' ' + unit);
    return sourceText(value.from as Source) + ' plus ' + parts.join(', ');
  }
  return canonical(value);
};

export function pieceLabel(piece: Piece): string {
  switch (piece.kind) {
    case 'identity': return 'Description: ' + piece.description;
    case 'position': return [piece.name, piece.label, piece.unit, piece.replay_minimum !== undefined ? 'replay minimum ' + piece.replay_minimum : ''].filter(Boolean).join(' · ');
    case 'property': return [piece.name, piece.label, piece.unit].join(' · ');
    case 'date': return [piece.name, piece.label].join(' · ');
    case 'rate': return `${piece.name} from ${piece.effective}: ` + piece.tiers.map(t => `${t.from}–${t.to} at ${t.rate}%`).join(', ');
    case 'calendar': return 'Calendar ' + piece.name;
    case 'schedule': return `${piece.name} · ${piece.frequency} every ${piece.interval} from ${piece.start}`
      + (piece.end ? ` to ${piece.end}` : '') + (piece.adjustment !== 'AnyDay' ? ` · ${piece.adjustment}` : '') + (piece.calendar ? ` (${piece.calendar})` : '');
    case 'transaction_type': return `${piece.name} · ${piece.label} · ` + piece.rules.map(([op, position]) => `${op} ${position}`).join(', ')
      + (piece.accrual ? ' · accrual' : '');
    case 'rule': return `${piece.name} · ${piece.schedule}, ${piece.timing} → ${piece.transaction_type} of ${piece.amount}`;
    case 'trigger': return `${piece.name} · when ${piece.trigger} → ${piece.generated} of ${piece.amount}`;
    case 'constraint': return `${piece.name} · ${piece.expression} · “${piece.reason}”`;
    case 'instalment': return `Instalment on ${piece.schedule} as ${piece.transaction_type}, ${piece.solve_for_zero_position} to 0 on ${piece.solve_for_date}`;
    case 'field': return [piece.id, piece.label, piece.type, piece.unit, piece.required ? 'required' : '', piece.default !== undefined ? 'default ' + piece.default : ''].filter(Boolean).join(' · ');
    case 'source': return `${piece.target} comes from ${sourceText(piece.value)}`;
    case 'opening_transaction': return `On opening, post ${piece.transaction_type} of ${sourceText(piece.amount)}`;
    case 'opening_step': return 'On opening, ' + String(piece.step.kind);
    case 'overview': return `Overview: ${piece.featured_positions.join(', ')}; summary ${piece.summary_position}`
      + (piece.summary_instalment_label ? `; “${piece.summary_instalment_label}”` : '');
    case 'action': return `Action ${piece.label} (${piece.action}${piece.transaction_type ? ' ' + piece.transaction_type : ''})`;
    case 'schedule_view': return `Schedule${piece.columns ? ': ' + piece.columns.join(', ') : ''}${piece.fixable ? ', instalments can be fixed' : ''}`;
  }
}

/** Whether an authored action is the one an action piece describes: same kind, label and transaction type. */
export function actionMatches(piece: Extract<Piece, { kind: 'action' }>, action: { kind?: unknown; label?: unknown; transaction_type?: unknown }): boolean {
  return action.kind === piece.action && sameText(action.label, piece.label)
    && (piece.transaction_type === undefined || action.transaction_type === piece.transaction_type);
}

/** Maps each action piece's tour key to the id of the published action it became. */
export function actionIds(pieces: readonly Piece[], actions: readonly { id: string; kind?: unknown; label?: unknown; transaction_type?: unknown }[]): Record<string, string> {
  const ids: Record<string, string> = {};
  for (const piece of pieces) if (piece.kind === 'action') {
    const found = actions.find(action => actionMatches(piece, action));
    if (found) ids[piece.id] = found.id;
  }
  return ids;
}

export function checklist(pieces: readonly Piece[], draft: DraftLike | undefined): ChecklistItem[] {
  return pieces.map(piece => ({ label: pieceLabel(piece), held: draft ? pieceHeld(piece, draft) : false }));
}

export function nextRunNumber(prefix: string, lineages: readonly string[]): number {
  const pattern = new RegExp('^' + prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '_(\\d+)$');
  return 1 + Math.max(0, ...lineages.map(lineage => Number(pattern.exec(lineage)?.[1] ?? 0)));
}

export function constraintReason(tour: { steps: { build?: unknown[] }[] }, name: string): string | undefined {
  for (const step of tour.steps) for (const piece of (step.build ?? []) as Piece[]) {
    if (piece.kind === 'constraint' && piece.name === name) return piece.reason;
  }
  return undefined;
}
```

- [ ] **Step 4: Update `src/lib/tour.ts`.** Replace `TourProgress`, `readProgress` and `completesOnApply`, and add `stepPath`:

```ts
import { studioPaths } from '../components/studio/studio-routes';
import type { SectionId } from './studio-diagnostics';

export type TourProgress = {
  tourId: string; step: number;
  /** The account the tour follows: an account tour's from the start, a studio tour's from its open step. */
  accountId?: string;
  /** A studio run's draft, its lineage, and its published revision once published. */
  draftId?: string; lineage?: string; revision?: string;
  /** A studio run's action keys mapped to the published action ids, set at the open step. */
  controls?: Record<string, string>;
};

const STUDIO_ACTIONS = new Set(['publish', 'open']);
export const completesOnApply = (step: TourStep) =>
  step.action !== undefined && !isPreviewOnly(step) && !STUDIO_ACTIONS.has(step.action.kind);

/** Where a step happens, once the run has what it needs: a draft, a revision or an account. */
export function stepPath(step: TourStep, progress: TourProgress): string | undefined {
  if (step.screen.startsWith('studio:')) {
    const section = step.screen.slice('studio:'.length);
    if (section === 'revision') return progress.revision ? studioPaths.revision(progress.revision) : undefined;
    if (!progress.draftId) return undefined;
    return studioPaths.draft(progress.draftId, section === 'publish' ? undefined : section as SectionId);
  }
  return progress.accountId ? screenPath(progress.accountId, step) : undefined;
}

export function readProgress(storage: Storage): TourProgress | undefined {
  try {
    const value = JSON.parse(storage.getItem(TOUR_KEY) ?? 'null') as Partial<TourProgress> | null;
    if (!value || typeof value.tourId !== 'string' || typeof value.step !== 'number') return undefined;
    if (typeof value.accountId !== 'string' && typeof value.draftId !== 'string') return undefined;
    const progress: TourProgress = { tourId: value.tourId, step: value.step };
    for (const key of ['accountId', 'draftId', 'lineage', 'revision'] as const) {
      if (typeof value[key] === 'string') progress[key] = value[key];
    }
    if (value.controls && typeof value.controls === 'object') progress.controls = value.controls;
    return progress;
  } catch { return undefined; }
}
```

`isPreviewOnly` stays as it is. If `step.action.kind` does not type-check because `action` is now a union, read it as `(step.action as { kind: string }).kind`.

- [ ] **Step 5: Run the tests to check that they pass.**

Run: `bun test src && bun run build`
Expected: PASS. The provider and overlay still compile, because `accountId` is read where it is set; any compile error from `accountId` now being optional is fixed in F5, so if `bun run build` fails only on `tour-provider.tsx`, `tour-overlay.tsx` or `configured-accounts.tsx`, guard those reads with `?? ''` now and leave the real change to F5.

- [ ] **Step 6: Commit.**

```bash
git add src/lib/studio-pieces.ts src/lib/studio-pieces.test.ts src/lib/tour.ts src/lib/tour.test.ts src/components/tour src/components/configured-accounts.tsx
git commit -m "Match tour pieces against a Studio draft and route studio steps

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task F4: Studio, opening and dialog anchors

The revamp shipped anchors on cards, rows, rate tiers, rule amounts, calendars, the bar and the revision view (revamp spec §4). Playing pieces also needs an anchor on each input the tours fill. This task **reuses every shipped anchor** and adds only the missing ones. It adds `data-tour` attributes, a `tour` prop on three shared primitives, `rowTour` on two tables, and `name="mode"` on the opening form's mode select. It changes no behaviour.

**Files:**
- Modify (shared primitives):
  - `src/components/studio/ui/editable-table.tsx`: an `addTour?: string` prop on `EditableTable`, rendered as `data-tour` on its add button.
  - `src/components/studio/ui/side-panel.tsx`: `data-tour="studio:panel:close"` on the close button (aria-label `Close …`).
  - `src/components/studio/expression-field.tsx`: none, because it already takes `tour`.
  - `src/components/studio/sections/opening/source-picker.tsx`: a `tour?: string` prop. It puts `<tour>:kind` on the kind select, `<tour>:field` on the `FieldSelect`, `<tour>:offset-from` on the offset's from select, `<tour>:offset-<unit>` on each `OffsetControl` select, and `<tour>:value` on the fixed-value input.
- Modify (sections): `src/components/studio/sections/overview.tsx`, `rates.tsx`, `schedules.tsx`, `rules.tsx`, `instalment.tsx`, `opening.tsx`, `opening/fields.tsx`, `opening/sources.tsx`, `opening/opening-transaction-editor.tsx`, `screen/overview.tsx`, `screen/ordered.tsx`, `screen/actions.tsx`, `screen/ledger.tsx`, and `src/components/studio/publish-dialog.tsx`.
- Modify (outside the Studio): `src/components/opening-form.tsx` (`name="mode"`), `src/components/configured-accounts.tsx` (`submitTour="opening:review"` on `OpenConfiguredAccount`'s `OpeningForm`, and `opening:confirm`), `src/components/action-dialog.tsx` (`dialog:error`).
- Test: `e2e/studio-anchors.spec.ts`

**Interfaces: the anchor contract.** `<n>` is a name or id, and `<i>` counts from 1 unless noted. "Shipped" anchors exist on `main` and must not be renamed.

| Anchor | Control (shipped aria-label or text) | Status |
|---|---|---|
| `studio:new`, `studio:nav:<section>`, `studio:draft-state`, `studio:validate`, `studio:publish`, `studio:publish-confirm`, `studio:open-account` | catalog link, nav links, bar, publish dialog, revision view | shipped |
| `transaction-types`, `rules`, `schedules`, `instalment`, `constraints`, `opening-fields`, `opening-sources`, `opening-steps`, `screen-overview`, `screen-actions`, `screen-schedule` | section cards | shipped |
| `position:<n>`, `property:<n>`, `date:<n>`, `transaction-type:<n>`, `schedule:<n>`, `opening-field:<id>`, `rule:<n>`, `step:<index from 0>`, `rate:<t>`, `calendar:<n>` | rows, cards and rule/step cards | shipped |
| `rate:<t>:date:<d>`, `rate:<t>:tier:<i>:from\|to\|rate`, `rate:<t>:add-tier`, `rule:<n>:amount`, `calendar:<n>:default` | rate tabs and tiers, rule amount, "Default calendar <n>" | shipped |
| `studio:identity`, `studio:identity:description` | Identity card; "Description" | new |
| `studio:positions`, `studio:properties`, `studio:dates`; `…:add` | the three Overview tables' cards; "Add position" and so on | new |
| `<kind>:<n>:name` | the `InlineName` of a row, card or panel (its "Rename <n>" button and "New name for <n>" input sit inside), for `position`, `property`, `date`, `transaction-type`, `schedule`, `rate`, `rule`, `opening-field` | new |
| `position:<n>:label\|unit\|replay-minimum`, `property:<n>:label\|unit`, `date:<n>:label` | "Label of <n>", "Unit of <n>", "Replay minimum of <n>" | new |
| `studio:rates:add` | "Add rate table" | new |
| `studio:add-calendar:choice`, `studio:add-calendar:bind` | "Calendar to bind", "Bind calendar" | new |
| `schedules:add`; `schedule:<n>:frequency\|interval\|start\|end-type\|end\|adjustment`; `schedule:<n>:calendar:<c>` | "Add schedule"; the row's "Frequency of <n>", "Every of <n>", "Starts of <n>", "Ends of <n>", "End date of <n>" or "Repeats of <n>", "Business-day rule of <n>"; "Calendar <c> for <n>" | new; `interval`, `start` and `end` go on the `ExpressionField`s through their `tour` prop |
| `transaction-types:add`; `transaction-type:<n>:label\|accrual\|details` | "Add transaction type"; "Label of <n>", "Accrual of <n>", "Details of <n>" | new |
| `transaction-type:<n>:add-rule`, `transaction-type:<n>:rule:<i>:op\|position`, `transaction-type:<n>:maximum-precision` | side panel: "Add position rule", "Operation of rule <i>", "Position of rule <i>", the "Maximum precision" checkbox | new |
| `studio:add-rule`, `studio:add-rule:scheduled\|triggered` | "Add rule" menu trigger and its "Scheduled" and "Triggered" items | new |
| `rule:<n>:schedule\|timing\|posts\|trigger` | rule side panel: "Schedule", "Timing", "Posts", "Trigger" | new |
| `constraints:add`; `constraint:<n>` (row, through `rowTour`); `constraint:<n>:name\|expression\|reason` | "Add constraint"; "Name of constraint <i>", "Rule of constraint <i>", "Message of constraint <i>" | new |
| `studio:instalment:enabled\|timing\|schedule\|transaction-type\|position\|date` | "Instalment on", "Timing", "Paid on schedule", "Posts", "Solve so this position reaches zero", "Solve for date" | new |
| `opening-fields:add`; `opening-field:<id>:details\|label\|type\|unit\|required\|min\|default` | "Add field"; the button that opens the field's side panel, "Label of <id>", "Type of <id>", "Unit of <id>", "Required for <id>", "Minimum of <id>", "Default of <id>" | new |
| `source:<property\|date>:<n>` (row, through `rowTour`), `…:comes-from`, `…:field`, `…:value`, `…:formula` (the `SourcePicker`'s `tour`) | "Where values come from": "Comes from", "Field for <n>", "Fixed value for <n>", "Formula for <n>" | new |
| `studio:opening-transaction`, `studio:opening-transaction:amount` (the `SourcePicker`'s `tour`) | "Opening transaction"; "Amount of the opening transaction" | new |
| `studio:opening-steps:add`, `studio:opening-steps:add:<kind>` | "Add step" menu trigger and its items | new |
| `studio:overview:featured:add`, `studio:overview:featured:<n>:remove`, `studio:overview:summary-position`, `studio:overview:summary-instalment-label` | "Add to Featured positions", "Remove <n> …" in the featured list, "Summary position", "Summary instalment label" | new |
| `screen-actions:add`; `screen-action:<id>` (row, through `rowTour`); `screen-action:<id>:label\|kind\|transaction-type\|remove` | "Add action"; "Label of <id>", "Kind of <id>", "Transaction type of <id>", "Remove …" | new |
| `studio:schedule-view:fixable` | "Instalments can be fixed" | new |
| `studio:publish-note` | the publish dialog's Note input | new |
| `opening:review`, `opening:confirm` | Open account page: "Review opening", then the page's "Open account" button. The confirm dialog's own "Open account" is the shipped `dialog:apply`. | new |
| `dialog:error` | the action dialog's error notice (`role="alert"`) | new |

Four things the shipped editors decide, which the play code in F5 follows:
- **New rows get default names.** Adding gives `position1`, `property1`, `date1`, `rate1`, `schedule1`, `transaction1`, `scheduled1` or `triggered1`, `constraint1`, a generated field id, and `action_<k>`. The play code finds the new row by comparing the two-segment anchors of the row prefix before and after **add**, then renames it through `<kind>:<old>:name` (or, for a constraint, by typing into `constraint:<old>:name`).
- **Action ids cannot be renamed.** The Actions table has no id column, and the first edit writes the engine's default actions (`post`, `advance`, `forecast`, `solve`, `override`, and `property` or `date` where they apply) before the new row. So a tour's `action` piece `id` is a **tour-local key**, not the published id. F3 matches action pieces by kind, label and transaction type, and F5 maps a step's `control` to the live action id.
- **Featured positions default to every position.** Until the author orders them, the engine features every position in order. F3 matches an `overview` piece's `featured_positions` against that default when the presentation names none.
- **Expressions sit behind "Show as text".** Schedule and rule expressions are `ExpressionField`s. The play code clicks "Show as text" inside the anchor when it is there, fills the textbox and presses Enter. Rule amounts go through the shipped `setRuleAmount` driver, and rate dates and tiers through `addEffectiveDate` and `setRateTier`.

- [ ] **Step 1: Write the failing e2e** `e2e/studio-anchors.spec.ts`:

```ts
import { confirmOpening, expect, resetWorkspace, test } from './fixtures';

const at = (page: import('@playwright/test').Page, key: string) => page.locator(`[data-tour="${key}"]`);

test('a blank draft carries the anchors the tours build with', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/studio/account-types');
  await at(page, 'studio:new').click();
  await expect(page).toHaveURL(/#\/studio\/drafts\//);
  await expect(at(page, 'studio:identity:description')).toBeEditable();
  await at(page, 'studio:positions:add').click();
  await expect(at(page, 'position:position1')).toBeVisible();
  await at(page, 'position:position1:name').getByRole('button', { name: 'Rename position1' }).click();
  await at(page, 'position:position1:name').getByRole('textbox').fill('balance');
  await at(page, 'position:position1:name').getByRole('textbox').press('Enter');
  for (const key of ['position:balance:label', 'position:balance:unit', 'position:balance:replay-minimum']) await expect(at(page, key)).toBeVisible();
  const expectAnchors = async (section: string, keys: string[]) => {
    await at(page, `studio:nav:${section}`).click();
    for (const key of keys) await expect(at(page, key), key).toBeVisible();
  };
  await expectAnchors('rates', ['studio:rates:add']);
  await expectAnchors('schedules', ['schedules:add', 'studio:add-calendar:choice', 'studio:add-calendar:bind']);
  await at(page, 'schedules:add').click();
  for (const key of ['frequency', 'interval', 'start', 'end-type', 'adjustment']) await expect(at(page, `schedule:schedule1:${key}`), key).toBeVisible();
  await expectAnchors('rules', ['transaction-types:add', 'studio:add-rule']);
  await at(page, 'transaction-types:add').click();
  await at(page, 'transaction-type:transaction1:details').click();
  await expect(at(page, 'transaction-type:transaction1:add-rule')).toBeVisible();
  await expect(at(page, 'transaction-type:transaction1:maximum-precision')).toBeVisible();
  await at(page, 'studio:panel:close').click();
  await expectAnchors('instalment', ['studio:instalment:enabled', 'constraints:add']);
  await expectAnchors('opening', ['opening-fields:add', 'studio:opening-transaction', 'studio:opening-steps:add']);
  await expectAnchors('screen', ['studio:overview:summary-position']);
});

test('the open account page and the action dialog carry their anchors', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts/new/tiered-savings-v2');
  await expect(page.locator('select[name="mode"]')).toBeVisible();
  await page.getByLabel('Account name').fill('Anchors');
  await page.getByLabel('Opening date').fill('2026-12-01');
  await page.getByLabel(/deposit/i).first().fill('100');
  await at(page, 'opening:review').click();
  await expect(at(page, 'opening:confirm')).toBeVisible();
  await confirmOpening(page);
  await at(page, 'action:withdraw').click();
  const dialog = at(page, 'dialog');
  await dialog.getByLabel(/amount/i).first().fill('99999999');
  await at(page, 'dialog:preview').click();
  await expect(at(page, 'dialog:error')).toBeVisible();
});
```

Before running it, check the two things this spec assumes about the seed. The tiered savings opening path is `#/accounts/new/<revision>`: `grep -n "accounts/new" src/main.tsx e2e/*.ts | head`. The withdraw action id comes from `grep -n '"id"' engine/fixtures/tiered-savings.presentation.json`. Adjust the second test to what they print.

- [ ] **Step 2: Run it to check that it fails.**

Run: `bunx playwright test -c playwright.local.config.ts e2e/studio-anchors.spec.ts --project chromium`
Expected: FAIL at the first new anchor (`studio:identity:description`).

- [ ] **Step 3: Add the anchors.** Work down the table's "new" rows:
  - `EditableTable`'s `addTour` covers every `…:add` on a table. Pass `addTour="studio:positions:add"` from `NamesTable`, and so on.
  - `InlineName` already takes `tour`. Pass `<kind>:<name>:name` at each call site: `overview.tsx`, `rates.tsx` (card summary), `schedules.tsx`, `rules.tsx` (types table and rule panel), `opening/fields.tsx` (field panel).
  - `TextCell` already takes `tour`. Pass it at each listed cell. For selects and checkboxes, add `data-tour` next to the existing `aria-label`.
  - Give the Constraints, Where-values-come-from and Actions tables a `rowTour`. For the sources rows the key is `source:<property|date>:<name>`, where `<property|date>` is the singular of the row's kind.
  - Pass `tour={'source:' + kind + ':' + name + ':formula'}` and `tour="studio:opening-transaction:amount"` to the two `SourcePicker` call sites.
  - In `opening-form.tsx`, add `name="mode"` to `<select id="opening-mode">`. The form keeps reading `mode` from state.
  - In `configured-accounts.tsx`'s `OpenConfiguredAccount`, pass `submitTour="opening:review"` to its `OpeningForm`, and put `data-tour="opening:confirm"` on the page's **Open account** button (the one that sets `confirming`).
  - In `action-dialog.tsx`, put `data-tour="dialog:error"` on the `<p className="notice error" role="alert">`.
  - In `publish-dialog.tsx`, put `data-tour="studio:publish-note"` on the Note input.

- [ ] **Step 4: Run the tests to check that they pass.**

Run: `bunx playwright test -c playwright.local.config.ts e2e/studio-anchors.spec.ts e2e/studio-walkthrough.spec.ts e2e/studio-no-json.spec.ts e2e/tour.spec.ts --project chromium`
Expected: PASS. The revamp's walkthrough and no-JSON specs still pass, because only attributes changed.

- [ ] **Step 5: Commit.**

```bash
git add src/components e2e/studio-anchors.spec.ts
git commit -m "Give every Studio control a tour builds with its own anchor

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task F5: Player: studio runs, the checklist, play, publish, open and refusals

**Files:**
- Modify: `src/components/tour/tour-driver.ts` (export helpers, refused play)
- Create: `src/components/tour/studio-play.ts`
- Create: `src/components/tour/studio-run.ts`
- Create: `src/components/tour/tour-checklist.tsx` (minimal; Lane C owns it after this task)
- Modify: `src/components/tour/tour-provider.tsx`, `src/components/tour/tour-overlay.tsx`
- Modify: `src/components/account-action-dialog.tsx` (`onRejected`), `src/components/configured-accounts.tsx` (pass it)
- Test: `src/components/tour/studio-run.test.ts`, `e2e/studio-play.spec.ts`

**Interfaces:**
- Consumes: everything F1–F4 produce; `draftStore` (`src/components/studio/drafts-context.ts`); `blankDraft`, `lineageOf` (`src/lib/studio-drafts.ts`); `asConfiguration`; `assembleDraft` (`src/lib/studio-assemble.ts`); `studioDrivers` (`src/components/studio/tour-drivers.ts`).
- Produces: the frozen interfaces listed at the top of this plan.

- [ ] **Step 1: Write the failing unit test** `src/components/tour/studio-run.test.ts`:

```ts
import { expect, test } from 'bun:test';
import { runDraft } from './studio-run';

test('a run draft is a new draft named and labelled for its run number', () => {
  const draft = runDraft({ name_prefix: 'simple_savings_tour', label: 'Simple Savings' }, ['simple_savings_tour_2'], () => 'abc');
  expect(draft.id).toBe('abc');
  expect(draft.origin).toBe('new');
  expect(draft.configuration.name).toBe('simple_savings_tour_3');
  expect(draft.presentation?.account_type?.label).toBe('Simple Savings (tour 3)');
  expect(draft.configuration.positions).toEqual([]);
});
```

- [ ] **Step 2: Write the failing e2e** `e2e/studio-play.spec.ts`. It plays one piece of every kind on a scratch draft, through the debug hook that `studio-play.ts` installs when `localStorage['tour.debug'] === '1'`:

```ts
import { expect, resetWorkspace, test } from './fixtures';

const pieces = [
  { kind: 'identity', description: 'Every kind of piece.' },
  { kind: 'position', name: 'principal', label: 'Principal', unit: 'currency', replay_minimum: '0' },
  { kind: 'property', name: 'loan_amount', label: 'Loan amount', unit: 'currency' },
  { kind: 'property', name: 'fee_rate', label: 'Fee rate', unit: 'percent' },
  { kind: 'date', name: 'maturity', label: 'Maturity date' },
  { kind: 'rate', name: 'interest', effective: '2026-01-01', tiers: [{ from: '0', to: '10000', rate: '2.5' }, { from: '10000', to: '1000000000', rate: '3' }] },
  { kind: 'calendar', name: 'US' },
  { kind: 'schedule', name: 'monthly', frequency: 'Monthly', interval: '1', start: 'account.start_date + months(1)', end_type: 'EndDate', end: 'account.maturity', adjustment: 'NextBusinessDay', calendar: 'US' },
  { kind: 'transaction_type', name: 'disburse', label: 'Loan advance', rules: [['Credit', 'principal']] },
  { kind: 'transaction_type', name: 'repayment', label: 'Repayment', rules: [['Debit', 'principal']], maximum_precision: true },
  { kind: 'rule', name: 'disburse', schedule: 'monthly', timing: 'StartOfDay', transaction_type: 'disburse', amount: 'account.loan_amount' },
  { kind: 'trigger', name: 'fee', trigger: 'disburse', generated: 'repayment', amount: 'transaction.amount * account.fee_rate' },
  { kind: 'constraint', name: 'covered', expression: 'account.principal >= 0', reason: 'Overpaid' },
  { kind: 'instalment', schedule: 'monthly', transaction_type: 'repayment', solve_for_zero_position: 'principal', solve_for_date: 'maturity', timing: 'EndOfDay' },
  { kind: 'field', id: 'loan_amount', label: 'Loan amount', type: 'decimal', unit: 'currency', required: true, min: '1' },
  { kind: 'field', id: 'fee_percent', label: 'Fee', type: 'decimal', unit: 'percent', default: '1' },
  { kind: 'field', id: 'term_months', label: 'Term', type: 'integer', unit: 'months', default: '12' },
  { kind: 'source', target: 'property:loan_amount', value: { source: 'field', field: 'loan_amount' } },
  { kind: 'source', target: 'property:fee_rate', value: { source: 'percent', of: { source: 'field', field: 'fee_percent' } } },
  { kind: 'source', target: 'date:maturity', value: { source: 'date_offset', from: { source: 'opened_on' }, months: { source: 'field', field: 'term_months' } } },
  { kind: 'opening_transaction', transaction_type: 'disburse', amount: { source: 'field', field: 'loan_amount' } },
  { kind: 'opening_step', step: { kind: 'solve', from: { source: 'opened_on' }, adjust_final: true } },
  { kind: 'overview', featured_positions: ['principal'], summary_position: 'principal', summary_instalment_label: 'Monthly payment' },
  { kind: 'action', id: 'day_end', action: 'advance', label: 'Run day ends' },
  { kind: 'action', id: 'pay', action: 'post', label: 'Pay', transaction_type: 'repayment' },
  { kind: 'schedule_view', fixable: true },
];

test('every kind of piece plays through the real Studio controls', async ({ page }) => {
  test.setTimeout(180_000);
  await resetWorkspace(page);
  await page.goto('#/studio/account-types');
  await page.evaluate(() => localStorage.setItem('tour.debug', '1'));
  await page.locator('[data-tour="studio:new"]').click();
  await expect(page).toHaveURL(/#\/studio\/drafts\/([^/]+)/);
  const draftId = /#\/studio\/drafts\/([^/?]+)/.exec(page.url())![1];
  const held = await page.evaluate(async ({ draftId, pieces }) => {
    const play = (window as unknown as { __tourPlay: { playPieces(step: unknown, options: unknown): Promise<void>; held(pieces: unknown[], id: string): boolean[] } }).__tourPlay;
    await play.playPieces({ id: 'all', screen: 'studio:overview', anchor: 'x', text: '', build: pieces }, { draftId, reducedMotion: true });
    return play.held(pieces, draftId);
  }, { draftId, pieces });
  expect(held).toEqual(pieces.map(() => true));
});
```

- [ ] **Step 3: Run both to check that they fail.**

Run: `bun test src/components/tour/studio-run.test.ts; bunx playwright test -c playwright.local.config.ts e2e/studio-play.spec.ts --project chromium`
Expected: FAIL. `./studio-run` does not exist, and `window.__tourPlay` is undefined.

- [ ] **Step 4: Export the driver helpers** in `src/components/tour/tour-driver.ts`. Export `sleep`, `aborted`, `find` and `click`. Rename `type` to `typeInto`, export it, and make `setValue` handle textareas:

```ts
export function setValue(field: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) {
  const prototype = field instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Waits until `check` returns a value, or fails after TIMEOUT. */
export async function until<T>(check: () => T | undefined | false, signal?: AbortSignal, what = 'the change'): Promise<T> {
  const started = performance.now();
  while (performance.now() - started < TIMEOUT) {
    const found = check();
    if (found) return found;
    await sleep(50, signal);
  }
  throw new Error(`The tour could not see ${what}. Reset the scenario to start again.`);
}
```

In `typeInto`, take `HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement`. Selects, dates and checkboxes take whole values.

In `playStep`, replace the two lines after the Preview click with:

```ts
    const refused = step.expect?.refused !== undefined;
    const outcome = await until(() => dialog.querySelector('[data-tour="dialog:preview-result"]') ? 'preview'
      : refused && dialog.querySelector('[data-tour="dialog:error"]') ? 'error' : undefined, signal, 'the preview');
    if (!still) await sleep(1200, signal);
    if (outcome === 'error') {
      // The engine refused, as the step expects. Close the dialog; the step advanced on the refusal.
      await click(await find('[data-tour="dialog:close"]', signal, dialog), still, signal);
      return;
    }
```

- [ ] **Step 5: Report refusals from the dialog.** In `src/components/account-action-dialog.tsx`, add the prop `onRejected?: (message: string) => void` with the doc comment `/** The engine refused the action (a guided tour waits for some refusals). */`. In `failed()`, after `setError(…)`, call `onRejected?.(failure instanceof Error ? failure.message : String(failure))`. In `configured-accounts.tsx`, pass `onRejected={message => { if (tour?.accountId === id) tour.refused(message); }}` next to `onApplied`.

- [ ] **Step 6: Implement `src/components/tour/studio-run.ts`:**

```ts
import { useEffect, useState } from 'react';
import type { AccountApi, CalendarRevision, Tour, TourStep } from '../../account-api';
import { asConfiguration } from '../../lib/configuration-doc';
import type { Presentation } from '../../lib/presentation-doc';
import { assembleDraft } from '../../lib/studio-assemble';
import { blankDraft, lineageOf, type Draft } from '../../lib/studio-drafts';
import { checklist, nextRunNumber, type ChecklistItem, type Piece } from '../../lib/studio-pieces';
import { draftStore } from '../studio/drafts-context';

type Start = NonNullable<Tour['start']>;

/** The new draft a studio run starts from, named and labelled for the next run number. */
export function runDraft(start: Start, lineages: readonly string[], newId?: () => string): Omit<Draft, 'updated_at'> {
  const n = nextRunNumber(start.name_prefix, lineages);
  const blank = newId ? blankDraft(newId) : blankDraft();
  return {
    ...blank,
    configuration: asConfiguration({ name: `${start.name_prefix}_${n}` }),
    presentation: { presentation_version: 1, account_type: { label: `${start.label} (tour ${n})` } } as Presentation,
  };
}

/** Saves a run's draft and returns its id and lineage. */
export async function startStudioRun(api: AccountApi, tour: Tour): Promise<{ draftId: string; lineage: string }> {
  if (!tour.start) throw new Error('This tour has no start.');
  const lineages = [...(await api.listTypes()).map(type => type.lineage), ...draftStore.list().map(lineageOf)];
  const saved = draftStore.save({ ...runDraft(tour.start, lineages), updated_at: new Date().toISOString() });
  return { draftId: saved.id, lineage: lineageOf(saved) };
}

export type StudioStepState = { items?: ChecklistItem[]; valid?: boolean; draftMissing: boolean };

/** Polls the run's draft while a build step or checkpoint is showing: the checklist, and whether the draft describes. */
export function useStudioStep(api: AccountApi, step: TourStep | undefined, draftId: string | undefined, published: boolean): StudioStepState {
  const [state, setState] = useState<StudioStepState>({ draftMissing: false });
  const build = step?.build as Piece[] | undefined;
  const checkpoint = step?.expect?.valid === true;
  useEffect(() => {
    setState({ draftMissing: false });
    if (!draftId || published) return;
    let active = true, timer = 0, validatedAt = '';
    const calendars: Record<string, CalendarRevision> = {};
    const tick = async () => {
      const draft = draftStore.get(draftId);
      if (!draft) { setState({ draftMissing: true }); return; }
      const items = checklist(build ?? [], draft);
      setState(previous => JSON.stringify(previous.items) === JSON.stringify(items) && !previous.draftMissing
        ? previous : { ...previous, items, draftMissing: false });
      if (!checkpoint || draft.updated_at === validatedAt) return;
      validatedAt = draft.updated_at;
      setState(previous => ({ ...previous, valid: undefined }));
      let valid = false;
      try {
        for (const binding of draft.bindings) calendars[binding.revision] ??= await api.getCalendar(binding.revision);
        const assembled = assembleDraft(draft, calendars);
        if (assembled) {
          await api.describeType(assembled as Record<string, unknown>, draft.presentation as Record<string, unknown> | undefined);
          valid = true;
        }
      } catch { valid = false; }
      if (active && validatedAt === draft.updated_at) setState(previous => ({ ...previous, valid }));
    };
    const loop = () => { void tick().finally(() => { if (active) timer = window.setTimeout(loop, 300); }); };
    loop();
    return () => { active = false; clearTimeout(timer); };
  }, [api, draftId, build, checkpoint, published]);
  return state;
}
```

- [ ] **Step 7: Implement `src/components/tour/studio-play.ts`:**

```ts
import type { TourStep } from '../../account-api';
import { pieceHeld, type Piece } from '../../lib/studio-pieces';
import { draftStore } from '../studio/drafts-context';
import { studioDrivers } from '../studio/tour-drivers';
import { aborted, click, find, typeInto, until } from './tour-driver';

export type PlayOptions = { draftId: string; reducedMotion?: boolean; signal?: AbortSignal };
type Ctx = { still: boolean; signal?: AbortSignal };
type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const at = (key: string) => `[data-tour="${CSS.escape(key)}"]`;
const present = (key: string) => document.querySelector(at(key)) !== null;
const ROW_DEFAULTS = new Set(['post', 'advance', 'forecast', 'solve', 'override', 'property', 'date']);

async function press(key: string, x: Ctx) {
  await click(await find(at(key), x.signal), x.still, x.signal);
}

/** Presses Enter on a field: a Studio cell, a rename and an expression all commit on Enter. */
function enter(field: Element) {
  for (const type of ['keydown', 'keyup'] as const) {
    field.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
  }
}

/** The field an anchor names: the anchored element itself, or the one input, select or textarea inside it. */
async function fieldAt(key: string, x: Ctx): Promise<Field> {
  const element = await find(at(key), x.signal);
  const field = element.matches('input, select, textarea') ? element : element.querySelector('input, select, textarea');
  if (!field) throw new Error(`The tour found ${key} but no field in it.`);
  return field as Field;
}

/** Types or chooses a value and commits it. */
async function put(key: string, value: string, x: Ctx) {
  const field = await fieldAt(key, x);
  if (field instanceof HTMLInputElement && field.type === 'checkbox') throw new Error(`${key} is a checkbox`);
  if (field.value !== value) await typeInto(field, value, x.still, x.signal);
  if (!(field instanceof HTMLSelectElement)) enter(field);
  field.blur();
}

async function tick(key: string, on: boolean, x: Ctx) {
  const box = await fieldAt(key, x) as HTMLInputElement;
  if (box.checked !== on) await click(box, x.still, x.signal);
}

/** Fills an ExpressionField: "Show as text" first when it shows a builder. */
async function putExpression(key: string, value: string, x: Ctx) {
  const holder = await find(at(key), x.signal);
  const asText = [...holder.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Show as text'
    || button.getAttribute('aria-label') === 'Show as text');
  if (asText) await click(asText, x.still, x.signal);
  await put(key, value, x);
}

/** Renames through an InlineName: its pencil, then its input, then Enter. */
async function rename(key: string, to: string, x: Ctx) {
  const holder = await find(at(key), x.signal);
  const pencil = holder.querySelector('button[aria-label^="Rename "]');
  if (pencil) await click(pencil as HTMLElement, x.still, x.signal);
  const input = await until(() => holder.isConnected && holder.querySelector('input'), x.signal, 'the rename field') as HTMLInputElement;
  await typeInto(input, to, x.still, x.signal);
  enter(input);
}

const rowKeys = (prefix: string) => [...document.querySelectorAll(`[data-tour^="${CSS.escape(prefix)}:"]`)]
  .map(element => element.getAttribute('data-tour')!).filter(key => key.split(':').length === 2);

/** Presses `add` and returns the default name of the row it made. */
async function addedRow(add: string | (() => Promise<void>), prefix: string, x: Ctx): Promise<string> {
  const before = new Set(rowKeys(prefix));
  if (typeof add === 'string') await press(add, x); else await add();
  const key = await until(() => rowKeys(prefix).find(k => !before.has(k)), x.signal, 'the new row');
  return key.slice(prefix.length + 1);
}

/** Adds a row and renames it to `name`, unless a row of that name is already there. */
async function addRow(add: string, prefix: string, name: string, x: Ctx) {
  if (present(`${prefix}:${name}`)) return;
  const old = await addedRow(add, prefix, x);
  if (old !== name) await rename(`${prefix}:${old}:name`, name, x);
  await find(at(`${prefix}:${name}`), x.signal);
}

async function closePanel(x: Ctx) {
  if (present('studio:panel:close')) await press('studio:panel:close', x);
}

type Source = Record<string, unknown>;
const PICKER_KIND: Record<string, string> = { field: 'field', fixed: 'fixed', percent: 'percent', opened_on: 'opened_on', date_offset: 'offset' };

/** Sets a SourcePicker whose controls carry `tour` (F4). */
async function putPicker(tour: string, value: Source, x: Ctx) {
  await put(`${tour}:kind`, PICKER_KIND[String(value.source)], x);
  if (value.source === 'field') await put(`${tour}:field`, String(value.field), x);
  if (value.source === 'fixed') await put(`${tour}:value`, String(value.value), x);
  if (value.source === 'percent') await put(`${tour}:field`, String((value.of as Source).field), x);
  if (value.source === 'date_offset') {
    const from = value.from as Source;
    await put(`${tour}:offset-from`, from.source === 'field' ? String(from.field) : 'opened_on', x);
    for (const unit of ['years', 'months', 'days'] as const) {
      const part = value[unit] as Source | undefined;
      if (part) await put(`${tour}:offset-${unit}`, part.source === 'field' ? 'field:' + String(part.field) : 'constant', x);
    }
  }
}

/** A property or date source row: a plain field or fixed value, else a formula. */
async function putSource(target: string, value: Source, x: Ctx) {
  const row = 'source:' + target;
  if (value.source === 'field') { await put(`${row}:comes-from`, 'field', x); return put(`${row}:field`, String(value.field), x); }
  if (value.source === 'fixed') { await put(`${row}:comes-from`, 'fixed', x); return put(`${row}:value`, String(value.value), x); }
  await put(`${row}:comes-from`, 'formula', x);
  return putPicker(`${row}:formula`, value, x);
}

const actionHeld = (piece: Extract<Piece, { kind: 'action' }>, row: string) =>
  (document.querySelector(at(`screen-action:${row}:kind`)) as HTMLSelectElement | null)?.value === piece.action
  && (document.querySelector(at(`screen-action:${row}:label`))?.querySelector('input') as HTMLInputElement | null)?.value.trim() === piece.label;

async function playPiece(piece: Piece, x: Ctx) {
  switch (piece.kind) {
    case 'identity': return put('studio:identity:description', piece.description, x);
    case 'position':
      await addRow('studio:positions:add', 'position', piece.name, x);
      await put(`position:${piece.name}:label`, piece.label, x);
      await put(`position:${piece.name}:unit`, piece.unit, x);
      if (piece.replay_minimum !== undefined) await put(`position:${piece.name}:replay-minimum`, piece.replay_minimum, x);
      return;
    case 'property':
      await addRow('studio:properties:add', 'property', piece.name, x);
      await put(`property:${piece.name}:label`, piece.label, x);
      return put(`property:${piece.name}:unit`, piece.unit, x);
    case 'date':
      await addRow('studio:dates:add', 'date', piece.name, x);
      return put(`date:${piece.name}:label`, piece.label, x);
    case 'rate': {
      await addRow('studio:rates:add', 'rate', piece.name, x);
      if (!present(`rate:${piece.name}:date:${piece.effective}`)) await studioDrivers.addEffectiveDate(piece.name, piece.effective);
      for (const [index, tier] of piece.tiers.entries()) {
        const n = index + 1;
        if (!present(`rate:${piece.name}:tier:${n}:to`)) await press(`rate:${piece.name}:add-tier`, x);
        if (n === 1) await studioDrivers.setRateTier(piece.name, piece.effective, 1, 'from', tier.from);
        await studioDrivers.setRateTier(piece.name, piece.effective, n, 'to', tier.to);
        await studioDrivers.setRateTier(piece.name, piece.effective, n, 'rate', tier.rate);
      }
      return;
    }
    case 'calendar':
      if (present(`calendar:${piece.name}`)) return;
      await put('studio:add-calendar:choice', piece.name, x);
      await press('studio:add-calendar:bind', x);
      await find(at(`calendar:${piece.name}`), x.signal);
      return;
    case 'schedule': {
      const s = `schedule:${piece.name}`;
      await addRow('schedules:add', 'schedule', piece.name, x);
      await put(`${s}:frequency`, piece.frequency, x);
      await putExpression(`${s}:interval`, piece.interval, x);
      await putExpression(`${s}:start`, piece.start, x);
      await put(`${s}:end-type`, piece.end_type, x);
      if (piece.end !== undefined) await putExpression(`${s}:end`, piece.end, x);
      await put(`${s}:adjustment`, piece.adjustment, x);
      if (piece.calendar) await tick(`${s}:calendar:${piece.calendar}`, true, x);
      return;
    }
    case 'transaction_type': {
      const t = `transaction-type:${piece.name}`;
      await addRow('transaction-types:add', 'transaction-type', piece.name, x);
      await put(`${t}:label`, piece.label, x);
      if (piece.accrual !== undefined) await tick(`${t}:accrual`, piece.accrual, x);
      await press(`${t}:details`, x);
      for (const [index, [op, position]] of piece.rules.entries()) {
        const n = index + 1;
        if (!present(`${t}:rule:${n}:op`)) await press(`${t}:add-rule`, x);
        await put(`${t}:rule:${n}:op`, op, x);
        await put(`${t}:rule:${n}:position`, position, x);
      }
      if (piece.maximum_precision !== undefined) await tick(`${t}:maximum-precision`, piece.maximum_precision, x);
      return closePanel(x);
    }
    case 'rule': case 'trigger': {
      const r = `rule:${piece.name}`;
      if (!present(r)) {
        const old = await addedRow(async () => {
          await press('studio:add-rule', x);
          await press(piece.kind === 'rule' ? 'studio:add-rule:scheduled' : 'studio:add-rule:triggered', x);
        }, 'rule', x);
        if (!present(`rule:${old}:name`)) await press(`rule:${old}`, x);
        if (old !== piece.name) await rename(`rule:${old}:name`, piece.name, x);
      }
      if (!present(`${r}:posts`)) await press(r, x);
      if (piece.kind === 'rule') {
        await put(`${r}:schedule`, piece.schedule, x);
        await put(`${r}:timing`, piece.timing, x);
        await put(`${r}:posts`, piece.transaction_type, x);
      } else {
        await put(`${r}:trigger`, piece.trigger, x);
        await put(`${r}:posts`, piece.generated, x);
      }
      await studioDrivers.setRuleAmount(piece.name, piece.amount);
      return closePanel(x);
    }
    case 'constraint': {
      const c = `constraint:${piece.name}`;
      if (!present(c)) {
        const old = await addedRow('constraints:add', 'constraint', x);
        await put(`constraint:${old}:name`, piece.name, x);
        await find(at(c), x.signal);
      }
      await put(`${c}:expression`, piece.expression, x);
      return put(`${c}:reason`, piece.reason, x);
    }
    case 'instalment':
      await tick('studio:instalment:enabled', true, x);
      await put('studio:instalment:schedule', piece.schedule, x);
      await put('studio:instalment:transaction-type', piece.transaction_type, x);
      await put('studio:instalment:position', piece.solve_for_zero_position, x);
      await put('studio:instalment:date', piece.solve_for_date, x);
      return put('studio:instalment:timing', piece.timing, x);
    case 'field': {
      const f = `opening-field:${piece.id}`;
      if (!present(f)) {
        const old = await addedRow('opening-fields:add', 'opening-field', x);
        await press(`opening-field:${old}:details`, x);
        await rename(`opening-field:${old}:name`, piece.id, x);
        await closePanel(x);
        await find(at(f), x.signal);
      }
      await put(`${f}:label`, piece.label, x);
      await put(`${f}:type`, piece.type, x);
      if (piece.unit !== undefined) await put(`${f}:unit`, piece.unit, x);
      if (piece.required !== undefined) await tick(`${f}:required`, piece.required, x);
      if (piece.min !== undefined) await put(`${f}:min`, piece.min, x);
      if (piece.default !== undefined) await put(`${f}:default`, piece.default, x);
      return;
    }
    case 'source': return putSource(piece.target, piece.value, x);
    case 'opening_transaction':
      await put('studio:opening-transaction', piece.transaction_type, x);
      return putPicker('studio:opening-transaction:amount', piece.amount, x);
    case 'opening_step': {
      // "Add step" makes a step of the kind with its defaults; a piece names only steps whose defaults it wants (F1 checks this).
      await press('studio:opening-steps:add', x);
      return press(`studio:opening-steps:add:${String(piece.step.kind)}`, x);
    }
    case 'overview': {
      const shown = () => [...document.querySelectorAll('[data-tour^="studio:overview:featured:"][data-tour$=":remove"]')]
        .map(e => e.getAttribute('data-tour')!.split(':')[3]);
      for (const name of shown().filter(n => !piece.featured_positions.includes(n))) await press(`studio:overview:featured:${name}:remove`, x);
      for (const name of piece.featured_positions.filter(n => !shown().includes(n))) await put('studio:overview:featured:add', name, x);
      await put('studio:overview:summary-position', piece.summary_position, x);
      if (piece.summary_instalment_label !== undefined) await put('studio:overview:summary-instalment-label', piece.summary_instalment_label, x);
      return;
    }
    case 'action': {
      const id = await addedRow('screen-actions:add', 'screen-action', x);
      // The first edit writes the engine's default actions out too; a tour's screen shows only the actions it adds.
      for (const row of rowKeys('screen-action').map(k => k.split(':')[1]).filter(r => ROW_DEFAULTS.has(r))) {
        await press(`screen-action:${row}:remove`, x);
      }
      await put(`screen-action:${id}:kind`, piece.action, x);
      await put(`screen-action:${id}:label`, piece.label, x);
      if (piece.transaction_type !== undefined) await put(`screen-action:${id}:transaction-type`, piece.transaction_type, x);
      if (!actionHeld(piece, id)) throw new Error(`The tour could not set up the ${piece.label} action.`);
      return;
    }
    case 'schedule_view':
      return tick('studio:schedule-view:fixable', piece.fixable, x);
  }
}

const reduced = (options: { reducedMotion?: boolean }) =>
  options.reducedMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches;

const heldNow = (pieces: Piece[], draftId: string) => {
  const draft = draftStore.get(draftId);
  return pieces.map(piece => !!draft && pieceHeld(piece, draft));
};

/** Plays a build step's pieces through the Studio controls, skipping pieces the draft already holds,
 *  and resolves once the saved draft holds them all (drafts autosave). */
export async function playPieces(step: TourStep, options: PlayOptions): Promise<void> {
  const x: Ctx = { still: reduced(options), signal: options.signal };
  const pieces = (step.build ?? []) as Piece[];
  try {
    for (const piece of pieces) {
      if (options.signal?.aborted) throw aborted();
      if (heldNow([piece], options.draftId)[0]) continue;
      await playPiece(piece, x);
    }
    await until(() => heldNow(pieces, options.draftId).every(Boolean), options.signal, 'the draft save');
  } finally {
    document.querySelector('.tour-pointer')?.remove();
  }
}

/** Publishes through the revamp's driver. It resolves only when the publish has finished (the draft is read-only
 *  until then); the provider advances when the revision view shows. */
export async function playPublish(step: TourStep): Promise<void> {
  const note = (step.action as { note?: string } | undefined)?.note;
  await studioDrivers.publish(note);
}

/** Opens the account from the revision view: Open account, the form values, Review opening, Open account, then confirm. */
export async function playOpen(step: TourStep, options: Omit<PlayOptions, 'draftId'>): Promise<void> {
  const x: Ctx = { still: reduced(options), signal: options.signal };
  try {
    await studioDrivers.openAccount();
    for (const [name, value] of Object.entries(step.values ?? {})) {
      const field = await find(`[name="${CSS.escape(name)}"]`, x.signal) as HTMLInputElement | HTMLSelectElement;
      if (field.value !== value) await typeInto(field, String(value), x.still, x.signal);
    }
    await press('opening:review', x);
    await press('opening:confirm', x);
    await press('dialog:apply', x);
  } finally {
    document.querySelector('.tour-pointer')?.remove();
  }
}

// A debug hook for the Studio play spec: off unless this browser opts in.
if (typeof window !== 'undefined' && typeof localStorage !== 'undefined' && localStorage.getItem('tour.debug') === '1') {
  (window as unknown as { __tourPlay: unknown }).__tourPlay = { playPieces, held: heldNow };
}
```

`studio-play.ts` must be imported at app start for the debug hook to install, which happens because `tour-overlay.tsx` imports it (Step 9). If the hook is still missing in the e2e, move the `if` block into a function `installTourDebug()` and call it from `TourOverlay`'s first effect.

- [ ] **Step 8: Teach the provider studio runs** (`src/components/tour/tour-provider.tsx`). Make these changes:
  1. Import `stepPath` instead of `screenPath`, plus `constraintReason`, `actionIds` and the `Piece` type (`src/lib/studio-pieces.ts`), `startStudioRun`, `useStudioStep` and `draftStore`.
  2. `ActiveTour` becomes:

```ts
export type ActiveTour = {
  tour: Tour; step: TourStep; index: number; kind: 'account' | 'studio';
  accountId?: string; draftId?: string;
  next(): void; back(): void; exit(): void; reset(): Promise<void>;
  applied(before: AccountResource, after: AccountResource): void;
  /** The account dialog's error: a step that expects this refusal moves on. */
  refused(message: string): void;
  mismatch: boolean; missing: boolean; continueAnyway(): void;
  prefill: { control: string; values: Record<string, string> } | undefined;
  /** The step's anchor, with a studio tour's `action:<key>` turned into the published action's anchor. */
  anchor: string;
  /** A build step's pieces, ticked from the draft; a checkpoint's validity (undefined while checking). */
  checklist?: ChecklistItem[]; valid?: boolean;
};
```

  3. `start(id)`: fetch the tour first. A studio tour saves `{ tourId: id, step: 0, ...(await startStudioRun(api, tour)) }`. An account tour keeps today's path.
  4. Route with `const target = step && progress ? stepPath(step, progress) : undefined;`.
  5. Run the existing account recheck only when `accountId` is set (it already returns early when undefined).
  6. Add the studio state:

```ts
  const studio = current?.kind === 'studio';
  const run = useStudioStep(api, studio ? step : undefined, progress?.draftId, progress?.revision !== undefined);
  const build = (step?.build ?? []) as unknown[];
  const complete = !!run.items && run.items.length > 0 && run.items.every(item => item.held)
    && (step?.expect?.valid !== true || run.valid === true);
  // A build step advances when it becomes complete, never on arrival: Back to a finished step stays put.
  const seenIncomplete = useRef(false);
  useEffect(() => { seenIncomplete.current = false; }, [progress?.step, progress?.draftId]);
  useEffect(() => {
    if (!studio || !build.length && step?.expect?.valid !== true) return;
    if (!complete) { seenIncomplete.current = true; return; }
    if (seenIncomplete.current && progress) save({ ...progress, step: progress.step + 1 });
  }, [studio, complete]);
```

  7. Watch the hash for the publish and open steps:

```ts
  useEffect(() => {
    if (!studio || !step || !progress) return;
    const kind = (step.action as { kind?: string } | undefined)?.kind;
    if (kind !== 'publish' && kind !== 'open') return;
    let active = true;
    const check = async () => {
      if (kind === 'publish') {
        const revision = /^#\/studio\/account-types\/([^/?]+)/.exec(location.hash)?.[1];
        if (!revision || revision === 'new' || (progress.draftId && draftStore.get(progress.draftId))) return;
        const type = await api.getType(decodeURIComponent(revision)).catch(() => undefined);
        if (active && type?.lineage === progress.lineage) save({ ...progress, revision: type.product_revision, step: progress.step + 1 });
      } else {
        const id = /^#\/accounts\/detail\/([^/?]+)/.exec(location.hash)?.[1];
        if (!id) return;
        const account = await api.getAccount(decodeURIComponent(id)).catch(() => undefined);
        if (!active || account?.product.product_revision !== progress.revision) return;
        // The Studio names actions action_<k>: map each action piece's key to the id it was published with.
        const pieces = current.steps.flatMap(s => (s.build ?? []) as Piece[]);
        const controls = actionIds(pieces, account.product.display.actions);
        save({ ...progress, accountId: account.record.id, controls, step: progress.step + 1 });
        if (!meetsExpectation(step, account.record, account.record)) setMismatch(true);
      }
    };
    void check();
    addEventListener('hashchange', check);
    return () => { active = false; removeEventListener('hashchange', check); };
  }, [studio, step, progress, api, save]);
```

  `meetsExpectation(step, record, record)` checks the open step's positions and instalments; `new_postings` counts nothing when before and after are the same record, so an open step's `expect` names no `new_postings`. Call `setMismatch(true)` after `save`, because `save` clears it.

  8. `missing` for a studio run before publishing is `run.draftMissing`.
  9. `reset()` for a studio run first calls `start(current.id)`, which saves the next run's draft and moves to it. Only then does it remove the old run's draft if it still exists (`draftStore.remove(oldDraftId)`). That is the account tours' order: open the new one, then delete the old. Removing a draft the workspace still shows would make it report a lost save. Reset never deletes a published revision or account. While a publish runs, Reset and Exit are disabled, like Next (step 9 of the overlay).
  10. Map controls. Where the provider builds `prefill` and the value's anchor, a studio run translates its keys: `const live = (key: string) => progress.controls?.[key] ?? key;`. Then `prefill.control` is `live(step.control)`, and `anchor` is `step.anchor.replace(/^action:(.+)$/, (_, key) => 'action:' + live(key))`. For an account tour, `anchor` is `step.anchor` unchanged. `account.product` is the `PublishedAccountType`, and its `display.actions` hold each action's `id`, `kind`, `label` and `transaction_type`.
  11. Add `refused` and the new fields to the `ActiveTour` value:

```ts
      refused: message => {
        const name = step.expect?.refused;
        if (!name || !isCurrent()) return;
        const reason = constraintReason(current, name);
        if (reason && message.includes(reason)) go(progress.step + 1);
      },
      kind: current.kind, accountId: progress.accountId, draftId: progress.draftId,
      checklist: run.items, valid: run.valid,
```

  `missing` in the value becomes `studio && !progress.revision ? run.draftMissing : missing`. Add `run` to the `useMemo` dependencies.

- [ ] **Step 9: Teach the overlay studio steps** (`src/components/tour/tour-overlay.tsx`):
  - Import `playPieces`, `playPublish`, `playOpen` and `TourChecklist`.
  - Under the progress line, render `{step.title && <h2 className="tour-title">{step.title}</h2>}`.
  - After the text paragraph, render `{step.build?.length || step.expect?.valid ? <TourChecklist items={active.checklist ?? []} checkpoint={step.expect?.valid === true} valid={active.valid} why={step.why} /> : step.why && <p className="tour-why">{step.why}</p>}`.
  - In `onNext`, before the account branch:

```ts
    const studioKind = (step.action as { kind?: string } | undefined)?.kind;
    if (active.kind === 'studio' && (step.build?.length || studioKind === 'publish' || studioKind === 'open')) {
      if (step.build?.length && active.checklist?.every(item => item.held) && (step.expect?.valid !== true || active.valid)) { active.next(); return; }
      setPlayingAt(at);
      setPlayFailure(undefined);
      const controller = play.current = new AbortController();
      try {
        if (step.build?.length) await playPieces(step, { draftId: active.draftId!, signal: controller.signal });
        else if (studioKind === 'publish') await playPublish(step);
        else await playOpen(step, { signal: controller.signal });
      }
      catch (failed) { if (!isAbort(failed)) setPlayFailure(failed instanceof Error ? failed.message : String(failed)); }
      finally {
        if (play.current === controller) play.current = undefined;
        setPlayingAt(now => (now === at ? undefined : now));
      }
      return;
    }
```

  - The missing notice reads "This tour's draft is gone. Reset the scenario to start again." when `active.kind === 'studio'` and the run has no revision yet.
  - Change the focus effect's dependency from `tourAccount` to `active?.accountId ?? active?.draftId`.
  - Spotlight `active.anchor` instead of `step.anchor`, so an account step of a studio tour finds the published action.
  - While `playPublish` runs, the draft is read-only until the publish finishes. Keep **Next**, **Back**, **Reset** and **Exit** disabled while `playingAt === at`; the step advances only when the provider sees the revision view (step 8.7). A publish the visitor starts by hand is waited for the same way.

  Create the minimal `src/components/tour/tour-checklist.tsx` with its final props. Lane C replaces its body.

```tsx
import type { ChecklistItem } from '../../lib/studio-pieces';

export function TourChecklist({ items, checkpoint, valid, why }: {
  items: ChecklistItem[]; checkpoint: boolean; valid: boolean | undefined; why: string | undefined;
}) {
  return <div className="tour-checklist">
    <ul aria-label="What this step adds">{items.map((item, index) => <li key={index} data-held={item.held ? '' : undefined}>
      <span aria-hidden="true">{item.held ? '✓' : '○'}</span> {item.label}<span className="sr-only">{item.held ? ', done' : ', to do'}</span>
    </li>)}
      {checkpoint && <li data-held={valid ? '' : undefined}><span aria-hidden="true">{valid ? '✓' : '○'}</span> Draft is valid</li>}
    </ul>
    {why && <p className="tour-why">{why}</p>}
  </div>;
}
```

- [ ] **Step 10: Run every check.**

Run:
```bash
bun test src && bun run build
bunx playwright test -c playwright.local.config.ts e2e/studio-play.spec.ts e2e/studio-anchors.spec.ts e2e/tour.spec.ts --project chromium
```
Expected: PASS. `studio-play.spec.ts` shows every piece held. The three account tours still pass. If a piece fails, the error names the anchor it could not find: fix that anchor in F4's files and run again.

- [ ] **Step 11: Commit, push, and freeze.**

```bash
git add src/components/tour src/components/account-action-dialog.tsx src/components/configured-accounts.tsx e2e/studio-play.spec.ts
git commit -m "Play studio tours: build steps tick from the draft, then publish and open the account

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push -u origin claude/studio-walkthroughs
gh workflow run browsers.yml --ref claude/studio-walkthroughs
```

Tell the controller the foundation is done, with the commit SHA. The interfaces at the top of this plan are now frozen. The controller starts Lanes A–D from this commit.

---

### Lane A: Simple Savings tour

**Worktree:** `git worktree add ../sw-savings -b claude/studio-walkthroughs-savings claude/studio-walkthroughs`

**Files:**
- Modify: `engine/fixtures/tours/build-simple-savings.tour.json` (steps 4–15 after the three stub steps)
- Create: `e2e/studio-tour-savings.spec.ts`

**Must not touch:** any other file. Keep steps `intro`, `identity` and `positions` exactly as F1 wrote them.

**Interfaces:**
- Consumes: the tour format (F1), the anchor contract (F4), the player (F5).

- [ ] **Step 1: Append the remaining steps** to `steps` in `engine/fixtures/tours/build-simple-savings.tour.json`. Use `"PIN"` where a figure comes from the runner:

```json
    { "id": "money", "screen": "studio:rules", "anchor": "transaction-types", "title": "Money in and out",
      "text": "A transaction type is a kind of posting. Each says which positions it moves. Add one for deposits and one for withdrawals.",
      "why": "Customers post these two themselves, from buttons on the account screen. The engine posts the others on a schedule.",
      "build": [
        { "kind": "transaction_type", "name": "deposit", "label": "Deposit", "rules": [["Credit", "balance"]] },
        { "kind": "transaction_type", "name": "withdrawal", "label": "Withdrawal", "rules": [["Debit", "balance"]] }
      ] },
    { "id": "rate", "screen": "studio:rates", "anchor": "studio:rates:add", "title": "A tiered rate",
      "text": "Add a rate table called interest, from 1 January 2026. The first 10,000 earns 2.50% a year, and anything above earns 3.00%. The preview shows the rate at any balance.",
      "why": "Each band earns its own rate, so a customer never earns less by saving more.",
      "build": [
        { "kind": "rate", "name": "interest", "effective": "2026-01-01", "tiers": [
          { "from": "0", "to": "10000", "rate": "2.50" },
          { "from": "10000", "to": "1000000000", "rate": "3.00" } ] }
      ] },
    { "id": "schedules", "screen": "studio:schedules", "anchor": "schedules", "title": "When things happen",
      "text": "A schedule is a list of dates. Interest builds up every day and is paid at each month end. Bind the US calendar, so a month end on a weekend or holiday moves to the business day before it.",
      "build": [
        { "kind": "calendar", "name": "US" },
        { "kind": "schedule", "name": "daily", "frequency": "Daily", "interval": "1", "start": "account.start_date", "end_type": "NoEnd", "adjustment": "AnyDay" },
        { "kind": "schedule", "name": "month_end", "frequency": "MonthEnd", "interval": "1", "start": "account.start_date", "end_type": "NoEnd", "adjustment": "PreviousBusinessDay", "calendar": "US" }
      ] },
    { "id": "accrual", "screen": "studio:rules", "anchor": "rules", "title": "Interest every day",
      "text": "Add an accrual type that adds to accrued_interest, and a rule that posts it at the end of every day: the year's interest on the balance, divided by 365.",
      "why": "get_fee applies each band's rate to the part of the balance in that band. Keeping ten decimal places stops a cent being lost each day.",
      "build": [
        { "kind": "transaction_type", "name": "accrual", "label": "Interest accrued", "rules": [["Credit", "accrued_interest"]], "accrual": true, "maximum_precision": true },
        { "kind": "rule", "name": "accrual", "schedule": "daily", "timing": "EndOfDay", "transaction_type": "accrual",
          "amount": "round(accountType.interest.get_fee(value_date, 0, account.balance) / 365, 10)" }
      ],
      "expect": { "valid": true } },
    { "id": "capitalise", "screen": "studio:rules", "anchor": "rules", "title": "Pay it at month end",
      "text": "At each month end, move everything in accrued_interest into balance. The draft should now be valid.",
      "build": [
        { "kind": "transaction_type", "name": "capitalise", "label": "Interest paid", "rules": [["Credit", "balance"], ["Debit", "accrued_interest"]] },
        { "kind": "rule", "name": "capitalise", "schedule": "month_end", "timing": "EndOfDay", "transaction_type": "capitalise", "amount": "account.accrued_interest" }
      ],
      "expect": { "valid": true } },
    { "id": "constraint", "screen": "studio:instalment", "anchor": "constraints", "title": "A safety check",
      "text": "A constraint is checked after every posting. If it fails, the engine refuses the posting. This one keeps the balance from going below zero.",
      "build": [
        { "kind": "constraint", "name": "covered", "expression": "account.balance >= 0", "reason": "Insufficient funds" }
      ],
      "expect": { "valid": true } },
    { "id": "opening", "screen": "studio:opening", "anchor": "opening-fields", "title": "The opening form",
      "text": "Ask for an initial deposit, and post it as a deposit on the opening day. The preview on the right is the real form.",
      "build": [
        { "kind": "field", "id": "initial_deposit", "label": "Initial deposit", "type": "decimal", "unit": "currency", "required": true, "min": "1" },
        { "kind": "opening_transaction", "transaction_type": "deposit", "amount": { "source": "field", "field": "initial_deposit" } }
      ] },
    { "id": "screen", "screen": "studio:screen", "anchor": "screen-overview", "title": "The account screen",
      "text": "Show both positions, lead with the balance, and give the account three buttons: Deposit, Withdraw and Run day ends.",
      "build": [
        { "kind": "overview", "featured_positions": ["balance", "accrued_interest"], "summary_position": "balance" },
        { "kind": "action", "id": "deposit", "action": "post", "label": "Deposit", "transaction_type": "deposit" },
        { "kind": "action", "id": "withdraw", "action": "post", "label": "Withdraw", "transaction_type": "withdrawal" },
        { "kind": "action", "id": "day_end", "action": "advance", "label": "Run day ends" }
      ],
      "expect": { "valid": true } },
    { "id": "publish", "screen": "studio:publish", "anchor": "studio:publish", "title": "Publish",
      "text": "Publishing turns the draft into revision 1 of a new Account Type. Accounts can only open on a published revision.",
      "action": { "kind": "publish", "note": "Simple Savings, built in the guided tour" } },
    { "id": "open", "screen": "studio:revision", "anchor": "studio:open-account", "title": "Open an account",
      "text": "Open a live account on 1 December 2026 with an initial deposit of 15,000.",
      "values": { "label": "My savings", "opened_on": "2026-12-01", "mode": "live", "value:initial_deposit": "15000" },
      "action": { "kind": "open", "label": "My savings",
        "form": { "mode": "live", "opened_on": "2026-12-01", "values": { "initial_deposit": "15000" } } },
      "expect": { "positions": { "balance": "15000" } } },
    { "id": "month-end", "screen": "history", "anchor": "action:day_end", "title": "Month end",
      "text": "Run the day ends through {to}. Interest builds up every day, and at month end one posting moves it into the balance.",
      "control": "day_end", "values": { "to": "2026-12-31" },
      "action": { "kind": "advance", "to": "2026-12-31" },
      "expect": { "positions": { "balance": "PIN", "accrued_interest": "PIN" }, "new_postings": { "capitalise": 1 } } },
    { "id": "refused", "screen": "history", "anchor": "action:withdraw", "title": "The safety check at work",
      "text": "Try to withdraw {amount}, more than the balance. The engine refuses it with the constraint you wrote, and the account does not change. The tour ends here; the account and the product are yours to keep.",
      "control": "withdraw", "values": { "amount": "20000", "value_date": "2026-12-31" },
      "action": { "kind": "post", "transaction_type": "withdrawal", "amount": "20000", "value_date": "2026-12-31" },
      "expect": { "refused": "covered" } }
```

Placeholders such as `{to}` work only for value names made of letters, digits and underscores, so the open step states its figures in plain text.

- [ ] **Step 2: Run the native checks to find the figures.**

Run: `cargo test -j 4 --manifest-path engine/Cargo.toml print_studio_tour_figures -- --ignored --nocapture --test-threads 4`
Expected: lines for `build-simple-savings open`, `month-end` and `refused`. Copy the `month-end` amounts for `balance` and `accrued_interest` into the two `"PIN"`s. `refused` prints a message that contains "Insufficient funds". If `open` fails because the form needs a currency, add `"currency": "USD"` to the form and `"currency": "USD"` to `values` only if the opening page shows a currency input named `currency`. The seeded `US` calendar is a default calendar (`is_default: true`, so the Studio's "Default calendar US" box is ticked). The opening page therefore starts with US chosen, and schedules that name no calendar are adjusted by it too. If `open` fails asking for calendars, add `"calendars": ["US"]` to the open step's `form`. If `accrued_interest` after month end is not 0, change the step text so it doesn't say the interest "all" moves, and state what the figure shows.

- [ ] **Step 3: Run the native tests.**

Run: `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`
Expected: PASS, including `every_studio_tour_is_valid`, `every_studio_tour_reaches_its_expected_figures` and `no_tour_has_unpinned_figures`.

- [ ] **Step 4: Write the e2e** `e2e/studio-tour-savings.spec.ts`:

```ts
import { expect, resetWorkspace, test } from './fixtures';

test('Simple Savings plays end to end with Next only', async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Build a savings account' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  await expect(card).toContainText('1 of 15');
  await expect(page).toHaveURL(/#\/studio\/drafts\//);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Simple Savings (tour 1)');
  for (let step = 1; step < 15; step++) {
    await expect(card).toContainText(`${step} of 15`);
    await card.getByRole('button', { name: 'Next' }).click();
    await expect(card).toContainText(`${step + 1} of 15`, { timeout: 60_000 });
  }
  await expect(page).toHaveURL(/#\/accounts\/detail\//);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My savings');
  await card.getByRole('button', { name: 'Finish' }).click();
  await expect(card).toHaveCount(0);
  await page.goto('#/studio/account-types');
  await expect(page.getByText('Simple Savings (tour 1)')).toBeVisible();
});

test('a build step typed by hand ticks and moves on', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Build a savings account' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText('2 of 15');
  await page.locator('[data-tour="studio:identity:description"]').fill('A simple savings account that pays tiered interest at each month end.');
  await page.locator('[data-tour="studio:identity:description"]').press('Enter');
  await expect(card).toContainText('3 of 15');
});

test('the refusal step moves on when the engine refuses the withdrawal', async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Build a savings account' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  for (let step = 1; step < 14; step++) {
    await card.getByRole('button', { name: 'Next' }).click();
    await expect(card).toContainText(`${step + 1} of 15`, { timeout: 60_000 });
  }
  // By hand: the withdraw dialog opens prefilled, and Preview is refused. The Studio named the action action_<k>, so find it by its label.
  await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
  const dialog = page.locator('[data-tour="dialog"]');
  await expect(dialog.locator('[name="amount"]')).toHaveValue('20000');
  await dialog.locator('[data-tour="dialog:preview"]').click();
  await expect(dialog.locator('[data-tour="dialog:error"]')).toContainText('Insufficient funds');
  await expect(card).toContainText('15 of 15');
});
```

The first and third tests start from the Accounts page tour list, which groups tours after Lane D. The button name `Start <title>` is the same before and after Lane D.

- [ ] **Step 5: Run it.**

Run: `bunx playwright test -c playwright.local.config.ts e2e/studio-tour-savings.spec.ts --project chromium && bunx playwright test -c playwright.local.config.ts e2e/studio-tour-savings.spec.ts --project firefox`
Expected: PASS. A failure inside a foundation file (`studio-play.ts`, an anchor, the provider) is reported to the controller. It is not fixed here.

- [ ] **Step 6: Commit and push.**

```bash
git add engine/fixtures/tours/build-simple-savings.tour.json e2e/studio-tour-savings.spec.ts
git commit -m "Build a Simple Savings account in the Studio tour, with its figures pinned

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push -u origin claude/studio-walkthroughs-savings
```

---

### Lane B: Term Loan tour

**Worktree:** `git worktree add ../sw-loan -b claude/studio-walkthroughs-loan claude/studio-walkthroughs`

**Files:**
- Modify: `engine/fixtures/tours/build-term-loan.tour.json` (steps 4–17 after the three stub steps)
- Create: `e2e/studio-tour-loan.spec.ts`

**Must not touch:** any other file. Keep steps `intro`, `identity` and `positions` as F1 wrote them.

**Interfaces:**
- Consumes: the tour format (F1), the anchor contract (F4), the player (F5).

- [ ] **Step 1: Append the remaining steps** to `build-term-loan.tour.json`:

```json
    { "id": "terms", "screen": "studio:overview", "anchor": "studio:properties", "title": "The loan's own numbers",
      "text": "Properties are numbers fixed for each account when it opens: how much is lent and the fee rate. A date holds when the loan ends.",
      "build": [
        { "kind": "property", "name": "loan_amount", "label": "Loan amount", "unit": "currency" },
        { "kind": "property", "name": "fee_rate", "label": "Origination fee rate", "unit": "percent" },
        { "kind": "date", "name": "maturity", "label": "Maturity date" }
      ] },
    { "id": "rate", "screen": "studio:rates", "anchor": "studio:rates:add", "title": "A fixed rate",
      "text": "One band, 7.50% a year, from 1 January 2026.",
      "build": [
        { "kind": "rate", "name": "interest", "effective": "2026-01-01", "tiers": [ { "from": "0", "to": "1000000000", "rate": "7.50" } ] }
      ] },
    { "id": "schedules", "screen": "studio:schedules", "anchor": "schedules", "title": "When things happen",
      "text": "Three schedules: once on the opening day, every day, and every month from one month after opening until maturity. Payments that fall on a weekend or US holiday move to the next business day.",
      "build": [
        { "kind": "calendar", "name": "US" },
        { "kind": "schedule", "name": "opening", "frequency": "Daily", "interval": "1", "start": "account.start_date", "end_type": "EndDate", "end": "account.start_date", "adjustment": "AnyDay" },
        { "kind": "schedule", "name": "daily", "frequency": "Daily", "interval": "1", "start": "account.start_date", "end_type": "NoEnd", "adjustment": "AnyDay" },
        { "kind": "schedule", "name": "monthly", "frequency": "Monthly", "interval": "1", "start": "account.start_date + months(1)", "end_type": "EndDate", "end": "account.maturity", "adjustment": "NextBusinessDay", "calendar": "US" }
      ] },
    { "id": "disburse", "screen": "studio:rules", "anchor": "rules", "title": "Pay out the loan",
      "text": "At the start of the opening day, the loan amount is paid out and becomes what the borrower owes.",
      "build": [
        { "kind": "transaction_type", "name": "disburse", "label": "Loan advance", "rules": [["Credit", "principal"]] },
        { "kind": "rule", "name": "disburse", "schedule": "opening", "timing": "StartOfDay", "transaction_type": "disburse", "amount": "account.loan_amount" }
      ] },
    { "id": "fee", "screen": "studio:rules", "anchor": "rules", "title": "An origination fee",
      "text": "A triggered rule runs whenever another posting happens. When the loan pays out, charge the fee rate on the amount, add it to what is owed, and record it under fees.",
      "why": "Because the fee is triggered by the payout, it can never be charged without one.",
      "build": [
        { "kind": "transaction_type", "name": "origination_fee", "label": "Origination fee", "rules": [["Credit", "principal"], ["Credit", "fees"]] },
        { "kind": "trigger", "name": "origination_fee", "trigger": "disburse", "generated": "origination_fee", "amount": "transaction.amount * account.fee_rate" }
      ] },
    { "id": "accrual", "screen": "studio:rules", "anchor": "rules", "title": "Interest every day",
      "text": "Each day, the year's interest on what is owed, divided by 365, builds up in accrued_interest.",
      "build": [
        { "kind": "transaction_type", "name": "accrual", "label": "Interest accrued", "rules": [["Credit", "accrued_interest"]], "accrual": true, "maximum_precision": true },
        { "kind": "rule", "name": "accrual", "schedule": "daily", "timing": "EndOfDay", "transaction_type": "accrual",
          "amount": "round(account.principal * accountType.interest.get_rate(value_date, account.principal) / 365, 10)" }
      ] },
    { "id": "charge", "screen": "studio:rules", "anchor": "rules", "title": "Interest first",
      "text": "On each payment date, the interest built up is added to what is owed. The payment then comes off what is owed.",
      "why": "Charging interest just before the payment is how a payment pays interest first and principal second.",
      "build": [
        { "kind": "transaction_type", "name": "charge_interest", "label": "Interest charged", "rules": [["Credit", "principal"], ["Debit", "accrued_interest"]] },
        { "kind": "rule", "name": "charge_interest", "schedule": "monthly", "timing": "EndOfDay", "transaction_type": "charge_interest", "amount": "account.accrued_interest" }
      ] },
    { "id": "instalment", "screen": "studio:instalment", "anchor": "instalment", "title": "Equal monthly payments",
      "text": "Switch on the instalment. The engine solves one monthly amount that brings principal to exactly zero on the maturity date. The draft should now be valid.",
      "build": [
        { "kind": "transaction_type", "name": "repayment", "label": "Repayment", "rules": [["Debit", "principal"]] },
        { "kind": "instalment", "schedule": "monthly", "transaction_type": "repayment", "solve_for_zero_position": "principal", "solve_for_date": "maturity", "timing": "EndOfDay" }
      ],
      "expect": { "valid": true } },
    { "id": "opening", "screen": "studio:opening", "anchor": "opening-fields", "title": "The opening form",
      "text": "Ask for the amount, the fee and the term. The maturity date is the opening date plus the term, and opening solves the payments.",
      "build": [
        { "kind": "field", "id": "loan_amount", "label": "Loan amount", "type": "decimal", "unit": "currency", "required": true, "min": "1" },
        { "kind": "field", "id": "fee_percent", "label": "Origination fee", "type": "decimal", "unit": "percent", "default": "1" },
        { "kind": "field", "id": "term_months", "label": "Term", "type": "integer", "unit": "months", "default": "12" },
        { "kind": "source", "target": "property:loan_amount", "value": { "source": "field", "field": "loan_amount" } },
        { "kind": "source", "target": "property:fee_rate", "value": { "source": "percent", "of": { "source": "field", "field": "fee_percent" } } },
        { "kind": "source", "target": "date:maturity", "value": { "source": "date_offset", "from": { "source": "opened_on" }, "months": { "source": "field", "field": "term_months" } } },
        { "kind": "opening_step", "step": { "kind": "solve", "from": { "source": "opened_on" }, "adjust_final": true } }
      ] },
    { "id": "screen", "screen": "studio:screen", "anchor": "screen-overview", "title": "The account screen",
      "text": "Lead with what is owed and the monthly payment, give two buttons, and show a schedule whose payments can be fixed.",
      "build": [
        { "kind": "overview", "featured_positions": ["principal", "fees"], "summary_position": "principal", "summary_instalment_label": "Monthly payment" },
        { "kind": "action", "id": "day_end", "action": "advance", "label": "Run day ends" },
        { "kind": "action", "id": "solve", "action": "solve", "label": "Re-solve instalments" },
        { "kind": "schedule_view", "fixable": true }
      ],
      "expect": { "valid": true } },
    { "id": "publish", "screen": "studio:publish", "anchor": "studio:publish", "title": "Publish",
      "text": "Publish the draft as revision 1 of a new Account Type.",
      "action": { "kind": "publish", "note": "Term Loan, built in the guided tour" } },
    { "id": "open", "screen": "studio:revision", "anchor": "studio:open-account", "title": "Open a loan",
      "text": "Open a live loan of 12,000 over 12 months on 1 December 2026. The fee is added at once, and the payments are solved.",
      "values": { "label": "My loan", "opened_on": "2026-12-01", "mode": "live", "value:loan_amount": "12000", "value:fee_percent": "1", "value:term_months": "12" },
      "action": { "kind": "open", "label": "My loan",
        "form": { "mode": "live", "opened_on": "2026-12-01", "values": { "loan_amount": "12000", "fee_percent": "1", "term_months": "12" } } },
      "expect": { "positions": { "principal": "PIN", "fees": "PIN" }, "instalments": { "2027-01-04": "PIN", "2027-12-01": "PIN" } } },
    { "id": "schedule", "screen": "schedule", "anchor": "schedule", "title": "The schedule",
      "text": "Twelve payments. The first falls on 4 January 2027, because 1 January is a holiday. The last is adjusted so principal ends at exactly zero." },
    { "id": "first-payment", "screen": "history", "anchor": "action:day_end", "title": "The first payment",
      "text": "Run the day ends through {to}. The interest is charged first, then the repayment comes off what is owed. The tour ends here; the loan and the product are yours to keep.",
      "control": "day_end", "values": { "to": "2027-01-04" },
      "action": { "kind": "advance", "to": "2027-01-04" },
      "expect": { "positions": { "principal": "PIN", "accrued_interest": "PIN" }, "new_postings": { "charge_interest": 1, "repayment": 1 } } }
```

- [ ] **Step 2: Find the figures.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml print_studio_tour_figures -- --ignored --nocapture --test-threads 4`. Copy each `PIN` from the `build-term-loan` lines: `open` positions (`principal` should be 12120: 12,000 plus the 1% fee), the first and last instalment dates and amounts, and the `first-payment` positions. If the last instalment date is not 2027-12-01 (a weekend or holiday moves it), use the printed date in both `expect` and the step text.

- [ ] **Step 3: Run the native tests.** `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`. Expected: PASS.

- [ ] **Step 4: Write the e2e** `e2e/studio-tour-loan.spec.ts`:

```ts
import { expect, resetWorkspace, test } from './fixtures';

test('Term Loan plays end to end with Next only', async ({ page }) => {
  test.setTimeout(360_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Build a term loan' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  await expect(card).toContainText('1 of 17');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Term Loan (tour 1)');
  for (let step = 1; step < 17; step++) {
    await expect(card).toContainText(`${step} of 17`);
    if (step === 16) await expect(page.locator('[data-tour="schedule"]')).toContainText('2027-01-04');
    await card.getByRole('button', { name: 'Next' }).click();
    await expect(card).toContainText(`${step + 1} of 17`, { timeout: 60_000 });
  }
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My loan');
  await card.getByRole('button', { name: 'Finish' }).click();
  await expect(card).toHaveCount(0);
});

test('a checkpoint waits for a valid draft', async ({ page }) => {
  test.setTimeout(240_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Build a term loan' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  for (let step = 1; step < 11; step++) {
    await card.getByRole('button', { name: 'Next' }).click();
    await expect(card).toContainText(`${step + 1} of 17`, { timeout: 60_000 });
  }
  // Step 11 (instalment) is a checkpoint: its last line ticks only when the draft is valid.
  await expect(card.getByText('Draft is valid')).toBeVisible();
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText('12 of 17', { timeout: 60_000 });
});
```

The date in the schedule check follows the format the schedule table shows. Check it with one manual run, and use the displayed form, for example `4 Jan 2027`.

- [ ] **Step 5: Run it.** Run `bunx playwright test -c playwright.local.config.ts e2e/studio-tour-loan.spec.ts --project chromium` and the same with `--project firefox`. Expected: PASS. Report foundation failures to the controller.

- [ ] **Step 6: Commit and push.**

```bash
git add engine/fixtures/tours/build-term-loan.tour.json e2e/studio-tour-loan.spec.ts
git commit -m "Build a Term Loan in the Studio tour, with its schedule and first payment pinned

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push -u origin claude/studio-walkthroughs-loan
```

---

### Lane C: The step card's live checklist

**Worktree:** `git worktree add ../sw-card -b claude/studio-walkthroughs-card claude/studio-walkthroughs`

**Files:**
- Modify: `src/components/tour/tour-checklist.tsx`
- Create: `src/components/tour/tour-checklist.css`, `src/components/tour/tour-checklist.test.tsx`
- Create: `e2e/studio-tour.spec.ts`

**Must not touch:** any other file. `tour-overlay.tsx` already renders `<TourChecklist items checkpoint valid why />`. If the card's layout needs a change outside the checklist, report it to the controller.

**Interfaces:**
- Consumes: `ChecklistItem` (F3); the props F5 fixed.
- Produces: the same component signature.

- [ ] **Step 1: Write the failing unit test** `src/components/tour/tour-checklist.test.tsx`:

```tsx
import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { TourChecklist } from './tour-checklist';

const items = [{ label: 'balance · Balance · currency', held: true }, { label: 'accrued_interest · Accrued interest · currency', held: false }];

test('the checklist counts what is done and marks each line', () => {
  const html = renderToStaticMarkup(<TourChecklist items={items} checkpoint={false} valid={undefined} why="Because." />);
  expect(html).toContain('1 of 2 done');
  expect(html).toContain('data-held="true"');
  expect(html).toContain('data-held="false"');
  expect(html).toContain('Because.');
});

test('a checkpoint adds the validity line, which says when it is still checking', () => {
  const checking = renderToStaticMarkup(<TourChecklist items={items} checkpoint valid={undefined} why={undefined} />);
  expect(checking).toContain('Checking the draft…');
  const valid = renderToStaticMarkup(<TourChecklist items={items} checkpoint valid why={undefined} />);
  expect(valid).toContain('Draft is valid');
  expect(valid).toContain('2 of 3 done');
});
```

Check that `bun test` renders TSX through `react-dom/server` elsewhere in `src` (`grep -rln "renderToStaticMarkup" src`). If nothing does, keep this test and run it the same way. Bun supports TSX directly.

- [ ] **Step 2: Run it to check that it fails.** Run `bun test src/components/tour/tour-checklist.test.tsx`. Expected: FAIL, because there is no "of 2 done" count and `data-held` is empty-string valued.

- [ ] **Step 3: Implement the checklist** (`tour-checklist.tsx`):

```tsx
import type { ChecklistItem } from '../../lib/studio-pieces';
import './tour-checklist.css';

/** The pieces a build step adds, each ticked once the draft holds it, and a checkpoint's validity. */
export function TourChecklist({ items, checkpoint, valid, why }: {
  items: ChecklistItem[]; checkpoint: boolean; valid: boolean | undefined; why: string | undefined;
}) {
  const lines = [...items, ...(checkpoint ? [{
    label: valid === undefined ? 'Checking the draft…' : valid ? 'Draft is valid' : 'Draft is valid (not yet: see the problems in the bar)',
    held: valid === true,
  }] : [])];
  const done = lines.filter(line => line.held).length;
  return <div className="tour-checklist">
    <p className="tour-checklist-count" aria-live="polite">{done} of {lines.length} done</p>
    <ul aria-label="What this step adds">{lines.map((line, index) => <li key={index} data-held={String(line.held)}>
      <span className="tour-checklist-mark" aria-hidden="true">{line.held ? '✓' : '○'}</span>
      <span className="tour-checklist-label">{line.label}</span>
      <span className="sr-only">{line.held ? ', done' : ', to do'}</span>
    </li>)}</ul>
    {why && <p className="tour-why">{why}</p>}
  </div>;
}
```

`tour-checklist.css`, using the app's tokens:

```css
.tour-checklist { margin: 0.5rem 0; }
.tour-checklist-count { font-size: 0.75rem; color: var(--muted); margin: 0 0 0.25rem; }
.tour-checklist ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.25rem; }
.tour-checklist li { display: grid; grid-template-columns: 1.1rem 1fr; gap: 0.35rem; align-items: baseline; font-size: 0.8125rem; }
.tour-checklist-label { font-family: var(--font-mono, ui-monospace, monospace); font-size: 0.75rem; overflow-wrap: anywhere; }
.tour-checklist li[data-held="true"] .tour-checklist-mark { color: var(--live, #15803d); font-weight: 700; }
.tour-checklist li[data-held="false"] .tour-checklist-mark { color: var(--muted); }
.tour-why { margin: 0.5rem 0 0; padding: 0.375rem 0.5rem; border-left: 3px solid var(--primary); background: var(--workspace); font-size: 0.8125rem; }
@media (prefers-reduced-motion: no-preference) {
  .tour-checklist li[data-held="true"] .tour-checklist-mark { transition: color 200ms; }
}
```

Check the token names with `grep -n -- "--live\|--muted\|--primary\|--workspace\|--font-mono" src/styles.css`, and use what exists.

- [ ] **Step 4: Run it to check that it passes.** Run `bun test src && bun run build`. Expected: PASS.

- [ ] **Step 5: Write the shared-behaviour e2e** `e2e/studio-tour.spec.ts`. It uses only Simple Savings steps 1–3, which the stub already holds:

```ts
import { expect, resetWorkspace, test } from './fixtures';

async function startSavings(page: import('@playwright/test').Page) {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Build a savings account' }).click();
  return page.getByRole('dialog', { name: 'Guided tour' });
}

test('the checklist ticks as the visitor types, and a wrong value keeps the step', async ({ page }) => {
  const card = await startSavings(page);
  await card.getByRole('button', { name: 'Next' }).click();
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText('3 of');
  await expect(card).toContainText('0 of 2 done');
  await page.locator('[data-tour="studio:positions:add"]').click();
  const name = page.locator('[data-tour="position:position1:name"]');
  await name.getByRole('button', { name: 'Rename position1' }).click();
  await name.getByRole('textbox').fill('balance');
  await name.getByRole('textbox').press('Enter');
  await page.locator('[data-tour="position:balance:label"]').fill('Balanse');
  await page.locator('[data-tour="position:balance:label"]').press('Enter');
  await expect(card).toContainText('0 of 2 done');
  await page.locator('[data-tour="position:balance:label"]').fill('Balance');
  await page.locator('[data-tour="position:balance:label"]').press('Enter');
  await page.locator('[data-tour="position:balance:unit"]').selectOption('currency');
  await page.locator('[data-tour="position:balance:replay-minimum"]').fill('0');
  await page.locator('[data-tour="position:balance:replay-minimum"]').press('Enter');
  await expect(card).toContainText('1 of 2 done');
  await expect(card).toContainText('3 of');
});

test('a reload mid-build resumes the same step on the same draft', async ({ page }) => {
  const card = await startSavings(page);
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText('2 of');
  const url = page.url();
  await page.reload();
  await expect(card).toContainText('2 of');
  expect(page.url()).toBe(url);
});

test('reset starts run 2 and removes run 1’s draft; exit keeps the draft', async ({ page }) => {
  const card = await startSavings(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Simple Savings (tour 1)');
  await card.getByRole('button', { name: 'Reset scenario' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Simple Savings (tour 2)');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('studio.drafts.v1') ?? '')).not.toContain('simple_savings_tour_1');
  await card.getByRole('button', { name: 'Exit' }).click();
  await expect(card).toHaveCount(0);
  await page.goto('#/studio/account-types');
  await expect(page.getByText('Simple Savings (tour 2)')).toBeVisible();
});

test('the card docks at 375 px and the spotlit table stays visible', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const card = await startSavings(page);
  await card.getByRole('button', { name: 'Next' }).click();
  await card.getByRole('button', { name: 'Next' }).click();
  const table = page.locator('[data-tour="studio:positions"]');
  await expect(table).toBeInViewport();
  const box = await card.boundingBox();
  expect(box!.y + box!.height).toBeGreaterThan(700);
});

test('keyboard only: Enter plays Next and Escape exits', async ({ page }) => {
  const card = await startSavings(page);
  await expect(card).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card).toContainText('2 of');
  await expect(card).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
});
```

- [ ] **Step 6: Run it.** Run `bunx playwright test -c playwright.local.config.ts e2e/studio-tour.spec.ts --project chromium` and the same with `--project firefox`. Expected: PASS. Report foundation failures to the controller.

- [ ] **Step 7: Commit and push.**

```bash
git add src/components/tour/tour-checklist.tsx src/components/tour/tour-checklist.css src/components/tour/tour-checklist.test.tsx e2e/studio-tour.spec.ts
git commit -m "Show a studio step as a live checklist with its design note

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push -u origin claude/studio-walkthroughs-card
```

---

### Lane D: Entry points

**Worktree:** `git worktree add ../sw-entry -b claude/studio-walkthroughs-entry claude/studio-walkthroughs`

**Files:**
- Modify: `src/components/tour/tour-list.tsx`
- Modify: `src/components/studio/catalog.tsx`
- Create: `e2e/tour-list.spec.ts`

**Must not touch:** any other file.

**Interfaces:**
- Consumes: `TourSummary.kind` (F2), `useTour().start` (F5).
- Produces: `TourList({ api, kind?: TourKind, title?: string })`. Without `kind`, it shows both groups.

- [ ] **Step 1: Write the failing e2e** `e2e/tour-list.spec.ts`:

```ts
import { expect, resetWorkspace, test } from './fixtures';

test('the tour list groups account and studio tours', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  const list = page.locator('#guided-tour');
  await expect(list.getByRole('heading', { name: 'Use an account' })).toBeVisible();
  await expect(list.getByRole('heading', { name: 'Build a product' })).toBeVisible();
  const build = list.getByRole('region', { name: 'Build a product' });
  await expect(build.getByRole('button', { name: 'Start Build a savings account' })).toBeVisible();
  await expect(build.getByRole('button', { name: 'Start Build a term loan' })).toBeVisible();
  const use = list.getByRole('region', { name: 'Use an account' });
  await expect(use.getByRole('button', { name: 'Start Back-value a deposit' })).toBeVisible();
});

test('the Studio catalog offers the studio tours and starting one opens its draft', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/studio/account-types');
  const card = page.getByRole('region', { name: 'Build a product, step by step' });
  await expect(card.getByRole('button', { name: 'Start Back-value a deposit' })).toHaveCount(0);
  await card.getByRole('button', { name: 'Start Build a term loan' }).click();
  await expect(page).toHaveURL(/#\/studio\/drafts\//);
  await expect(page.getByRole('dialog', { name: 'Guided tour' })).toContainText('1 of');
});
```

- [ ] **Step 2: Run it to check that it fails.** Run `bunx playwright test -c playwright.local.config.ts e2e/tour-list.spec.ts --project chromium`. Expected: FAIL, because there are no group headings.

- [ ] **Step 3: Implement the grouped list** in `tour-list.tsx`. Keep the fetch, the error state and the Start button as they are. Change the rendering:

```tsx
const GROUPS: { kind: TourKind; title: string }[] = [
  { kind: 'account', title: 'Use an account' },
  { kind: 'studio', title: 'Build a product' },
];

export function TourList({ api, kind, title = 'Guided tour' }: { api: AccountApi; kind?: TourKind; title?: string }) {
  // …existing state and effect…
  const shown = kind ? tours.filter(item => item.kind === kind) : tours;
  if (!shown.length) return error ? <p role="alert">{error}</p> : null;
  const headingId = kind ? 'guided-tour-' + kind + '-title' : 'guided-tour-title';
  const items = (list: TourSummary[]) => <ul className="panel-body tour-list">{list.map(item => <li key={item.id}>
    {/* …the existing <div> and Start <Button> for item… */}
  </li>)}</ul>;
  return <section className="panel" id={kind ? undefined : 'guided-tour'} aria-labelledby={headingId}>
    <div className="panel-head"><h2 id={headingId}>{title}</h2></div>
    {error && <p role="alert" className="panel-body">{error}</p>}
    {kind ? items(shown) : GROUPS.map(group => {
      const list = shown.filter(item => item.kind === group.kind);
      return list.length ? <section key={group.kind} aria-labelledby={'tour-group-' + group.kind}>
        <h3 id={'tour-group-' + group.kind} className="tour-group-title">{group.title}</h3>{items(list)}
      </section> : null;
    })}
  </section>;
}
```

Import `TourKind` and `TourSummary` from `../../account-api`. The existing Accounts-page call `<TourList api={browserAccountApi} />` needs no change, and the top bar's **Tour** link still scrolls to `#guided-tour`.

- [ ] **Step 4: Add the Studio catalog card.** In `src/components/studio/catalog.tsx`, render `<TourList api={api} kind="studio" title="Build a product, step by step" />` below the page title and above the drafts region. Import `TourList` from `../tour/tour-list`. Starting a tour routes to the run's draft, because the provider sets the hash.

- [ ] **Step 5: Run it.** Run `bunx playwright test -c playwright.local.config.ts e2e/tour-list.spec.ts e2e/tour.spec.ts e2e/studio-catalog.spec.ts --project chromium` and `--project firefox`, then `bun run build`. Expected: PASS.

- [ ] **Step 6: Commit and push.**

```bash
git add src/components/tour/tour-list.tsx src/components/studio/catalog.tsx e2e/tour-list.spec.ts
git commit -m "Offer the studio tours in two places: grouped in the tour list and on the Studio catalog

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push -u origin claude/studio-walkthroughs-entry
```

---

### Task I: Integrate and ship (controller)

**Files:**
- Merge: the four lane branches into `claude/studio-walkthroughs`
- Modify: `PLAN.md` (walkthrough section), `INFORMATION-ARCHITECTURE.md` (Guided tour paragraph), `docs/superpowers/specs/2026-12-15-guided-tour-design.md` (status line), `docs/superpowers/specs/2026-12-16-studio-walkthroughs-design.md` (status line)

- [ ] **Step 1: Merge in order D, C, A, B.**

```bash
cd ../studio-walkthroughs
git checkout claude/studio-walkthroughs && git pull --ff-only
for lane in entry card savings loan; do
  git merge --no-ff refs/heads/claude/studio-walkthroughs-$lane -m "Merge the $lane lane of the Studio walkthroughs

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" || break
done
```

Expected: no conflicts, because the lanes own disjoint files. If a merge conflicts, a lane touched a file it does not own: resolve it in favour of the owner, and note it in the report.

- [ ] **Step 2: Run the full local gate.**

```bash
cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4
bun test src
bun run build
bunx playwright test -c playwright.local.config.ts --project chromium
bunx playwright test -c playwright.local.config.ts --project firefox
```

Expected: all PASS. Then push, and run WebKit in CI:

```bash
git push origin claude/studio-walkthroughs
gh workflow run browsers.yml --ref claude/studio-walkthroughs
gh run list --workflow browsers.yml --branch claude/studio-walkthroughs --limit 1
```

Wait for that run to finish (`gh run watch <id>`). Expected: success.

- [ ] **Step 3: Reviews.** Run an Opus whole-branch review of `git diff origin/main...claude/studio-walkthroughs` against the spec and this plan. Then run at most two Codex passes from a separate worktree copy:

```bash
git worktree add ../sw-codex claude/studio-walkthroughs
cd ../sw-codex && codex exec review --base origin/main
```

(`codex exec review --base X` takes no prompt.) Fix confirmed findings on `claude/studio-walkthroughs`, re-run the gate in Step 2 after each fix round, and stop after the second Codex pass.

- [ ] **Step 4: Docs.**
  - `PLAN.md`: in the walkthrough section, record the Studio walkthroughs as shipped on today's date, and link this plan and the spec.
  - `INFORMATION-ARCHITECTURE.md`: add one sentence to the Guided tour paragraph: studio tours start from the tour list or the Studio catalog, build a draft, publish it and continue on the new account.
  - Guided tour spec: the status line notes that the Product Studio tours shipped, linking the walkthroughs spec.
  - Walkthroughs spec: change the status to "shipped" with the date.

  Commit: `git commit -am "Record the Studio walkthroughs as shipped"` with the co-author line.

- [ ] **Step 5: Push to `main` and check Pages.**

```bash
git push origin claude/studio-walkthroughs:main
gh run list --workflow pages.yml --branch main --limit 1
```

Wait for the Pages run to succeed. Then open https://freesidenomad.github.io/transaction-rules-demo/#/accounts in the browser pane:
  - The tour list shows "Use an account" and "Build a product".
  - Start **Build a savings account** and press Next to the end. It opens "My savings", and the withdrawal step is refused.
  - Start **Build a term loan** from the Studio catalog card and press Next to the end.
  - Reload mid-tour once, and check that it resumes.

Report any failure on the deployed site as a defect.

- [ ] **Step 6: Clean up.** Remove the lane worktrees (`git worktree remove ../sw-savings` and so on) and the Codex worktree. Delete the merged lane branches only with the user's approval.

---

## Self-review

- **Spec coverage.**
  - §1 products: Lanes A and B.
  - §2 document format and pieces: F1 and F2. The refused reason lookup is F1 `constraint_reason` and F3 `constraintReason`.
  - §3 player:
    - starting: F5, and Lane D for the lists;
    - progress, Reset and Exit: F3 and F5;
    - step card checklist: F5 minimal, Lane C final;
    - matching: F3;
    - advancing, including Back: F5 step 8.6;
    - Next: F5 `studio-play.ts`;
    - refusals: F5 steps 4, 5 and 8;
    - anchors: F4.
  - §4 engine and API: F1 and F2, including the 409 `tour_kind`.
  - §5 testing:
    - native: F1, plus the figures in A and B;
    - unit: F3, F5 and C;
    - Playwright: A, B, C, D, F4 and F5.
  - Delivery: Task 0 and Task I.
- **Deviations from the spec, forced by the revamp as it shipped:**
  - **Where the open step types.** The spec says the open step's values go into "the revision view's Open account form". The revamp's Open account (the `openAccount` driver) goes to the existing opening page (`#/accounts/new/<revision>`), so `playOpen` types there and confirms in its dialog.
  - **Action ids.** An `action` piece's `id` is the tour's own key, because the Studio names actions `action_<k>` and cannot rename them. Pieces match by kind, label and transaction type, and the provider maps a step's `control` to the published id at the open step.
  - **Featured positions.** These match the engine's default (every position) when the draft names none.
  - **Schedule view.** `schedule_view.columns` is optional; the loan sets only `fixable`.
  - **Opening steps.** An `opening_step` piece is limited to a step as "Add step" makes it.
  - **Shipped drivers.** Rate dates, tiers, rule amounts, publish and opening the account go through the Task 22 drivers, not the DOM.
- **Type consistency.** These names match between Rust, the YAML and the TS:
  - `Piece` kinds and fields, including `action` rather than `kind` on action pieces, and `step` on opening steps;
  - `Expect.valid` and `refused`;
  - `TourProgress` fields;
  - the `TourChecklist` props;
  - `playPieces`, `playOpen` and `playPublish`.
