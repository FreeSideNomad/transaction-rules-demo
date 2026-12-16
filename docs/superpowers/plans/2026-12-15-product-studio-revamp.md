# Product Studio Revamp Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Product Studio's UI with a draft-based workspace where a person who never reads JSON can create, duplicate, change, validate, compare and publish an Account Type, with stable anchors the Studio tour can drive.

**Architecture:** Drafts live in `localStorage` behind a small store in `src/lib/`. Pure helpers assemble a draft into the configuration the engine sees, compute previews and route diagnostics. Each piece is unit-tested with `bun test`. The engine's comparison endpoint learns to open an inline draft side. The Studio UI in `src/components/studio/` is rewritten from scratch on shared primitives (section card, editable table, side panel, sticky bar). The read-only revision view reuses the same section components. Playwright specs cover every screen, plus a no-JSON build and the tour walkthrough.

**Tech Stack:** React 19, TypeScript, Radix (`radix-ui`), lucide-react, zustand, Tailwind 4 tokens in `src/styles.css`, Bun test, Playwright, Rust (axum router, service) compiled to WASM, OpenAPI 3.1 with `openapi-typescript`.

**Spec:** [2026-12-15-product-studio-revamp-design.md](../specs/2026-12-15-product-studio-revamp-design.md). **Prototype:** [Product Studio revamp prototype](https://claude.ai/artifact/HGhGorLMsvWM83no3vZVZv). Match its layouts: catalog, workspace with left nav and sticky bar, side panels, previews beside editors, compare with tier tables.

## Global Constraints

- Everything in the configuration and the presentation document can be authored without JSON. The JSON section is read-only by default; raw editing sits behind "Edit JSON (advanced)".
- Drafts live only in `localStorage["studio.drafts.v1"]`. No server-side draft resource.
- At most one `edit` draft per lineage. A `duplicate` draft has a new configuration `name` (the lineage) and publishes without `base_revision`.
- Studio has no mode logic of its own. Modes come from `describe` (`descriptor.modes`, `display.opening.modes`) or `draftNames`. Never hard-code `['forecast']` for instalment types.
- `data-tour` values are role keys from spec §4, never CSS selectors and never labels.
- Use the app's existing tokens (`--ink`, `--muted`, `--line`, `--primary`, `--surface`, `--workspace`, `--active`) and the `Button` from `src/components/ui/button.tsx`. No new UI library.
- Enter in a text input never submits a form.
- Keep the `src/lib/*` helpers and their tests. Every visual component in `src/components/studio/` is new. The non-visual hooks `use-describe.ts` and `use-vocabulary.ts` move unchanged into `src/components/studio/hooks/`.
- Cargo: always `CARGO_BUILD_JOBS=4` and `-- --test-threads=4`.
- Unit tests: `bun test src`. e2e: `bunx playwright test --project chromium <spec>` while developing; the full matrix (`bunx playwright test`) before the last commit.
- Commit after every task. Docs-only commits go to `main`. Code goes through the usual branch and PR.

## Ordering with the live switch

Start Task 15 (Opening form) only after `docs/superpowers/plans/2026-12-15-live-instalment-accounts.md` has landed on `main`. Check with `grep -rn "modes: \['forecast'\]" src engine/src/accounts.rs`, which must print nothing. Tasks 1–14 do not depend on it. Task 1 edits `engine/src/service.rs` `compare` (about line 1007). The live plan edits `comparison_outcomes` (lines 469–499) in the same file, so whichever lands second rebases.

## File structure

| File | Responsibility |
|---|---|
| `engine/src/service.rs` | `compare` accepts `ComparisonTarget::{Revision, Draft}`. |
| `engine/src/router.rs` | `compare_types` parses a string or `{draft:{configuration, presentation?}}` per side. |
| `api/openapi.yaml` | `ComparisonRequest.left/right` `oneOf`, `ComparisonSide.product_revision/number` nullable. |
| `src/account-api.ts`, `src/account-browser-api.ts`, `src/generated/*` | `DraftSide`, `ComparisonTarget`, new `compareTypes` signature. |
| `src/lib/studio-drafts.ts` | Draft type, store, constructors. |
| `src/lib/studio-assemble.ts` | `assembleDraft`, `draftCalendars`, `suggestedNote`. |
| `src/lib/studio-publish.ts` | `publishDraft` orchestration and outcomes. |
| `src/lib/rate-preview.ts` | Rate that applies at a balance and a date. |
| `src/lib/schedule-preview.ts` | Next dates of a schedule with business-day adjustment. |
| `src/lib/studio-diagnostics.ts` | Section of a diagnostic pointer, counts per section. |
| `src/components/studio/studio-routes.ts` | Studio route parsing and path builders (replaces `studio-paths.ts`). |
| `src/components/studio/ui/*.tsx` | Primitives: `SectionCard`, `EditableTable`, `InlineName`, `SidePanel`, `StickyActionBar`, `StudioNav`, `ProblemPopover`, `DiagnosticBadge`. |
| `src/components/studio/studio.css` | Studio layout classes, imported from `src/styles.css`. |
| `src/components/studio/hooks/use-draft.ts` | Loads a draft, autosaves, validates with a debounce, exposes `update`. |
| `src/components/studio/catalog.tsx` | Catalog page and Duplicate dialog. |
| `src/components/studio/workspace.tsx` | Draft workspace and revision view shell. |
| `src/components/studio/sections/*.tsx` | One file per section. |
| `src/components/studio/expression-field.tsx` | Expression input with chips, insert menu and "Try it". |
| `src/components/studio/publish-dialog.tsx` | Publish dialog, conflict and failure handling. |
| `src/components/studio/compare.tsx` | Compare view (draft or revision). |
| `src/components/studio/calendars.tsx` | Calendar catalog and revision page. |
| `src/components/studio/tour-drivers.ts` | Driver functions for the tour. |
| `e2e/studio*.spec.ts` | Rewritten and new specs. |

---

### Task 1: Engine compares a draft side

**Files:**
- Modify: `engine/src/service.rs` (`compare`, `comparison_side`, around lines 384–420 and 1007–1063)
- Modify: `engine/src/router.rs:449-457` (`compare_types`)
- Modify: `api/openapi.yaml:903-928` (`ComparisonRequest`, `ComparisonSide`)
- Test: `engine/src/tests/service.rs` (next to `comparing_two_savings_rates_shows_the_interest_difference`), `engine/src/tests/router.rs` (next to `comparing_revisions_answers_200_and_names_bad_fields`), `engine/src/tests/conformance.rs` (next to `a_comparison_with_differences_conforms`)

**Interfaces:**
- Produces: `pub enum ComparisonTarget { Revision(String), Draft { configuration: Value, presentation: Option<Value> } }` in `service.rs`; `Service::compare(&self, left: ComparisonTarget, right: ComparisonTarget, form: OpeningForm, through: Option<String>) -> ApiResult<Value>`. A draft side's `product_revision` and `number` are `null`.

- [ ] **Step 1: Write the failing service tests**

```rust
#[test]
fn comparing_a_draft_with_its_revision_shows_the_rate_change() {
    let service = seeded();
    let base = block_on(service.get_type("tiered-savings-v2")).unwrap();
    let mut configuration = base["configuration"].clone();
    configuration["rates"][0]["tiers"]["2026-01-01"][1]["rate"] = json!("0.0465");
    let result = block_on(service.compare(
        ComparisonTarget::Revision("tiered-savings-v2".into()),
        ComparisonTarget::Draft { configuration, presentation: Some(base["presentation"].clone()) },
        savings_form(),
        Some("2027-01-31".into()),
    ))
    .unwrap();
    assert_eq!(result["right"]["product_revision"], Value::Null);
    assert_eq!(result["right"]["number"], Value::Null);
    assert!(result["right"].get("snapshot").is_some());
    let paths: Vec<_> = result["changes"].as_array().unwrap().iter()
        .map(|c| c["path"].as_str().unwrap().to_owned()).collect();
    assert_eq!(paths, vec!["/configuration/rates/0/tiers/2026-01-01/1/rate"]);
    assert_eq!(block_on(service.list_types(None)).unwrap().as_array().unwrap().len(),
        block_on(seeded().list_types(None)).unwrap().as_array().unwrap().len(), "nothing stored");
}

#[test]
fn an_invalid_draft_side_carries_its_error_and_the_other_side_still_opens() {
    let service = seeded();
    let base = block_on(service.get_type("tiered-savings-v2")).unwrap();
    let mut configuration = base["configuration"].clone();
    configuration["scheduled_transactions"][0]["transaction_type"] = json!("missing_type");
    let result = block_on(service.compare(
        ComparisonTarget::Revision("tiered-savings-v2".into()),
        ComparisonTarget::Draft { configuration, presentation: None },
        savings_form(),
        None,
    ))
    .unwrap();
    assert!(result["left"].get("snapshot").is_some());
    assert!(result["right"]["error"]["diagnostics"].as_array().is_some_and(|d| !d.is_empty()));
    assert_eq!(result["outcomes"], json!([]));
}

#[test]
fn a_draft_compared_with_an_unknown_revision_is_not_found() {
    let service = seeded();
    let base = block_on(service.get_type("tiered-savings-v2")).unwrap();
    let error = block_on(service.compare(
        ComparisonTarget::Revision("nope".into()),
        ComparisonTarget::Draft { configuration: base["configuration"].clone(), presentation: None },
        savings_form(),
        None,
    ))
    .unwrap_err();
    assert_eq!(error.status, StatusCode::NOT_FOUND);
}
```

Change the existing callers in `engine/src/tests/service.rs` (`grep -n "service.compare(" engine/src/tests/service.rs`) to wrap ids: `ComparisonTarget::Revision("tiered-savings-v2".into())`. Do it with one `sed`: `sed -i '' -E 's/service\.compare\(\n?/&/' …` is fragile, so edit the call sites by hand. There are about six.

- [ ] **Step 2: Run to verify they fail**

Run: `CARGO_BUILD_JOBS=4 cargo test --manifest-path engine/Cargo.toml compar -- --test-threads=4`
Expected: compile error, `ComparisonTarget` not found.

- [ ] **Step 3: Implement in `service.rs`**

Add near `Publication`:

```rust
/// One side of a comparison: a published revision, or a draft opened in memory.
#[derive(Debug, Clone)]
pub enum ComparisonTarget {
    Revision(String),
    Draft { configuration: Value, presentation: Option<Value> },
}
```

Add a private helper beside `comparison_side`:

```rust
/// A draft as an unsaved record: checked like a publish, never stored.
fn draft_record(configuration: Value, presentation: Option<Value>) -> ApiResult<AccountTypeRecord> {
    let (descriptor, _) = checked(&configuration, presentation.as_ref())?;
    Ok(AccountTypeRecord {
        revision: String::new(),
        lineage: lineage_of(&configuration),
        configuration,
        descriptor,
        presentation,
        number: 0,
        base_revision: None,
        note: None,
        calendar_bindings: Vec::new(),
    })
}

/// The JSON a side reports as its identity: null for a draft.
fn side_identity(record: &AccountTypeRecord, draft: bool) -> Value {
    if draft {
        json!({ "product_revision": Value::Null, "number": Value::Null })
    } else {
        json!({ "product_revision": record.revision, "number": record.number })
    }
}
```

Change `comparison_side` to take `draft: bool` and start from `let mut side = side_identity(kind, draft);`.

Rewrite the head of `compare`:

```rust
pub async fn compare(
    &self,
    left: ComparisonTarget,
    right: ComparisonTarget,
    form: OpeningForm,
    through: Option<String>,
) -> ApiResult<Value> {
    // Unknown revisions are 404 before anything else; an invalid draft is a side error.
    let left = self.comparison_record(left).await?;
    let right = self.comparison_record(right).await?;
    // … the existing `through` validation, unchanged …
    let calendars = self.calendars_by_revision().await?;
    let side = |target: &Result<(AccountTypeRecord, bool), (Value, Value)>| match target {
        Ok((record, draft)) => comparison_side(record, *draft, &form, through.as_deref()),
        Err((identity, error)) => {
            let mut side = identity.clone();
            side["error"] = error.clone();
            (side, None)
        }
    };
    let (left_side, left_view) = side(&left);
    let (right_side, right_view) = side(&right);
    let outcomes = match (&left_view, &right_view) {
        (Some(l), Some(r)) => comparison_outcomes(l, r),
        _ => Vec::new(),
    };
    let document = |target: &Result<(AccountTypeRecord, bool), (Value, Value)>, raw: &Value| -> ApiResult<Value> {
        match target {
            Ok((record, _)) => Ok(comparable(&published(record, &calendars)?)),
            Err(_) => Ok(comparable(raw)),
        }
    };
    let changes = crate::diff::changes(&document(&left, &left_raw)?, &document(&right, &right_raw)?);
    Ok(json!({ "left": left_side, "right": right_side, "outcomes": outcomes, "changes": changes }))
}
```

with the record helper on `Service`:

```rust
/// A revision record, or a checked draft. `Err` carries the side identity and the
/// error body of a draft the engine rejects; a missing revision is a 404.
async fn comparison_record(
    &self,
    target: ComparisonTarget,
) -> ApiResult<(Result<(AccountTypeRecord, bool), (Value, Value)>, Value)> {
    match target {
        ComparisonTarget::Revision(id) => {
            let record = self.account_type(&id).await?;
            Ok((Ok((record, false)), Value::Null))
        }
        ComparisonTarget::Draft { configuration, presentation } => {
            let raw = json!({ "configuration": configuration, "presentation": presentation, "calendars": [] });
            match draft_record(configuration, presentation) {
                Ok(record) => Ok((Ok((record, true)), raw)),
                Err(error) => Ok((Err((json!({ "product_revision": Value::Null, "number": Value::Null }), error.body())), raw)),
            }
        }
    }
}
```

Destructure at the call site: `let (left, left_raw) = self.comparison_record(left).await?;` and the same for `right`. `ApiError::body()` must return the same `{code, detail, diagnostics}` JSON the router sends. If `ApiError` has no such method, add one in `engine/src/api_error.rs` that the `IntoResponse` impl also uses, so the two can't diverge. Run `grep -n "impl IntoResponse for ApiError" -A20 engine/src/api_error.rs` to see the current body shape.

- [ ] **Step 4: Parse both shapes in `router.rs`**

```rust
fn comparison_target(data: &mut Map<String, Value>, field: &str) -> Result<ComparisonTarget, ApiError> {
    match data.remove(field) {
        Some(Value::String(id)) if !id.trim().is_empty() => Ok(ComparisonTarget::Revision(id)),
        Some(Value::Object(mut side)) => {
            let Some(Value::Object(mut draft)) = side.remove("draft") else { return Err(invalid_field(field)) };
            if !side.is_empty() { return Err(invalid_field(field)) }
            let configuration = match draft.remove("configuration") {
                Some(value @ Value::Object(_)) => value,
                _ => return Err(invalid_field(field)),
            };
            let presentation = match draft.remove("presentation") {
                None | Some(Value::Null) => None,
                Some(value @ Value::Object(_)) => Some(value),
                Some(_) => return Err(invalid_field(field)),
            };
            if !draft.is_empty() { return Err(invalid_field(field)) }
            Ok(ComparisonTarget::Draft { configuration, presentation })
        }
        _ => Err(invalid_field(field)),
    }
}

async fn compare_types(State(service): Shared, headers: HeaderMap, body: Bytes) -> Reply {
    let mut data = json_object(&headers, &body)?;
    let left = comparison_target(&mut data, "left")?;
    let right = comparison_target(&mut data, "right")?;
    let form = field_object(&mut data, "form")?;
    let form = serde_json::from_value(form).map_err(|_| invalid_field("form"))?;
    let through = optional_text(&data, "through")?;
    Ok(ok(service.compare(left, right, form, through).await?))
}
```

Match the map type `json_object` returns: check with `grep -n "fn json_object" -A5 engine/src/router.rs`.

- [ ] **Step 5: Router test for the new shape and bad shapes**

```rust
#[test]
fn comparing_a_draft_answers_200_and_rejects_malformed_sides() {
    let app = app();
    let base = get_json(&app, "/account-type-revisions/tiered-savings-v2");
    let body = json!({ "left": "tiered-savings-v2",
        "right": { "draft": { "configuration": base["configuration"], "presentation": base["presentation"] } },
        "form": savings_form_json() });
    let (status, json) = post_json(&app, "/account-type-comparisons", &body);
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json["right"]["product_revision"], Value::Null);
    for bad in [json!({ "draft": {} }), json!({ "draft": { "configuration": 1 } }), json!({ "other": 1 }), json!("")] {
        let (status, _) = post_json(&app, "/account-type-comparisons",
            &json!({ "left": "tiered-savings-v2", "right": bad, "form": savings_form_json() }));
        assert_eq!(status, StatusCode::BAD_REQUEST);
    }
}
```

Use the helpers the neighbouring `comparing_revisions_answers_200_and_names_bad_fields` test uses. Rename `get_json`, `post_json` and `savings_form_json` to theirs.

- [ ] **Step 6: Update `api/openapi.yaml`**

```yaml
    ComparisonRequest:
      type: object
      additionalProperties: false
      required: [left, right, form]
      properties:
        left: { $ref: '#/components/schemas/ComparisonTarget' }
        right: { $ref: '#/components/schemas/ComparisonTarget' }
        form: { $ref: '#/components/schemas/OpeningForm' }
        through:
          type: string
          format: date
          description: Run live sides through this date. On or after the opening date and within 50 years of it.

    ComparisonTarget:
      description: A published revision id, or a draft opened in memory and never stored.
      oneOf:
        - { type: string, pattern: '\S' }
        - type: object
          additionalProperties: false
          required: [draft]
          properties:
            draft:
              type: object
              additionalProperties: false
              required: [configuration]
              properties:
                configuration: { type: object, additionalProperties: true }
                presentation: { $ref: '#/components/schemas/AccountTypePresentation' }
```

In `ComparisonSide` change `product_revision: { type: [string, 'null'] }` and `number: { type: [integer, 'null'], description: The revision's number within its lineage; null for a draft. }`.

Add a conformance case next to `a_comparison_with_differences_conforms` that posts a draft side and validates the response against `Comparison`.

- [ ] **Step 7: Run the engine tests and the API lint**

Run: `CARGO_BUILD_JOBS=4 cargo test --manifest-path engine/Cargo.toml -- --test-threads=4 && bun run lint:api`
Expected: PASS, lint clean.

- [ ] **Step 8: Commit**

```bash
git add engine/src api/openapi.yaml
git commit -m "Compare a revision with an unsaved draft"
```

### Task 2: Client API for draft comparison

**Files:**
- Modify: `src/account-api.ts:88`, `src/account-browser-api.ts:63-65`, generated types (`bun run generate:api`)
- Modify: `src/components/studio/revision-comparison.tsx` call site (kept compiling until Task 23 deletes it)
- Test: `src/account-browser-api.test.ts` if it exists (`ls src/*.test.ts`); otherwise rely on `tsc` and Task 19's e2e.

**Interfaces:**
- Produces: `export type DraftSide = { draft: { configuration: Record<string, unknown>; presentation?: Record<string, unknown> } }`, `export type ComparisonTarget = string | DraftSide`, `compareTypes(left: ComparisonTarget, right: ComparisonTarget, form: OpeningForm, through?: string): Promise<Comparison>`.

- [ ] **Step 1: Regenerate types**: `bun run generate:api`. Expected: `Comparison['right']['product_revision']` is `string | null`.
- [ ] **Step 2: Add the types and change the signature** in `src/account-api.ts`:

```ts
export type DraftSide = { draft: { configuration: Record<string, unknown>; presentation?: Record<string, unknown> } };
export type ComparisonTarget = string | DraftSide;
// in AccountApi:
  compareTypes(left: ComparisonTarget, right: ComparisonTarget, form: OpeningForm, through?: string): Promise<Comparison>;
```

`src/account-browser-api.ts` needs no body change beyond the parameter types.

- [ ] **Step 3: Fix the compile**: `bun run build`. Where `product_revision` is now nullable in `revision-comparison.tsx`, use `?? ''`. Expected: build passes.
- [ ] **Step 4: Run**: `bun test src`. Expected: PASS.
- [ ] **Step 5: Commit**: `git commit -am "Type draft sides in the comparison client"`

### Task 3: Draft store

**Files:**
- Create: `src/lib/studio-drafts.ts`
- Test: `src/lib/studio-drafts.test.ts`

**Interfaces:**
- Consumes: `Configuration` (`src/lib/configuration-doc.ts`), `Presentation` (`src/lib/presentation-doc.ts`), `PublishedAccountType` (`src/account-api.ts`), `withoutCalendars` (`src/lib/configuration-calendars.ts`).
- Produces:

```ts
export type DraftOrigin = 'edit' | 'duplicate' | 'new';
export interface CalendarEdit { base_revision: string; calendar: Record<string, unknown> }
export interface Draft {
  id: string; origin: DraftOrigin; base_revision?: string;
  configuration: Configuration; presentation?: Presentation;
  bindings: { name: string; revision: string }[];
  calendar_edits: Record<string, CalendarEdit>;
  note?: string; updated_at: string;
}
export interface DraftStore {
  list(): Draft[];                       // newest first
  get(id: string): Draft | undefined;
  save(draft: Draft): Draft;             // stamps updated_at, returns the saved copy
  remove(id: string): void;
  editDraftFor(lineage: string): Draft | undefined;
  /** Entries dropped as unreadable since the store was created. */
  dropped: number;
}
export const DRAFTS_KEY = 'studio.drafts.v1';
export function createDraftStore(storage: Pick<Storage, 'getItem' | 'setItem'>, now?: () => string, newId?: () => string): DraftStore;
export function editDraft(revision: PublishedAccountType, newId?: () => string): Omit<Draft, 'updated_at'>;
export function duplicateDraft(revision: PublishedAccountType, name: string, label: string, newId?: () => string): Omit<Draft, 'updated_at'>;
export function blankDraft(newId?: () => string): Omit<Draft, 'updated_at'>;
export const lineageOf = (draft: Pick<Draft, 'configuration'>) => draft.configuration.name;
export function duplicateNameProblem(name: string, lineages: string[]): string | undefined;
```

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, test } from 'bun:test';
import { DRAFTS_KEY, blankDraft, createDraftStore, duplicateDraft, duplicateNameProblem, editDraft } from './studio-drafts';
import type { PublishedAccountType } from '../account-api';

const memory = (initial?: string) => {
  const map = new Map<string, string>(initial ? [[DRAFTS_KEY, initial]] : []);
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), map };
};
const revision = {
  product_revision: 'tiered-savings-v2', lineage: 'tiered_savings', number: 2,
  configuration: { name: 'tiered_savings', positions: ['balance'], properties: [], dates: [], rates: [], transaction_types: [],
    schedule_types: [], scheduled_transactions: [], triggered_transactions: [], calendars: [{ name: 'uk', holidays: [] }] },
  presentation: { presentation_version: 1, account_type: { label: 'Tiered savings' } },
  calendars: [{ name: 'uk', revision: 'cal-3', number: 3 }],
} as unknown as PublishedAccountType;
let n = 0; const id = () => 'd' + ++n;

describe('draft store', () => {
  test('an edit draft strips calendars and keeps bindings', () => {
    const draft = editDraft(revision, id);
    expect(draft.origin).toBe('edit');
    expect(draft.base_revision).toBe('tiered-savings-v2');
    expect('calendars' in draft.configuration).toBe(false);
    expect(draft.bindings).toEqual([{ name: 'uk', revision: 'cal-3' }]);
    expect(draft.calendar_edits).toEqual({});
  });
  test('a duplicate renames the lineage and label, and keeps the source for comparison', () => {
    const draft = duplicateDraft(revision, 'bonus_saver', 'Bonus Saver', id);
    expect(draft.origin).toBe('duplicate');
    expect(draft.configuration.name).toBe('bonus_saver');
    expect(draft.presentation?.account_type?.label).toBe('Bonus Saver');
    expect(draft.base_revision).toBe('tiered-savings-v2');
  });
  test('a blank draft has every list empty', () => {
    expect(blankDraft(id).configuration.positions).toEqual([]);
  });
  test('save, list newest first, get, remove', () => {
    const storage = memory();
    const times = ['2026-12-15T10:00:00Z', '2026-12-15T11:00:00Z'];
    const store = createDraftStore(storage, () => times.shift()!, id);
    const a = store.save({ ...editDraft(revision, id), updated_at: '' });
    const b = store.save({ ...blankDraft(id), updated_at: '' });
    expect(store.list().map(d => d.id)).toEqual([b.id, a.id]);
    expect(store.get(a.id)?.updated_at).toBe('2026-12-15T10:00:00Z');
    store.remove(a.id);
    expect(store.get(a.id)).toBeUndefined();
    expect(JSON.parse(storage.map.get(DRAFTS_KEY)!)).toHaveProperty(b.id);
  });
  test('editDraftFor finds only edit drafts of that lineage', () => {
    const store = createDraftStore(memory(), () => 't', id);
    store.save({ ...duplicateDraft(revision, 'bonus_saver', 'Bonus', id), updated_at: '' });
    expect(store.editDraftFor('tiered_savings')).toBeUndefined();
    const edit = store.save({ ...editDraft(revision, id), updated_at: '' });
    expect(store.editDraftFor('tiered_savings')?.id).toBe(edit.id);
  });
  test('unreadable entries are dropped and counted', () => {
    const store = createDraftStore(memory(JSON.stringify({ bad: { id: 'bad' }, good: { ...blankDraft(() => 'good'), updated_at: 't' } })));
    expect(store.list().map(d => d.id)).toEqual(['good']);
    expect(store.dropped).toBe(1);
    expect(createDraftStore(memory('not json')).dropped).toBe(1);
  });
  test('a duplicate name must be a new, valid lineage', () => {
    expect(duplicateNameProblem('', ['a'])).toBe('Enter a name.');
    expect(duplicateNameProblem('Bad Name', [])).toBe('Use lower-case letters, digits and underscores, starting with a letter.');
    expect(duplicateNameProblem('tiered_savings', ['tiered_savings'])).toBe('An Account Type called tiered_savings already exists.');
    expect(duplicateNameProblem('bonus_saver', ['tiered_savings'])).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run**: `bun test src/lib/studio-drafts.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement**

```ts
import type { PublishedAccountType } from '../account-api';
import { asConfiguration, type Configuration } from './configuration-doc';
import { withoutCalendars } from './configuration-calendars';
import type { Presentation } from './presentation-doc';

export type DraftOrigin = 'edit' | 'duplicate' | 'new';
export interface CalendarEdit { base_revision: string; calendar: Record<string, unknown> }
export interface Draft {
  id: string; origin: DraftOrigin; base_revision?: string;
  configuration: Configuration; presentation?: Presentation;
  bindings: { name: string; revision: string }[];
  calendar_edits: Record<string, CalendarEdit>;
  note?: string; updated_at: string;
}
export interface DraftStore {
  list(): Draft[]; get(id: string): Draft | undefined; save(draft: Draft): Draft; remove(id: string): void;
  editDraftFor(lineage: string): Draft | undefined; dropped: number;
}
export const DRAFTS_KEY = 'studio.drafts.v1';
const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
export const lineageOf = (draft: Pick<Draft, 'configuration'>) => draft.configuration.name;

function readable(value: unknown): value is Draft {
  if (!value || typeof value !== 'object') return false;
  const d = value as Partial<Draft>;
  return typeof d.id === 'string' && (d.origin === 'edit' || d.origin === 'duplicate' || d.origin === 'new')
    && !!d.configuration && typeof d.configuration === 'object' && Array.isArray(d.bindings)
    && !!d.calendar_edits && typeof d.calendar_edits === 'object' && typeof d.updated_at === 'string';
}

export function createDraftStore(storage: Pick<Storage, 'getItem' | 'setItem'>, now = () => new Date().toISOString(), _newId = randomId): DraftStore {
  let dropped = 0;
  let drafts: Record<string, Draft> = {};
  try {
    const parsed: unknown = JSON.parse(storage.getItem(DRAFTS_KEY) ?? '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [key, value] of Object.entries(parsed)) {
        if (readable(value) && value.id === key) drafts[key] = { ...value, configuration: asConfiguration(value.configuration) };
        else dropped += 1;
      }
    } else dropped += 1;
  } catch { dropped += 1; drafts = {}; }
  const write = () => storage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
  if (dropped) write();
  return {
    get dropped() { return dropped; },
    list: () => Object.values(drafts).sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
    get: id => drafts[id],
    save: draft => { const saved = { ...draft, updated_at: now() }; drafts = { ...drafts, [saved.id]: saved }; write(); return saved; },
    remove: id => { const { [id]: _gone, ...rest } = drafts; drafts = rest; write(); },
    editDraftFor: lineage => Object.values(drafts).find(d => d.origin === 'edit' && lineageOf(d) === lineage),
  };
}

function fromRevision(revision: PublishedAccountType) {
  const bound = revision.calendars ?? [];
  return {
    configuration: asConfiguration(withoutCalendars(revision.configuration as Configuration, true) as Record<string, unknown>),
    presentation: (revision.presentation ?? undefined) as Presentation | undefined,
    bindings: bound.map(binding => ({ name: binding.name, revision: binding.revision })),
    calendar_edits: {},
  };
}

export function editDraft(revision: PublishedAccountType, newId = randomId): Omit<Draft, 'updated_at'> {
  return { id: newId(), origin: 'edit', base_revision: revision.product_revision, ...fromRevision(revision) };
}

export function duplicateDraft(revision: PublishedAccountType, name: string, label: string, newId = randomId): Omit<Draft, 'updated_at'> {
  const base = fromRevision(revision);
  const presentation = { ...(base.presentation ?? { presentation_version: 1 }), account_type: { ...base.presentation?.account_type, label } } as Presentation;
  return { id: newId(), origin: 'duplicate', base_revision: revision.product_revision, ...base, configuration: { ...base.configuration, name }, presentation };
}

export function blankDraft(newId = randomId): Omit<Draft, 'updated_at'> {
  return { id: newId(), origin: 'new', configuration: asConfiguration({ name: '' }), presentation: { presentation_version: 1 }, bindings: [], calendar_edits: {} };
}

export function duplicateNameProblem(name: string, lineages: string[]): string | undefined {
  if (!name.trim()) return 'Enter a name.';
  if (!/^[a-z][a-z0-9_]*$/.test(name)) return 'Use lower-case letters, digits and underscores, starting with a letter.';
  if (lineages.includes(name)) return 'An Account Type called ' + name + ' already exists.';
  return undefined;
}
```

Check that `withoutCalendars(c, true)` returns the configuration without `calendars`. If the engine's lineage-name rule is looser or stricter than `^[a-z][a-z0-9_]*$`, check with `grep -rn "fn lineage_of\|name.*valid" engine/src/configuration/check.rs` and copy the engine's rule.

- [ ] **Step 4: Run**: `bun test src/lib/studio-drafts.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit**: `git add src/lib/studio-drafts*; git commit -m "Keep Studio drafts in local storage"`

### Task 4: Assemble and publish a draft

**Files:**
- Create: `src/lib/studio-assemble.ts`, `src/lib/studio-publish.ts`
- Test: `src/lib/studio-assemble.test.ts`, `src/lib/studio-publish.test.ts`

**Interfaces:**
- Consumes: `Draft` (Task 3); `AccountApi`, `AccountHttpError`, `CalendarRevision` (`src/account-api.ts`); `configurationNote`, `presentationNote`, `joinNotes`, `prune`.
- Produces:

```ts
// studio-assemble.ts
export function draftCalendars(draft: Draft, revisions: Record<string, CalendarRevision>): Record<string, unknown>[] | undefined; // undefined while a bound revision is not loaded
export function assembleDraft(draft: Draft, revisions: Record<string, CalendarRevision>): Configuration | undefined;
export function suggestedNote(draft: Draft, base: PublishedAccountType | undefined): string;
// studio-publish.ts
export type PublishOutcome =
  | { kind: 'published'; revision: string }
  | { kind: 'calendar_conflict'; name: string; draft: Draft }
  | { kind: 'type_conflict'; latest?: string; draft: Draft }
  | { kind: 'failed'; message: string; diagnostics: Diagnostic[]; draft: Draft };
export async function publishDraft(api: AccountApi, draft: Draft, revisions: Record<string, CalendarRevision>, note: string): Promise<PublishOutcome>;
```

- [ ] **Step 1: Failing tests for assembly**

```ts
import { expect, test } from 'bun:test';
import { assembleDraft, draftCalendars } from './studio-assemble';
const draft = { id: 'd', origin: 'edit', base_revision: 'r2', configuration: { name: 's', positions: [], properties: [], dates: [], rates: [],
  transaction_types: [], schedule_types: [], scheduled_transactions: [], triggered_transactions: [] },
  bindings: [{ name: 'uk', revision: 'cal-3' }, { name: 'us', revision: 'cal-9' }],
  calendar_edits: { uk: { base_revision: 'cal-3', calendar: { name: 'uk', holidays: [{ description: 'x', value: '2027-03-15' }] } } },
  updated_at: 't' } as any;
const revisions = { 'cal-3': { calendar: { name: 'uk', holidays: [] } }, 'cal-9': { calendar: { name: 'us', holidays: [] } } } as any;

test('edited calendars replace their bound bodies, in binding order', () => {
  expect(draftCalendars(draft, revisions)).toEqual([
    { name: 'uk', holidays: [{ description: 'x', value: '2027-03-15' }] }, { name: 'us', holidays: [] }]);
  expect(assembleDraft(draft, revisions)?.calendars).toHaveLength(2);
});
test('a bound revision that is not loaded yet gives undefined', () => {
  expect(assembleDraft(draft, { 'cal-3': revisions['cal-3'] })).toBeUndefined();
});
test('no bindings leaves calendars out', () => {
  expect('calendars' in assembleDraft({ ...draft, bindings: [], calendar_edits: {} }, {})!).toBe(false);
});
```

- [ ] **Step 2: Failing tests for publishing**, with a fake API that records calls:

```ts
import { expect, test } from 'bun:test';
import { AccountHttpError } from '../account-api';
import { publishDraft } from './studio-publish';

function fakeApi(over: Partial<Record<'publishCalendar' | 'publishType' | 'listTypes', (...a: any[]) => Promise<any>>> = {}) {
  const calls: string[] = [];
  const api = {
    publishCalendar: over.publishCalendar ?? (async (c: any, base: string) => { calls.push('cal ' + c.name + ' ' + base); return { revision: 'cal-new' }; }),
    publishType: over.publishType ?? (async (_c: any, p: any) => { calls.push('type ' + JSON.stringify(p.calendars)); return { product_revision: 'r3' }; }),
    listTypes: over.listTypes ?? (async () => [{ product_revision: 'r9', number: 9 }]),
  } as any;
  return { api, calls };
}
// `draft` and `revisions` as in the assembly test

test('publishes edited calendars first and binds the new ids', async () => {
  const { api, calls } = fakeApi();
  expect(await publishDraft(api, draft, revisions, 'note')).toEqual({ kind: 'published', revision: 'r3' });
  expect(calls).toEqual(['cal uk cal-3', 'type ["cal-new","cal-9"]']);
});
test('a calendar conflict stops before the type', async () => {
  const { api, calls } = fakeApi({ publishCalendar: async () => { throw new AccountHttpError(409, 'revision_conflict', 'stale'); } });
  const outcome = await publishDraft(api, draft, revisions, '');
  expect(outcome.kind).toBe('calendar_conflict');
  expect(calls).toEqual([]);
});
test('a type failure after calendars published records them on the draft', async () => {
  const { api } = fakeApi({ publishType: async () => { throw new AccountHttpError(422, 'invalid', 'bad', [{ path: '/x', code: 'c', message: 'm' }]); } });
  const outcome = await publishDraft(api, draft, revisions, '');
  expect(outcome.kind).toBe('failed');
  if (outcome.kind !== 'failed') return;
  expect(outcome.draft.bindings[0]).toEqual({ name: 'uk', revision: 'cal-new' });
  expect(outcome.draft.calendar_edits).toEqual({});
  expect(outcome.message).toContain('calendar revisions');
});
test('a type conflict names the latest revision', async () => {
  const { api } = fakeApi({ publishType: async () => { throw new AccountHttpError(409, 'revision_conflict', 'stale'); } });
  const outcome = await publishDraft(api, { ...draft, calendar_edits: {} }, revisions, '');
  expect(outcome).toMatchObject({ kind: 'type_conflict', latest: 'r9' });
});
test('duplicates publish without base_revision', async () => {
  let publication: any;
  const { api } = fakeApi({ publishType: async (_c, p) => { publication = p; return { product_revision: 'n1' }; } });
  await publishDraft(api, { ...draft, origin: 'duplicate', calendar_edits: {} }, revisions, '');
  expect(publication.base_revision).toBeUndefined();
});
```

- [ ] **Step 3: Run both**: `bun test src/lib/studio-assemble.test.ts src/lib/studio-publish.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement `studio-assemble.ts`**

```ts
import type { CalendarRevision, PublishedAccountType } from '../account-api';
import { asConfiguration, type Configuration } from './configuration-doc';
import { withBoundCalendars, withoutCalendars } from './configuration-calendars';
import { configurationNote } from './configuration-note';
import { joinNotes, presentationNote } from './presentation-note';
import { prune } from './presentation-doc';
import type { Draft } from './studio-drafts';

export function draftCalendars(draft: Draft, revisions: Record<string, CalendarRevision>): Record<string, unknown>[] | undefined {
  const bodies = draft.bindings.map(binding => draft.calendar_edits[binding.name]?.calendar ?? revisions[binding.revision]?.calendar);
  return bodies.every(Boolean) ? bodies as Record<string, unknown>[] : undefined;
}

export function assembleDraft(draft: Draft, revisions: Record<string, CalendarRevision>): Configuration | undefined {
  if (!draft.bindings.length) return draft.configuration;
  const bodies = draftCalendars(draft, revisions);
  return bodies && asConfiguration(withBoundCalendars(draft.configuration, bodies));
}

export function suggestedNote(draft: Draft, base: PublishedAccountType | undefined): string {
  const edited = Object.keys(draft.calendar_edits);
  const calendars = edited.length ? 'Calendars: ' + edited.join(', ') : '';
  const before = base && asConfiguration(withoutCalendars(base.configuration as Configuration, true) as Record<string, unknown>);
  return joinNotes([calendars, configurationNote(before, draft.configuration),
    presentationNote(base?.presentation ?? undefined, draft.presentation && prune(draft.presentation))]);
}
```

- [ ] **Step 5: Implement `studio-publish.ts`**

```ts
import { AccountHttpError, type AccountApi, type CalendarRevision, type Diagnostic } from '../account-api';
import { prune } from './presentation-doc';
import type { Draft } from './studio-drafts';
import { lineageOf } from './studio-drafts';
import { latestOf } from './revisions';

export type PublishOutcome =
  | { kind: 'published'; revision: string }
  | { kind: 'calendar_conflict'; name: string; draft: Draft }
  | { kind: 'type_conflict'; latest?: string; draft: Draft }
  | { kind: 'failed'; message: string; diagnostics: Diagnostic[]; draft: Draft };

const conflict = (failure: unknown) => failure instanceof AccountHttpError && failure.status === 409;

export async function publishDraft(api: AccountApi, draft: Draft, revisions: Record<string, CalendarRevision>, note: string): Promise<PublishOutcome> {
  let current = draft;
  for (const binding of draft.bindings) {
    const edit = current.calendar_edits[binding.name];
    if (!edit) continue;
    try {
      // A calendar created in this draft has no base revision yet.
      const published = await api.publishCalendar(edit.calendar, edit.base_revision || undefined);
      const { [binding.name]: _done, ...rest } = current.calendar_edits;
      current = { ...current, calendar_edits: rest,
        bindings: current.bindings.map(b => b.name === binding.name ? { name: b.name, revision: published.revision } : b) };
    } catch (failure) {
      if (conflict(failure)) return { kind: 'calendar_conflict', name: binding.name, draft: current };
      return failed(failure, current, current !== draft);
    }
  }
  try {
    const published = await api.publishType(current.configuration as Record<string, unknown>, {
      ...(current.presentation && { presentation: prune(current.presentation) as Record<string, unknown> }),
      ...(current.origin === 'edit' && current.base_revision && { base_revision: current.base_revision }),
      ...(current.bindings.length && { calendars: current.bindings.map(b => b.revision) }),
      ...(note.trim() && { note: note.trim() }),
    });
    return { kind: 'published', revision: published.product_revision };
  } catch (failure) {
    if (conflict(failure)) {
      const lineage = await api.listTypes(lineageOf(current)).catch(() => []);
      return { kind: 'type_conflict', latest: lineage.length ? latestOf(lineage).product_revision : undefined, draft: current };
    }
    return failed(failure, current, current !== draft);
  }
}

function failed(failure: unknown, draft: Draft, calendarsPublished: boolean): PublishOutcome {
  const base = failure instanceof AccountHttpError ? failure.message : String(failure);
  return { kind: 'failed', draft, diagnostics: failure instanceof AccountHttpError ? failure.diagnostics : [],
    message: calendarsPublished ? base + ' The new calendar revisions exist and are not yet used; publishing again reuses them.' : base };
}
```

Check `TypePublication.calendars` exists in `src/account-api.ts:55` (it's sent today by `account-type-editor.tsx`). If the field is named differently, use that name.

- [ ] **Step 6: Run**: `bun test src/lib`. Expected: PASS.
- [ ] **Step 7: Commit**: `git add src/lib/studio-*; git commit -m "Assemble and publish a Studio draft"`

### Task 5: Rate and schedule previews

**Files:**
- Create: `src/lib/rate-preview.ts`, `src/lib/schedule-preview.ts`
- Test: `src/lib/rate-preview.test.ts`, `src/lib/schedule-preview.test.ts`

**Interfaces:**
- Consumes: `RateTable`, `compareDecimal`, `isRealDate` (`src/lib/rate-tables.ts`); `ScheduleType`, `Adjustment` (`configuration-doc.ts`); `Holiday`, `weekendDays`, `dayOf`, `isoDay` (`calendar-days.ts`).
- Produces:

```ts
export function ratePreview(table: RateTable, balance: string, date: string): { date: string; tier: number; percent: string } | undefined;
export type PreviewCalendar = { holidays: { value: string }[]; weekends: number[] };
export function scheduleDates(schedule: ScheduleType, start: string, count: number, calendar?: PreviewCalendar): { date: string; moved: boolean }[] | undefined;
```

- [ ] **Step 1: Failing tests**

```ts
// rate-preview.test.ts
import { expect, test } from 'bun:test';
import { ratePreview } from './rate-preview';
const table = { name: 'interest', versions: [
  { date: '2026-01-01', tiers: [{ from: '0', to: '10000', percent: '1.825' }, { from: '10000', to: '1000000', percent: '3.65' }] },
  { date: '2027-01-01', tiers: [{ from: '0', to: '10000', percent: '2' }, { from: '10000', to: '1000000', percent: '3.65' }] }] };
test('picks the latest effective date on or before the date, then the tier', () => {
  expect(ratePreview(table, '25000', '2027-03-01')).toEqual({ date: '2027-01-01', tier: 2, percent: '3.65' });
  expect(ratePreview(table, '500', '2026-06-01')).toEqual({ date: '2026-01-01', tier: 1, percent: '1.825' });
  expect(ratePreview(table, '10000', '2026-06-01')?.tier).toBe(2);
});
test('nothing before the first date or for bad input', () => {
  expect(ratePreview(table, '1', '2025-12-31')).toBeUndefined();
  expect(ratePreview(table, 'abc', '2026-06-01')).toBeUndefined();
});
```

```ts
// schedule-preview.test.ts
import { expect, test } from 'bun:test';
import { scheduleDates } from './schedule-preview';
const monthly = { name: 'payout', frequency: 'Monthly', end_type: 'NoEnd', interval_expression: '1',
  start_date_expression: 'account.start_date', business_day_adjustment: 'NextWorkingDay' } as const;
const uk = { holidays: [{ value: '2027-03-15' }], weekends: [0, 6] };
test('monthly dates move past weekends and holidays', () => {
  expect(scheduleDates(monthly, '2027-01-15', 3, uk)).toEqual([
    { date: '2027-01-15', moved: false }, { date: '2027-02-15', moved: false }, { date: '2027-03-16', moved: true }]);
});
test('month end and daily', () => {
  expect(scheduleDates({ ...monthly, frequency: 'MonthEnd', business_day_adjustment: 'NoAdjustment' }, '2027-01-10', 2)?.map(d => d.date))
    .toEqual(['2027-01-31', '2027-02-28']);
  expect(scheduleDates({ ...monthly, frequency: 'Daily', interval_expression: '2', business_day_adjustment: 'NoAdjustment' }, '2027-01-01', 3)?.map(d => d.date))
    .toEqual(['2027-01-01', '2027-01-03', '2027-01-05']);
});
test('previous and closest working day', () => {
  const sat = '2027-05-15';
  expect(scheduleDates({ ...monthly, business_day_adjustment: 'PreviousWorkingDay' }, sat, 1, uk)?.[0].date).toBe('2027-05-14');
  expect(scheduleDates({ ...monthly, business_day_adjustment: 'ClosestWorkingDay' }, '2027-05-16', 1, uk)?.[0].date).toBe('2027-05-17');
});
test('a computed interval has no preview', () => {
  expect(scheduleDates({ ...monthly, interval_expression: 'account.term' }, '2027-01-01', 3)).toBeUndefined();
});
```

Before you write the expectations above, check how the engine treats a monthly schedule starting on the 31st and `NextWorkingDayThisMonthOrPrevious` (`grep -rn "NextWorkingDayThisMonthOrPrevious" engine ~/.cargo/registry/src/*/transaction-rules-0.3*/src | head`). Mirror its rule: day clamped to month length, and next working day unless that leaves the month, in which case the previous one. Add one test for each.

- [ ] **Step 2: Run**: `bun test src/lib/rate-preview.test.ts src/lib/schedule-preview.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**

```ts
// rate-preview.ts
import { compareDecimal, isRealDate, type RateTable } from './rate-tables';
const isNumber = (t: string) => /^-?\d+(\.\d+)?$/.test(t);
export function ratePreview(table: RateTable, balance: string, date: string) {
  if (!isNumber(balance) || !isRealDate(date)) return undefined;
  const version = table.versions.filter(v => isRealDate(v.date) && v.date <= date).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!version) return undefined;
  const index = version.tiers.findIndex(t => isNumber(t.from) && isNumber(t.to)
    && compareDecimal(t.from, balance) <= 0 && compareDecimal(balance, t.to) < 0);
  return index < 0 ? undefined : { date: version.date, tier: index + 1, percent: version.tiers[index].percent };
}
```

```ts
// schedule-preview.ts
import type { ScheduleType } from './configuration-doc';
import { dayOf, isoDay } from './calendar-days';
export type PreviewCalendar = { holidays: { value: string }[]; weekends: number[] };
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const monthDay = (year: number, month: number, day: number) => new Date(year, month, Math.min(day, new Date(year, month + 1, 0).getDate()));

export function scheduleDates(s: ScheduleType, start: string, count: number, calendar?: PreviewCalendar) {
  const interval = Number(s.interval_expression.trim());
  if (!Number.isInteger(interval) || interval < 1) return undefined;
  const first = dayOf(start);
  const raw: Date[] = [];
  for (let i = 0; raw.length < count; i++) {
    if (s.frequency === 'Daily') raw.push(addDays(first, i * interval));
    else if (s.frequency === 'MonthEnd') raw.push(new Date(first.getFullYear(), first.getMonth() + i * interval + 1, 0));
    else raw.push(monthDay(first.getFullYear(), first.getMonth() + i * interval, first.getDate()));
  }
  const closed = (d: Date) => !!calendar && (calendar.weekends.includes(d.getDay()) || calendar.holidays.some(h => h.value === isoDay(d)));
  const step = (d: Date, n: number) => { let x = d; while (closed(x)) x = addDays(x, n); return x; };
  return raw.map(date => {
    let adjusted = date;
    switch (s.business_day_adjustment ?? 'NoAdjustment') {
      case 'NextWorkingDay': adjusted = step(date, 1); break;
      case 'PreviousWorkingDay': adjusted = step(date, -1); break;
      case 'ClosestWorkingDay': {
        const next = step(date, 1), previous = step(date, -1);
        adjusted = next.getTime() - date.getTime() <= date.getTime() - previous.getTime() ? next : previous; break;
      }
      case 'NextWorkingDayThisMonthOrPrevious': {
        const next = step(date, 1); adjusted = next.getMonth() === date.getMonth() ? next : step(date, -1); break;
      }
    }
    return { date: isoDay(adjusted), moved: isoDay(adjusted) !== isoDay(date) };
  });
}
```

If the engine breaks ties in `ClosestWorkingDay` the other way, flip `<=` to `<` and say so in the test name.

- [ ] **Step 4: Run**: `bun test src/lib`. Expected: PASS.
- [ ] **Step 5: Commit**: `git commit -am "Preview rates and schedule dates in Studio"` (add the new files first).

### Task 6: Route diagnostics to sections

**Files:**
- Create: `src/lib/studio-diagnostics.ts`
- Test: `src/lib/studio-diagnostics.test.ts`

**Interfaces:**
- Consumes: `Diagnostic`.
- Produces:

```ts
export type SectionId = 'overview' | 'rates' | 'schedules' | 'rules' | 'instalment' | 'opening' | 'screen' | 'json';
export const SECTIONS: { id: SectionId; label: string }[];
export function sectionOf(pointer: string): SectionId;  // 'json' when nothing else claims it
export function countBySection(diagnostics: Diagnostic[]): Partial<Record<SectionId, number>>;
```

- [ ] **Step 1: Failing test**

```ts
import { expect, test } from 'bun:test';
import { countBySection, sectionOf } from './studio-diagnostics';
test.each([
  ['/configuration/positions/0', 'overview'], ['/configuration/name', 'overview'], ['/configuration/version', 'overview'],
  ['/configuration/rates/0/tiers/2026-01-01/1/to', 'rates'], ['/configuration/schedule_types/0/frequency', 'schedules'],
  ['/configuration/calendars/0', 'schedules'], ['/calendars/0', 'schedules'], ['/configuration/transaction_types/1', 'rules'],
  ['/configuration/scheduled_transactions/0/amount_expression', 'rules'], ['/configuration/triggered_transactions/0', 'rules'],
  ['/configuration/instalment/schedule', 'instalment'], ['/configuration/constraints/0', 'instalment'],
  ['/presentation/opening/fields/0', 'opening'], ['/presentation/positions/balance/label', 'overview'],
  ['/presentation/transaction_types/deposit/label', 'rules'], ['/presentation/overview/featured_positions', 'screen'],
  ['/presentation/actions/2', 'screen'], ['/presentation/ledger/columns', 'screen'], ['/presentation/schedule', 'screen'],
  ['/presentation/account_type/label', 'overview'], ['/somewhere', 'json'],
])('%s → %s', (pointer, section) => expect(sectionOf(pointer)).toBe(section));
test('counts', () => expect(countBySection([{ path: '/configuration/rates/0', code: 'c', message: 'm' },
  { path: '/configuration/rates/1', code: 'c', message: 'm' }])).toEqual({ rates: 2 }));
```

Check how `describeType` reports configuration pointers today. Some may be bare (`/rates/0`) rather than prefixed (`/configuration/rates/0`): run `grep -n "path" src/lib/configuration-diagnostics.ts | head` and the existing tests. Accept both forms by stripping a leading `/configuration` before matching, and add bare-form cases to the table.

- [ ] **Step 2: Run** and expect FAIL. **Step 3: Implement**

```ts
import type { Diagnostic } from '../account-api';
export type SectionId = 'overview' | 'rates' | 'schedules' | 'rules' | 'instalment' | 'opening' | 'screen' | 'json';
export const SECTIONS: { id: SectionId; label: string }[] = [
  { id: 'overview', label: 'Overview' }, { id: 'rates', label: 'Rates' }, { id: 'schedules', label: 'Schedules & calendars' },
  { id: 'rules', label: 'Transactions & rules' }, { id: 'instalment', label: 'Instalment & constraints' },
  { id: 'opening', label: 'Opening form' }, { id: 'screen', label: 'Account screen' }, { id: 'json', label: 'JSON' },
];
const configuration: [RegExp, SectionId][] = [
  [/^\/(name|positions|properties|dates|version|compatible_versions|max_back_value_days|replay_minimums)\b/, 'overview'],
  [/^\/rates\b/, 'rates'], [/^\/(schedule_types|calendars)\b/, 'schedules'],
  [/^\/(transaction_types|scheduled_transactions|triggered_transactions)\b/, 'rules'], [/^\/(instalment|constraints)\b/, 'instalment'],
];
const presentation: [RegExp, SectionId][] = [
  [/^\/(account_type|positions|properties|dates)\b/, 'overview'], [/^\/transaction_types\b/, 'rules'],
  [/^\/opening\b/, 'opening'], [/^\/(overview|actions|ledger|schedule)\b/, 'screen'],
];
export function sectionOf(pointer: string): SectionId {
  if (pointer.startsWith('/calendars')) return 'schedules';
  const [rules, rest] = pointer.startsWith('/presentation') ? [presentation, pointer.slice(13)]
    : [configuration, pointer.startsWith('/configuration') ? pointer.slice(14) : pointer];
  return rules.find(([pattern]) => pattern.test(rest))?.[1] ?? 'json';
}
export function countBySection(diagnostics: Diagnostic[]) {
  const counts: Partial<Record<SectionId, number>> = {};
  for (const d of diagnostics) { const s = sectionOf(d.path); counts[s] = (counts[s] ?? 0) + 1; }
  return counts;
}
```

- [ ] **Step 4: Run**: `bun test src/lib`. Expected: PASS. **Step 5: Commit**: `git commit -m "Route Studio diagnostics to sections"`

### Task 7: Studio routes

**Files:**
- Create: `src/components/studio/studio-routes.ts`, `src/components/studio/studio-routes.test.ts`
- Modify: `src/main.tsx:30-41` (page table), `:60-88` (Studio parsing), `:96` (`studioTypePages`), and the page switch that renders Studio components
- Delete later (Task 23): `src/components/studio/studio-paths.ts`. Until then re-export the new builders from it so old imports compile.

**Interfaces:**
- Produces:

```ts
export type StudioRoute =
  | { page: 'catalog' }
  | { page: 'revision'; revision: string; section: SectionId }
  | { page: 'draft'; draft: string; section: SectionId }
  | { page: 'draft-compare'; draft: string; against?: string }
  | { page: 'compare'; left: string; right: string }
  | { page: 'calendars' } | { page: 'calendar'; revision: string }
  | { page: 'legacy-edit'; revision: string; section: SectionId }   // old /edit and /rates: create or open the edit draft, then replace
  | { page: 'legacy-new' };
export function parseStudioRoute(path: string, query: URLSearchParams): StudioRoute | undefined; // undefined: not a Studio path
export const studioPaths: {
  catalog: string; calendars: string;
  revision(revision: string, section?: SectionId): string; draft(id: string, section?: SectionId): string;
  draftCompare(id: string, against?: string): string; compare(left: string, right: string): string; calendar(revision: string): string;
};
```

- [ ] **Step 1: Failing tests**

```ts
import { expect, test } from 'bun:test';
import { parseStudioRoute, studioPaths } from './studio-routes';
const parse = (hash: string) => { const [p, q = ''] = hash.replace(/^#\//, '').split('?'); return parseStudioRoute(p, new URLSearchParams(q)); };
test.each([
  ['#/studio/account-types', { page: 'catalog' }],
  ['#/studio/account-types/tiered-savings-v2', { page: 'revision', revision: 'tiered-savings-v2', section: 'overview' }],
  ['#/studio/account-types/tiered-savings-v2/rates', { page: 'legacy-edit', revision: 'tiered-savings-v2', section: 'rates' }],
  ['#/studio/account-types/tiered-savings-v2/edit', { page: 'legacy-edit', revision: 'tiered-savings-v2', section: 'overview' }],
  ['#/studio/account-types/new', { page: 'legacy-new' }],
  ['#/studio/account-types/r1/schedules', { page: 'revision', revision: 'r1', section: 'schedules' }],
  ['#/studio/drafts/abc', { page: 'draft', draft: 'abc', section: 'overview' }],
  ['#/studio/drafts/abc/rules', { page: 'draft', draft: 'abc', section: 'rules' }],
  ['#/studio/drafts/abc/compare?against=r1', { page: 'draft-compare', draft: 'abc', against: 'r1' }],
  ['#/studio/compare?left=a&right=b', { page: 'compare', left: 'a', right: 'b' }],
  ['#/studio/compare?left=a', { page: 'catalog' }],
  ['#/studio/calendars', { page: 'calendars' }], ['#/studio/calendars/c%201', { page: 'calendar', revision: 'c 1' }],
  ['#/studio/account-types/%E0%A4%A', { page: 'catalog' }],
  ['#/accounts', undefined],
])('%s', (hash, route) => expect(parse(hash)).toEqual(route as any));
test('builders round-trip', () => {
  expect(parse(studioPaths.revision('a/b', 'rates'))).toEqual({ page: 'revision', revision: 'a/b', section: 'rates' });
  expect(parse(studioPaths.draftCompare('d', 'r 1'))).toEqual({ page: 'draft-compare', draft: 'd', against: 'r 1' });
});
```

- [ ] **Step 2: Run**, expect FAIL. **Step 3: Implement**

```ts
import { SECTIONS, type SectionId } from '../../lib/studio-diagnostics';
const isSection = (s: string | undefined): s is SectionId => !!s && SECTIONS.some(x => x.id === s);
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return undefined; } };
export function parseStudioRoute(path: string, query: URLSearchParams): StudioRoute | undefined {
  const parts = path.replace(/\/$/, '').split('/');
  if (parts[0] !== 'studio') return undefined;
  if (parts[1] === 'account-types') {
    if (parts.length === 2) return { page: 'catalog' };
    if (parts[2] === 'new') return parts.length === 3 ? { page: 'legacy-new' } : { page: 'catalog' };
    const revision = decode(parts[2]);
    if (!revision || parts.length > 4) return { page: 'catalog' };
    if (parts[3] === 'edit') return { page: 'legacy-edit', revision, section: 'overview' };
    if (parts[3] === 'rates') return { page: 'legacy-edit', revision, section: 'rates' };
    return { page: 'revision', revision, section: isSection(parts[3]) ? parts[3] : 'overview' };
  }
  if (parts[1] === 'drafts' && parts[2]) {
    const draft = decode(parts[2]);
    if (!draft) return { page: 'catalog' };
    if (parts[3] === 'compare') return { page: 'draft-compare', draft, ...(query.get('against') && { against: query.get('against')! }) };
    return { page: 'draft', draft, section: isSection(parts[3]) ? parts[3] : 'overview' };
  }
  if (parts[1] === 'compare') {
    const left = query.get('left'), right = query.get('right');
    return left && right ? { page: 'compare', left, right } : { page: 'catalog' };
  }
  if (parts[1] === 'calendars') {
    if (parts.length === 2) return { page: 'calendars' };
    const revision = decode(parts[2]);
    return revision ? { page: 'calendar', revision } : { page: 'calendars' };
  }
  return { page: 'catalog' };
}
const enc = encodeURIComponent;
export const studioPaths = {
  catalog: '#/studio/account-types', calendars: '#/studio/calendars',
  revision: (r: string, s?: SectionId) => '#/studio/account-types/' + enc(r) + (s && s !== 'overview' ? '/' + s : ''),
  draft: (id: string, s?: SectionId) => '#/studio/drafts/' + enc(id) + (s && s !== 'overview' ? '/' + s : ''),
  draftCompare: (id: string, against?: string) => '#/studio/drafts/' + enc(id) + '/compare' + (against ? '?against=' + enc(against) : ''),
  compare: (l: string, r: string) => '#/studio/compare?left=' + enc(l) + '&right=' + enc(r),
  calendar: (r: string) => '#/studio/calendars/' + enc(r),
};
```

- [ ] **Step 4: Wire `main.tsx`.** Replace the Studio branches of `currentRoute` with `const studio = parseStudioRoute(path, query); if (studio) return { page: 'studio', studio };`. Extend `Route` with `studio?: StudioRoute`. Render `<StudioPage route={route.studio!} api={browserAccountApi} />` (created in Task 9; until then render the old components for the old page names, so this task compiles and every existing e2e still passes). The sidebar's "Account Types" item is current for every Studio route except `calendars` and `calendar`. Keep the main.tsx diff to these lines; the live plan also edits main.tsx (the account list).
- [ ] **Step 5: Run**: `bun test src && bun run build && bunx playwright test --project chromium e2e/studio.spec.ts`. Expected: PASS (old screens still render).
- [ ] **Step 6: Commit**: `git commit -m "Parse Studio routes in one place"`

### Task 8: Studio primitives

**Files:**
- Create: `src/components/studio/ui/section-card.tsx`, `editable-table.tsx`, `inline-name.tsx`, `side-panel.tsx`, `sticky-action-bar.tsx`, `studio-nav.tsx`, `problem-popover.tsx`, `diagnostic-badge.tsx`, `index.ts`
- Create: `src/components/studio/studio.css`; Modify: `src/styles.css` (one `@import './components/studio/studio.css';` line)
- Test: `e2e/studio-primitives.spec.ts` (temporary, rendered on a dev-only route `#/studio/_primitives` guarded by `import.meta.env.DEV || import.meta.env.MODE === 'e2e'`; deleted in Task 23)

**Interfaces:**
- Produces:

```tsx
export function SectionCard(p: { title: string; summary?: ReactNode; actions?: ReactNode; empty?: ReactNode; tour?: string; children?: ReactNode }): JSX.Element;
export type Column<Row> = { key: string; header: string; width: string; cell: (row: Row, index: number) => ReactNode; numeric?: boolean };
export function EditableTable<Row>(p: { label: string; columns: Column<Row>[]; rows: Row[]; rowKey: (row: Row, i: number) => string;
  rowTour?: (row: Row) => string; onAdd?: () => void; addLabel?: string; rowMenu?: (row: Row, i: number) => MenuItem[]; readOnly?: boolean; empty?: ReactNode }): JSX.Element;
export type MenuItem = { label: string; onSelect: () => void; disabled?: boolean; reason?: string };
export function TextCell(p: { label: string; value: string; onCommit: (v: string) => void; pointer?: string; mono?: boolean; readOnly?: boolean; tour?: string; inputMode?: 'decimal' | 'numeric' }): JSX.Element;
export function InlineName(p: { label: string; value: string; onRename: (to: string) => string | undefined /* problem */; readOnly?: boolean; tour?: string }): JSX.Element;
export function SidePanel(p: { title: string; open: boolean; onClose: () => void; children: ReactNode }): JSX.Element | null;
export function StickyActionBar(p: { children: ReactNode; status: ReactNode }): JSX.Element;
export function StudioNav(p: { current: SectionId; href: (s: SectionId) => string; counts: Partial<Record<SectionId, number>> }): JSX.Element;
export function ProblemPopover(p: { diagnostics: Diagnostic[]; href: (s: SectionId) => string }): JSX.Element;
export function DiagnosticBadge(p: { pointer: string; deep?: boolean }): JSX.Element | null;  // reads DiagnosticsContext
export const DiagnosticsContext: React.Context<Diagnostic[]>;
```

- [ ] **Step 1: Failing e2e for the primitives' behaviour**

```ts
import { expect, test } from './fixtures';
test('editable cells commit on Enter and blur, never submit, and arrows move between cells', async ({ page }) => {
  await page.goto('#/studio/_primitives');
  const table = page.getByRole('table', { name: 'Demo rows' });
  const first = table.getByLabel('Label, row 1');
  await first.fill('Changed');
  await first.press('Enter');
  await expect(page.getByTestId('committed')).toHaveText('Changed');
  await expect(page.getByTestId('submitted')).toHaveText('0');
  await first.press('ArrowDown');
  await expect(table.getByLabel('Label, row 2')).toBeFocused();
});
test('a row menu item that is disabled says why', async ({ page }) => {
  await page.goto('#/studio/_primitives');
  await page.getByRole('button', { name: 'More for row 1' }).click();
  await expect(page.getByRole('menuitem', { name: /Delete/ })).toBeDisabled();
  await expect(page.getByText('Used by rule Daily interest')).toBeVisible();
});
test('inline rename shows a problem and keeps the old name', async ({ page }) => {
  await page.goto('#/studio/_primitives');
  await page.getByRole('button', { name: 'Rename balance' }).click();
  await page.getByLabel('New name for balance').fill('Bad Name');
  await page.getByLabel('New name for balance').press('Enter');
  await expect(page.getByText('Use lower-case letters')).toBeVisible();
  await expect(page.getByTestId('name')).toHaveText('balance');
});
test('the side panel closes with Escape and returns focus', async ({ page }) => {
  await page.goto('#/studio/_primitives');
  const opener = page.getByRole('button', { name: 'Open panel' });
  await opener.click();
  await expect(page.getByRole('complementary', { name: 'Demo panel' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
});
```

The `_primitives` page (`src/components/studio/ui/primitives-demo.tsx`) renders one `EditableTable` with two rows, a `TextCell` per row, a row menu with a disabled Delete (`reason: 'Used by rule Daily interest'`), an `InlineName` whose `onRename` returns `'Use lower-case letters, digits and underscores, starting with a letter.'` for anything failing `/^[a-z][a-z0-9_]*$/`, a `SidePanel`, and `data-testid` outputs `committed`, `submitted` (a counter on the wrapping `<form onSubmit>`) and `name`.

- [ ] **Step 2: Run**: `bunx playwright test --project chromium e2e/studio-primitives.spec.ts`. Expected: FAIL (route missing).
- [ ] **Step 3: Implement the primitives.** Key code:

```tsx
// editable-table.tsx
export function EditableTable<Row>({ label, columns, rows, rowKey, rowTour, onAdd, addLabel = 'Add', rowMenu, readOnly, empty }: …) {
  const onKeyDown = (event: KeyboardEvent<HTMLTableSectionElement>) => {
    const input = event.target as HTMLElement;
    if (!(input instanceof HTMLInputElement || input instanceof HTMLSelectElement)) return;
    if (event.key === 'Enter') { event.preventDefault(); input.blur(); input.focus(); return; }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (input instanceof HTMLSelectElement) return;
    const cell = input.closest('td'), row = cell?.parentElement as HTMLTableRowElement | null;
    const target = (event.key === 'ArrowDown' ? row?.nextElementSibling : row?.previousElementSibling) as HTMLTableRowElement | null;
    const next = target?.cells[cell!.cellIndex]?.querySelector<HTMLElement>('input, select');
    if (next) { event.preventDefault(); next.focus(); }
  };
  if (!rows.length && empty) return <div className="studio-empty">{empty}{onAdd && !readOnly && <Button type="button" variant="outline" onClick={onAdd}><Plus />{addLabel}</Button>}</div>;
  return <div className="table-scroll"><table className="studio-table" aria-label={label}>
    <thead><tr>{columns.map(c => <th key={c.key} scope="col" style={{ width: c.width }} className={c.numeric ? 'numeric' : undefined}>{c.header}</th>)}
      {rowMenu && !readOnly && <th scope="col" style={{ width: '48px' }}><span className="sr-only">Actions</span></th>}</tr></thead>
    <tbody onKeyDown={onKeyDown}>{rows.map((row, i) => <tr key={rowKey(row, i)} data-tour={rowTour?.(row)}>
      {columns.map(c => <td key={c.key} className={c.numeric ? 'numeric' : undefined}>{c.cell(row, i)}</td>)}
      {rowMenu && !readOnly && <td><RowMenu label={'More for row ' + (i + 1)} items={rowMenu(row, i)} /></td>}
    </tr>)}</tbody>
  </table>{onAdd && !readOnly && <div className="studio-table-add"><Button type="button" variant="outline" onClick={onAdd}><Plus />{addLabel}</Button></div>}</div>;
}
```

`TextCell` keeps a local value and calls `onCommit` on blur and on Enter (via the table's keydown blur). It shows `<DiagnosticBadge pointer={pointer} />` under the input, and renders as plain text when `readOnly`. `RowMenu` uses Radix `DropdownMenu` from `radix-ui`, and renders a disabled item's `reason` as a muted second line. `SidePanel` is an `<aside aria-label={title}>` on wide screens and a Radix `Dialog` sheet under 900px (`matchMedia`). It closes on Escape and restores focus to the element that opened it. `StickyActionBar` is `<div className="studio-bar" role="region" aria-label="Draft actions">`. `StudioNav` renders `<nav aria-label="Draft sections">` with links `data-tour={'studio:nav:' + id}`, `aria-current="page"` and a count badge. Under 900px it is a `<select aria-label="Section">` that sets `location.hash`.

`studio.css` (use tokens only):

```css
.studio-layout { display: grid; grid-template-columns: 232px minmax(0, 1fr); gap: 0 24px; align-items: start; }
.studio-nav a { display: flex; justify-content: space-between; align-items: center; min-height: 38px; padding: 8px 10px; border-radius: 7px; color: #35516a; font-weight: 600; }
.studio-nav a[aria-current="page"] { background: var(--active); color: #124d74; box-shadow: inset 2px 0 var(--primary); }
.studio-count { min-width: 20px; height: 20px; border-radius: 99px; background: #f6dede; color: var(--color-destructive); font-size: 11px; font-weight: 700; display: grid; place-items: center; }
.studio-card { background: #fff; border: 1px solid var(--line); border-radius: 10px; margin-bottom: 14px; }
.studio-card > header { display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; align-items: center; padding: 12px 16px; border-bottom: 1px solid var(--line); }
.studio-card > header p { margin: 2px 0 0; color: var(--muted); font-size: 12px; }
.studio-table { width: 100%; border-collapse: separate; border-spacing: 0; }
.studio-table th { color: var(--muted); font-size: 12px; font-weight: 600; text-align: left; background: var(--surface); border-bottom: 1px solid var(--line); padding: 7px 10px; }
.studio-table td { padding: 4px 6px; border-bottom: 1px solid #e1e9f1; vertical-align: top; }
.studio-table input, .studio-table select { border-color: transparent; background: transparent; min-height: 32px; }
.studio-table input:hover, .studio-table select:hover { border-color: var(--line); }
.studio-table input:focus { border-color: var(--color-ring); background: #fff; }
.studio-bar { position: sticky; bottom: 0; z-index: 5; display: flex; flex-wrap: wrap; gap: 10px; justify-content: space-between; align-items: center; padding: 10px clamp(16px, 4vw, 32px); background: #fff; border-top: 1px solid var(--line); box-shadow: 0 -4px 14px #17304a14; }
.studio-split { display: flex; flex-wrap: wrap; gap: 14px; align-items: flex-start; }
.studio-split > * { flex: 1 1 380px; min-width: 0; }
.studio-empty { padding: 18px 16px; color: var(--muted); display: grid; gap: 10px; justify-items: start; }
@media (max-width: 900px) { .studio-layout { grid-template-columns: minmax(0, 1fr); } }
```

- [ ] **Step 4: Run**: the primitives spec. Expected: PASS. Also `bunx playwright test --project webkit e2e/studio-primitives.spec.ts`.
- [ ] **Step 5: Commit**: `git commit -m "Add Studio table, card, panel and bar primitives"`

### Task 9: Draft hook, workspace shell and Overview

**Files:**
- Move: `src/components/studio/use-describe.ts`, `use-vocabulary.ts` → `src/components/studio/hooks/` (update imports)
- Create: `src/components/studio/hooks/use-draft.ts`, `src/components/studio/hooks/use-calendar-revisions.ts`, `src/components/studio/drafts-context.ts`
- Create: `src/components/studio/workspace.tsx`, `src/components/studio/studio-page.tsx`, `src/components/studio/sections/overview.tsx`, `src/components/studio/sections/types.ts`
- Modify: `src/main.tsx` (render `StudioPage` for `draft` routes and `legacy-*` routes)
- Test: `e2e/studio-workspace.spec.ts`

**Interfaces:**
- Consumes: Tasks 3–8.
- Produces:

```ts
// drafts-context.ts: one store per tab
export const draftStore: DraftStore = createDraftStore(localStorage);
// hooks/use-draft.ts
export interface DraftState {
  draft?: Draft; missing: boolean; base?: PublishedAccountType; baseMissing: boolean;
  calendars: Record<string, CalendarRevision>; assembled?: Configuration;
  validation: { state: 'idle' | 'running' | 'valid' | 'invalid' | 'unreachable'; diagnostics: Diagnostic[]; display?: AccountTypeDisplay; names?: EngineNames };
  saved: boolean;
  update(change: (draft: Draft) => Draft): void;    // autosave after 300 ms, flush on pagehide
  validateNow(): Promise<void>;
  replace(next: Draft): void;                       // immediate save, e.g. after publish failure
}
export function useDraft(api: AccountApi, id: string): DraftState;
// sections/types.ts
export interface SectionProps {
  configuration: Configuration; presentation: Presentation | undefined; names: EngineNames | undefined;
  readOnly: boolean; api: AccountApi;
  edit(change: (c: Configuration, p: Presentation | undefined) => { configuration: Configuration; presentation?: Presentation }): void;
  draft?: Draft; updateDraft?: (change: (d: Draft) => Draft) => void; calendars: Record<string, CalendarRevision>;
}
export function Workspace(p: { api: AccountApi; mode: { kind: 'draft'; id: string } | { kind: 'revision'; revision: string }; section: SectionId }): JSX.Element;
export function StudioPage(p: { route: StudioRoute; api: AccountApi }): JSX.Element;
```

- [ ] **Step 1: Failing e2e**

```ts
import { expect, resetWorkspace, test } from './fixtures';
test.beforeEach(({ page }) => resetWorkspace(page));
test('the legacy edit route opens a draft that survives reload', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await expect(page).toHaveURL(/#\/studio\/drafts\/[0-9a-f]+$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tiered savings');
  await expect(page.getByText('Draft of revision 1')).toBeVisible();
  const positions = page.getByRole('table', { name: 'Positions' });
  await positions.getByLabel('Label of balance').fill('Main balance');
  await positions.getByLabel('Label of balance').press('Enter');
  await expect(page.getByRole('region', { name: 'Draft actions' })).toContainText('Saved');
  await page.reload();
  await expect(positions.getByLabel('Label of balance')).toHaveValue('Main balance');
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await expect(positions.getByLabel('Label of balance')).toHaveValue('Main balance'); // same edit draft reopened
});
test('validation counts problems per section', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await page.getByRole('button', { name: 'Rename balance' }).click();
  await page.getByLabel('New name for balance').fill('balance2');
  await page.getByLabel('New name for balance').press('Enter');
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByRole('region', { name: 'Draft actions' })).toContainText(/Valid|problem/);
});
test('renaming a position that rules use is offered, and delete is disabled with a reason', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await page.getByRole('button', { name: 'More for row 1' }).click();
  await expect(page.getByRole('menuitem', { name: /Delete/ })).toBeDisabled();
});
```

Use the seeded revision's actual number in "Draft of revision N" (`grep -n "tiered-savings-v2" engine/src/seed.rs` and the catalog); in the existing e2e it is revision 1.

- [ ] **Step 2: Run** and expect FAIL.
- [ ] **Step 3: Implement `use-draft.ts`.**

```ts
export function useDraft(api: AccountApi, id: string): DraftState {
  const [draft, setDraft] = useState(() => draftStore.get(id));
  const [base, setBase] = useState<PublishedAccountType>(); const [baseMissing, setBaseMissing] = useState(false);
  const calendars = useCalendarRevisions(api, draft?.bindings.map(b => b.revision) ?? []);
  const [saved, setSaved] = useState(true);
  const pending = useRef<Draft>();
  const flush = useCallback(() => { if (pending.current) { draftStore.save(pending.current); pending.current = undefined; setSaved(true); } }, []);
  useEffect(() => { const timer = setTimeout(flush, 300); return () => clearTimeout(timer); }, [draft, flush]);
  useEffect(() => { addEventListener('pagehide', flush); return () => { flush(); removeEventListener('pagehide', flush); }; }, [flush]);
  useEffect(() => {
    if (!draft?.base_revision) return;
    let active = true;
    api.getType(draft.base_revision).then(found => active && setBase(found))
      .catch(failure => active && failure instanceof AccountHttpError && failure.status === 404 && setBaseMissing(true));
    return () => { active = false; };
  }, [api, draft?.base_revision]);
  const assembled = useMemo(() => draft && assembleDraft(draft, calendars), [draft, calendars]);
  const validation = useValidation(api, assembled, draft?.presentation);   // 800 ms debounce, see below
  const update = useCallback((change: (d: Draft) => Draft) => setDraft(current => {
    if (!current) return current; const next = change(current); pending.current = next; setSaved(false); return next;
  }), []);
  const replace = useCallback((next: Draft) => { setDraft(draftStore.save(next)); setSaved(true); }, []);
  return { draft, missing: !draft, base, baseMissing, calendars, assembled, validation: validation.state,
    validateNow: validation.now, saved, update, replace };
}
```

`useValidation` wraps the moved `useDescribe` with `delay = 800`. It maps its result to `{state, diagnostics, display, names}`: `pending` → `running`, a `failure` that is a network or worker error → `unreachable`, diagnostics present → `invalid`, otherwise `valid`. `now()` calls `api.describeType` immediately and updates the same state. `useCalendarRevisions` fetches each id with `api.getCalendar` once and caches the results in a module-level `Map`.

- [ ] **Step 4: Implement `workspace.tsx`.** Layout is header (breadcrumb, `h1` label, chip *Draft of revision N* / *New Account Type* / *Copy of X* / *Revision N*, lineage in mono), then `.studio-layout` with `StudioNav` and the section, then `StickyActionBar` in draft mode only. Bar status: `Saved`/`Saving…`, then `Valid`, `Checking…`, `N problems` (a `ProblemPopover` trigger with `data-tour="studio:draft-state"`) or `Couldn't validate` with Retry. Bar actions: Discard draft (`studio:discard`, `confirm()` then `draftStore.remove` and go to the catalog), Validate (`studio:validate`, `validateNow` and open the popover), Compare (`studio:compare`, link to `studioPaths.draftCompare(id)`; disabled for `new` drafts with title "Publish once to compare"), Publish… (`studio:publish`, opens Task 18's dialog). When the base is not the latest, a warning chip says "Revision N is now the latest" and links to compare.

Sections render from a map `{ overview: OverviewSection, rates: RatesSection, … }`. Sections that are not built yet render `<SectionCard title="Coming next" />`; each later task replaces one entry. The `edit` callback wraps `update` so a section's `(c, p) => …` change sets `draft.configuration` and `draft.presentation`. Wrap the body in `<DiagnosticsContext.Provider value={validation.diagnostics}>`.

`StudioPage` switches on `route.page`. For `legacy-edit` it loads the revision, finds or creates the edit draft (`draftStore.editDraftFor(revision.lineage) ?? draftStore.save({ ...editDraft(revision), updated_at: '' })`), then `location.replace(studioPaths.draft(id, section))`. If the revision is not the latest, it creates the draft from the latest and says so with a notice after landing (`?from=` is not needed; the chip shows the base number). For `legacy-new` it creates `blankDraft()` the same way. An unknown draft id shows "This draft is not in this browser" and a link to the catalog.

- [ ] **Step 5: Implement `sections/overview.tsx`.** It has an identity card (Name is a `TextCell`, read-only for `edit` drafts; Label is `setAccountType(p, {label})`; Description; Version; Compatible versions as comma-separated integers; Max back-value days, all through `setSettings`). Then three `EditableTable`s:
  - **Positions:** Name (`InlineName`, rename via `rename(c, p, 'position', from, to)` from `lib/configuration-rename`), Label (`setLabel(p, 'positions', name, {label})`), Unit (select from the `Unit` enum in `src/generated`), Replay minimum (`setReplayMinimum`), and a row menu with Delete (`removeName`), disabled with the reason "Used by …" when `usesOf(c, 'position', name)` is non-empty.
  - **Properties** and **Dates:** the same shape without replay minimum.

  Add `usesOf` to `src/lib/configuration-rename.ts` (with tests in its test file). It returns the rule and schedule names whose expressions mention the name, using the same tokeniser `renameInExpression` uses. Every input has an `aria-label` like `Label of balance`. Each row carries `data-tour="position:<name>"` (`property:`, `date:`).
- [ ] **Step 6: Run**: `bun test src && bunx playwright test --project chromium e2e/studio-workspace.spec.ts`. Expected: PASS.
- [ ] **Step 7: Commit**: `git commit -m "Open Studio drafts in a workspace with an Overview section"`

### Task 10: Catalog and Duplicate

**Files:**
- Create: `src/components/studio/catalog.tsx`, `src/components/studio/duplicate-dialog.tsx`
- Modify: `studio-page.tsx` (`catalog` route)
- Test: `e2e/studio-catalog.spec.ts`

**Interfaces:**
- Consumes: `draftStore`, `duplicateDraft`, `duplicateNameProblem`, `latestByLineage`, `collidingLineages`, `api.listTypes`, `api.listAccounts`.
- Produces: `Catalog({ api })`, `DuplicateDialog({ revision, lineages, onDone(id) })`.

- [ ] **Step 1: Failing e2e**

```ts
test('drafts are listed above the published types', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await page.goto('#/studio/account-types');
  const drafts = page.getByRole('region', { name: 'Drafts in this browser' });
  await expect(drafts.getByRole('link', { name: /Tiered savings/ })).toBeVisible();
  const row = page.getByRole('row', { name: /Tiered savings/ });
  await expect(row.getByRole('link', { name: 'Continue draft' })).toBeVisible();
});
test('duplicate asks for a new lineage name and opens the copy', async ({ page }) => {
  await page.goto('#/studio/account-types');
  await page.locator('[data-tour="studio:duplicate:tiered_savings"]').click();
  const dialog = page.getByRole('dialog', { name: 'Duplicate Tiered savings' });
  await dialog.getByLabel('Name').fill('tiered_savings');
  await dialog.getByRole('button', { name: 'Duplicate' }).click();
  await expect(dialog.getByText('already exists')).toBeVisible();
  await dialog.getByLabel('Name').fill('bonus_saver');
  await dialog.getByLabel('Label').fill('Bonus Saver');
  await dialog.getByRole('button', { name: 'Duplicate' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bonus Saver');
  await expect(page.getByText('Copy of Tiered savings revision 1')).toBeVisible();
});
test('New Account Type opens a blank draft', async ({ page }) => {
  await page.goto('#/studio/account-types');
  await page.getByRole('link', { name: 'New Account Type' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('New Account Type');
});
```

Use the lineage the seeded savings type actually has (`tiered_savings` or similar). Check it in the existing catalog page before writing the test.

- [ ] **Step 2: Run**, expect FAIL. **Step 3: Implement.** The catalog follows the prototype's Main screen: a `PageTitle` with **New Account Type** (`data-tour="studio:new"`, a link to `#/studio/account-types/new`). Then a "Drafts in this browser" region, shown only when there are drafts, with a card per draft showing label, origin line, relative time and a status chip from the last stored validation. Then a "Published" table (Account Type with lineage under it; Latest; Accounts; Modes from `display.opening.modes` labelled Live/Forecast; Actions). Actions are **Edit** (or **Continue draft** when an edit draft exists; `data-tour="studio:edit:<lineage>"`) and **Duplicate** (`data-tour="studio:duplicate:<lineage>"`). If `draftStore.dropped > 0`, show a one-time `Notice`: "N unreadable drafts were removed." The dialog is a Radix `Dialog` titled "Duplicate <label>". Name (`data-tour="studio:duplicate-name"`), Label (`studio:duplicate-label`, default "<label> copy"), and Duplicate (`studio:duplicate-confirm`), which validates with `duplicateNameProblem`, saves, and navigates to the new draft.

The draft chip on a duplicate says "Copy of <label> revision N". Update `workspace.tsx`.

To show validity in the catalog without describing every draft, `useDraft` writes `validation.state` and its count into the draft as `last_validation?: { state: 'valid' | 'invalid'; count: number }` when it changes. Add that optional field to `Draft` in Task 3's file, and extend `readable` to ignore it.

- [ ] **Step 4: Run**: the catalog spec. Expected: PASS. **Step 5: Commit**: `git commit -m "List drafts and duplicate Account Types in the Studio catalog"`

### Task 11: Rates section

**Files:**
- Create: `src/components/studio/sections/rates.tsx`
- Test: `e2e/studio-rates.spec.ts`

**Interfaces:**
- Consumes: `toRateTables`, `fromRateTables`, `rateProblems`, `isRealDate` (`lib/rate-tables`), `ratePreview` (Task 5), `addRate`, `removeRate` (`lib/configuration-edit`), `rename(…, 'rate', …)`.
- Produces: `RatesSection(props: SectionProps)`.

- [ ] **Step 1: Failing e2e**

```ts
test('edit a tier on a new effective date and preview it', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/rates');
  const card = page.locator('[data-tour="rate:interest"]');
  await card.getByRole('button', { name: 'Add effective date' }).click();
  await card.getByLabel('Effective from').fill('2027-01-01');
  await card.getByLabel('Effective from').press('Enter');
  await expect(card.getByRole('tab', { name: 'From 2027-01-01' })).toHaveAttribute('aria-selected', 'true');
  const rate = card.locator('[data-tour="rate:interest:tier:1:rate"]');
  await rate.fill('2');
  await rate.press('Enter');
  const preview = card.locator('[data-tour="rate:interest:preview"]');
  await preview.getByLabel('Balance').fill('500');
  await preview.getByLabel('On date').fill('2027-03-01');
  await expect(preview).toContainText('Tier 1 applies: 2% a year');
});
test('an open-ended top tier is reported in place', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/rates');
  const card = page.locator('[data-tour="rate:interest"]');
  await card.locator('[data-tour="rate:interest:tier:2:to"]').fill('');
  await card.locator('[data-tour="rate:interest:tier:2:to"]').press('Enter');
  await expect(card.getByRole('alert')).toContainText('tier 2');
  await expect(page.locator('[data-tour="studio:nav:rates"]')).toContainText('1');
});
```

The second test needs the local `rateProblems` to add to the section's count even before the engine validates. Merge them in `workspace.tsx` as client diagnostics at `/configuration/rates/<i>/…`.

- [ ] **Step 2: Run**, expect FAIL. **Step 3: Implement.** Keep the section state as `RateTable[]` derived from `configuration.rates`, and write back through `fromRateTables` only when `rateProblems` is empty for that table. While a table has problems, keep its typed rows in component state keyed by table name, so half-typed values are not lost. Layout per the prototype:
  - A card per table (`data-tour="rate:<name>"`), with Rename (rename kind `rate`) and Delete (disabled with "Used by …" when `usesOf` finds it).
  - Tabs per effective date (`data-tour="rate:<name>:date:<date>"`) and an **Add effective date** tab. Adding asks for the date inline and copies the latest tiers.
  - The tier grid uses `EditableTable` with From (read-only after the first row: it is the previous To), To, and Rate % a year (`data-tour="rate:<name>:tier:<n>:from|to|rate"`, 1-based), plus remove.
  - **Add tier** (`rate:<name>:add-tier`).
  - A preview aside (`rate:<name>:preview`) showing "Tier N applies: P% a year". In an edit draft it adds "Revision M on that date: Q%" from the base revision's table.
  - Below the cards, an **Add rate table** card with the hint text from the prototype.
- [ ] **Step 4: Run**: rates spec. Expected: PASS. **Step 5: Commit**: `git commit -m "Edit rate tables in the Studio draft"`

### Task 12: Schedules & calendars section

**Files:**
- Create: `src/components/studio/sections/schedules.tsx`, `src/components/studio/month-grid.tsx`
- Test: `e2e/studio-schedules.spec.ts` (use the calendar mortgage, `calendar-mortgage-v1`, which binds a calendar)

**Interfaces:**
- Consumes: `addSchedule`, `removeSchedule`, `updateSchedule`, `toggleCalendar`, `calendarChoices` (`lib/configuration-edit`); `scheduleDates`; `toggleHoliday`, `weekendDays`, `Holiday`; `api.listCalendars`; `SidePanel`; `ExpressionField` (Task 13 — until it exists use a plain mono `TextCell`, and switch in Task 13).
- Produces: `SchedulesSection(props)`, `MonthGrid({ month, holidays, weekends, onToggle, readOnly, tourPrefix })`.

- [ ] **Step 1: Failing e2e**

```ts
test('toggling a holiday edits the calendar inside the draft and moves the preview', async ({ page }) => {
  await page.goto('#/studio/account-types/calendar-mortgage-v1/schedules');
  await expect(page).toHaveURL(/drafts\/.+\/schedules/);
  const name = await page.locator('[data-tour^="calendar:"]').first().getAttribute('data-tour');
  const calendar = name!.split(':')[1];
  await page.locator(`[data-tour="calendar:${calendar}:edit"]`).click();
  const day = page.locator(`[data-tour="calendar:${calendar}:day:2027-03-15"]`);
  await page.getByLabel('Month').selectOption('2027-03');
  await day.click();
  await expect(page.locator(`[data-tour="calendar:${calendar}"]`)).toContainText('edited in this draft');
  await page.reload();
  await expect(page.locator(`[data-tour="calendar:${calendar}"]`)).toContainText('edited in this draft');
});
test('a schedule row opens its side panel and previews dates', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/schedules');
  await page.locator('[data-tour="schedule:daily"]').getByRole('button', { name: 'Details' }).click();
  const panel = page.getByRole('complementary', { name: 'Schedule daily' });
  await expect(panel.getByLabel('Frequency')).toHaveValue('Daily');
  await expect(page.locator('[data-tour="schedule:daily:preview"]')).toContainText(/\d{4}-\d{2}-\d{2}/);
});
```

Navigation is by the `Month` select (`<select aria-label="Month">` of 24 months around today plus the months that have holidays).

- [ ] **Step 2: Run**, expect FAIL. **Step 3: Implement.**
  - The **Schedule types** `EditableTable` has columns Name (InlineName, kind `schedule`), Frequency (select), Every (`interval_expression`), Starts (`start_date_expression`), Business-day rule (select with readable labels: No adjustment, Next business day, Previous business day, Closest business day, Next business day in the same month), Calendar (multi-select via `calendarChoices` and `toggleCalendar`) and **Details**. Details opens the `SidePanel` titled "Schedule <name>" with every field, including end type, end date and repeats.
  - The preview row under the table (`schedule:<name>:preview`) shows the next 6 dates from today for the selected schedule. It uses `scheduleDates` with the first bound calendar's body from `draftCalendars`. Moved dates get `↷` and a title "Moved from <date>". When `scheduleDates` returns undefined it shows "Dates depend on an account value; open an account to see them."
  - A **calendar card** per binding (`calendar:<name>`) has a revision select (from `api.listCalendars(name)`, newest first; changing it sets the binding and drops any `calendar_edits[name]` after a confirm) and **Edit holidays** (`calendar:<name>:edit`). That opens the month grid and holiday table inline. The first toggle copies the bound body into `calendar_edits[name] = { base_revision: binding.revision, calendar: body }`, and later toggles edit that copy. The summary line reads "Bound: revision N" or "Bound: revision N · edited in this draft (K changes) · publishes as revision N+1". **Add calendar** binds a calendar lineage from `api.listCalendars()`, or creates a new one by name with an empty holiday list (stored as `calendar_edits[name]` with `base_revision: ''`; Task 4's `publishDraft` already sends no base for an empty one).
  - `MonthGrid`: a 7-column grid of `<button>`s for weekdays (`aria-pressed` when a holiday, `data-tour={tourPrefix + ':day:' + iso}`) and muted spans for weekend days.
- [ ] **Step 4: Run**: schedules spec. Expected: PASS. **Step 5: Commit**: `git commit -m "Edit schedules and calendars inside a Studio draft"`

### Task 13: Transactions & rules, and the expression field

**Files:**
- Create: `src/components/studio/expression-field.tsx`, `src/components/studio/sections/rules.tsx`
- Modify: `src/components/studio/sections/schedules.tsx` (use `ExpressionField` for start/end/interval)
- Test: `e2e/studio-rules.spec.ts`

**Interfaces:**
- Consumes: `useVocabulary` (moved), `api.validateExpression`, `ExpressionPlace`, `PaletteItem`; `addItem`, `removeItem`, `updateItem`, `setRules`, `setValidations` (`lib/configuration-edit`); `setTransactionLabel`; `renameInExpression`.
- Produces: `ExpressionField({ label, value, onCommit, place, pointer, configuration, api, readOnly, tour })`, `RulesSection(props)`.

- [ ] **Step 1: Failing e2e**

```ts
test('a rule card opens its panel and the amount can be changed and tried', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/rules');
  await page.locator('[data-tour="rule:interest"]').click();
  const panel = page.getByRole('complementary', { name: /interest/i });
  const amount = panel.locator('[data-tour="rule:interest:amount"]');
  await amount.getByRole('button', { name: 'Show as text' }).click();
  await amount.getByRole('textbox').fill('round(account.balance * 0.01 / 365, 10)');
  await amount.getByRole('textbox').press('Enter');
  await expect(amount.getByRole('status')).toContainText(/valid|Try it/i);
  await amount.getByRole('button', { name: 'Show as chips' }).click();
  await expect(amount).toContainText('Balance');
});
test('transaction type labels are edited next to the type', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/rules');
  const row = page.locator('[data-tour="transaction-type:deposit"]');
  await row.getByLabel('Label of deposit').fill('Money in');
  await row.getByLabel('Label of deposit').press('Enter');
  await page.goto(page.url().replace('/rules', '/json'));
  await expect(page.getByRole('region', { name: 'Presentation JSON' })).toContainText('Money in');
});
```

- [ ] **Step 2: Run**, expect FAIL. **Step 3: Implement.**
  - **`ExpressionField`** shows the expression as chips. Tokenise with `src/lib/expression-text.ts` (check its exports first with `grep -n "^export" src/lib/expression-text.ts`). Identifiers that match a vocabulary item render as a chip with its label and a colour per kind: position amber, rate violet, property and date green, function blue. **Show as text** switches to a mono input; **Show as chips** switches back. An **Insert** menu per kind comes from the vocabulary palette and inserts at the caret in text mode, or at the end in chip mode. Validation runs on commit through `api.validateExpression(configuration, text, place)` and shows its message in a `role="status"`. **Try it** evaluates when the validation response carries a sample value (`ExpressionValidation`; check the schema for a value field, and if there is none, show only "Valid"). Errors use `DiagnosticBadge` for `pointer`.
  - **Rules section:**
    - A **Transaction types** `EditableTable` with Name (InlineName kind `transaction_type`), Label (`setTransactionLabel`, `aria-label="Label of <name>"`), Accrual (checkbox, presentation `accrual`), Posted from outside (from `names.externalTypes`, read-only text) and a row menu (Delete with uses). A row's **Details** opens a side panel with its position rules (`setRules`: op select and position select per row), validations (`setValidations`), maximum precision, frozen and internal.
    - **Rules** are cards for `scheduled_transactions` and `triggered_transactions`, filterable by kind and transaction type. Card text: "Every <schedule>, <timing> → post <type label> of <amount summary>" or "When <trigger> → post <generated label>". The card's `data-tour="rule:<name>"` opens the side panel with Schedule/Trigger, Timing, Posts and Amount (`ExpressionField`, `data-tour="rule:<name>:amount"`). **Add rule** offers Scheduled or Triggered.
- [ ] **Step 4: Run**: rules spec. Expected: PASS. **Step 5: Commit**: `git commit -m "Edit transaction types and rules with readable expressions"`

### Task 14: Instalment & constraints

**Files:**
- Create: `src/components/studio/sections/instalment.tsx`
- Test: `e2e/studio-instalment.spec.ts` (the fixed mortgage)

**Interfaces:**
- Consumes: `setInstalment`, `setConstraints` (`lib/configuration-edit`); `Instalment` type; `ExpressionField`; the override step editor logic from `src/lib/override-template.ts`.
- Produces: `InstalmentSection(props)`.

- [ ] **Step 1: Failing e2e**

```ts
test('the mortgage instalment fields are labelled inputs', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/instalment');
  const card = page.getByRole('region', { name: 'Instalment' });
  await expect(card.getByLabel('Instalment on')).toBeChecked();
  await expect(card.getByLabel('Paid on schedule')).not.toHaveValue('');
  await expect(card.getByLabel('Solve so this position reaches zero')).not.toHaveValue('');
});
test('savings shows instalment off and a constraint can be added', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/instalment');
  await expect(page.getByLabel('Instalment on')).not.toBeChecked();
  await page.getByRole('button', { name: 'Add constraint' }).click();
  await expect(page.getByRole('table', { name: 'Constraints' }).getByRole('row')).toHaveCount(2);
});
```

- [ ] **Step 2: Run**, expect FAIL. **Step 3: Implement.** The Instalment card (`role="region" aria-label="Instalment"`) has an **Instalment on** switch. When on, it shows Timing (select), Paid on schedule (select of schedule types), Posts (transaction type select), Solve so this position reaches zero (position select) and Solve for date (date-name select or `ExpressionField`, matching `Instalment.solve_for_date`). The empty state is the prototype's copy. **Constraints** is an `EditableTable` of Rule (`ExpressionField`), Message (`reason`) and Name. Override steps, if the configuration carries them (`grep -n "override" src/lib/configuration-doc.ts`), get their own card with a list and side panel. Otherwise leave them out.
- [ ] **Step 4: Run**, expect PASS. **Step 5: Commit**: `git commit -m "Edit instalment and constraints in the Studio draft"`

### Task 15: Opening form section with live preview

**Prerequisite:** the live switch is on `main` (see *Ordering*).

**Files:**
- Create: `src/components/studio/sections/opening.tsx`
- Test: `e2e/studio-opening.spec.ts`

**Interfaces:**
- Consumes: `updateOpening`, `addField`, `removeField`, `moveField`, `updateField`, `newFieldId`, `setSource`, `addGroup`, `removeGroup`, `moveGroup`, `updateGroup`, `setOpeningTransaction`, `setSteps` (`lib/presentation-edit`); `OpeningForm` (`src/components/opening-form.tsx`); `validation.display` from `useDraft`.
- Produces: `OpeningSection(props)`.

- [ ] **Step 1: Failing e2e**

```ts
test('adding a field shows it in the real opening form preview', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/opening');
  await page.getByRole('button', { name: 'Add field' }).click();
  const fields = page.getByRole('table', { name: 'Fields' });
  const last = fields.getByRole('row').last();
  await last.getByLabel(/^Label/).fill('Referral code');
  await last.getByLabel(/^Label/).press('Enter');
  await last.getByLabel(/^Type/).selectOption('text');
  const preview = page.getByRole('region', { name: 'Opening form preview' });
  await expect(preview.getByLabel('Referral code')).toBeVisible();
});
test('modes offered are the engine modes, both for an instalment type', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/opening');
  await expect(page.getByLabel('Live', { exact: true })).toBeEnabled();
  await expect(page.getByLabel('Forecast', { exact: true })).toBeEnabled();
});
test('a property gets its value from a field', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/opening');
  const sources = page.getByRole('table', { name: 'Where values come from' });
  await expect(sources.getByRole('row', { name: /margin/i }).getByLabel('Comes from')).toBeVisible();
});
```

Use the field types the `PresentationField.type` enum allows; check `api/openapi.yaml` and pick its text-like value.

- [ ] **Step 2: Run**, expect FAIL. **Step 3: Implement** a two-column `.studio-split`.
  - **Left column:**
    - An **Opening** card: mode checkboxes generated from `names.modes`. Unchecking the last one is disabled. Writes `opening.modes` with `undefined` when all are checked. Also currency default/fixed and opened-on default.
    - **Fields** `EditableTable`: Label, Type, Unit, Required, Limits (min/max as two compact inputs), Default, Group, and a row menu with Move up, Move down, Remove and Details. Details opens a side panel with help text, choice options (a nested `EditableTable` of value and label), modes and fixed value.
    - **Groups** list.
    - **Where values come from**: one row per property and date, plus the opening transaction. Comes from is a select of *Field* / *Fixed value* / *Formula* / *Not set*. The Value cell is a field select, a text input or an `ExpressionField`, through `setSource` and `setOpeningTransaction`.
    - **Steps**: an ordered list, one card per step, each with a side panel. Step kinds come from the `OpeningStep` schema. Reuse `src/lib/override-template.ts` for override steps.
  - **Right column:** `<section aria-label="Opening form preview">` rendering `<OpeningForm display={validation.display} busy={false} errors={{}} onSubmit={() => {}} onEdit={() => {}} preview submitLabel="Open account" />` when a display exists. Otherwise it shows "Fix the problems listed to see the form" with a link that opens the problem popover.
- [ ] **Step 4: Run**, expect PASS. **Step 5: Commit**: `git commit -m "Build the opening form in Studio with a live preview"`

### Task 16: Account screen section with live preview

**Files:**
- Create: `src/components/studio/sections/screen.tsx`, `src/components/studio/hooks/use-sample-account.ts`
- Test: `e2e/studio-screen.spec.ts`

**Interfaces:**
- Consumes: `setOverview`, `setActions`, `setActionKind`, `actionInputs`, `setLedger`, `setSchedule`, `moveItem` (`lib/presentation-edit`); `PositionSummary`, `PostingTable` (`src/components/posting-table.tsx`); `api.compareTypes(DraftSide, DraftSide, form)` (Task 2).
- Produces: `useSampleAccount(api, assembled, presentation, display) → { snapshot?: Comparison['left']['snapshot']; error?: string; running: boolean }` (opens the draft on both sides with the form's defaults, 800 ms debounce, returns the left side), `ScreenSection(props)`.

- [ ] **Step 1: Failing e2e**

```ts
test('reordering featured positions and relabelling an action shows in the preview', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/screen');
  const preview = page.getByRole('region', { name: 'Account screen preview' });
  await expect(preview.getByRole('button').first()).toBeVisible();
  const actions = page.getByRole('table', { name: 'Actions' });
  const label = actions.getByRole('row').nth(1).getByLabel(/^Label/);
  await label.fill('Pay in');
  await label.press('Enter');
  await expect(preview.getByRole('button', { name: 'Pay in' })).toBeVisible();
  await page.getByRole('button', { name: 'Move Accrued interest up' }).click();
  await expect(preview.locator('.position-card').first()).toContainText(/Accrued/);
});
```

Check the class name `PositionSummary` gives its cards (`grep -n "className" src/components/posting-table.tsx | head`), and use its accessible structure instead of a class if it has one.

- [ ] **Step 2: Run**, expect FAIL. **Step 3: Implement.**
  - `useSampleAccount` builds a form from `display.opening`: default values for required fields (each field's `default`, else its `min`, else `'1000'` for currency units and `'1'` otherwise), `opened_on` today, mode = first offered. It calls `api.compareTypes(side, side, form)` with `side = { draft: { configuration: assembled, presentation: prune(presentation) } }`.
  - **Left column:**
    - **Overview** card: featured positions as reorderable chips (buttons "Move X up/down", "Remove X", and an "Add" select), the summary position select, the summary instalment label (shown only when `names.instalments`), and the chart options from `PresentationOverview.chart`.
    - **Actions** `EditableTable`: drag handle replaced by Move up/down buttons, Label, Kind (select through `setActionKind`), Transaction type (when `actionInputs[kind]` needs it), Placement and Remove. Plus **Add action**.
    - **Ledger** card: column checkboxes with up/down order, default origins (checkboxes) and "Show accruals by default".
    - **Schedule** card (only when `names.instalments`): columns and fixable.
  - **Right column:** `<section aria-label="Account screen preview">` shows the action buttons as rendered `Button`s (disabled, no handlers), `PositionSummary` with the sample snapshot's positions and the draft's display, and `PostingTable` of the sample's postings (first 10). Show a running or error state.
- [ ] **Step 4: Run**, expect PASS. **Step 5: Commit**: `git commit -m "Design the account screen in Studio with a sample account"`

### Task 17: JSON section

**Files:**
- Create: `src/components/studio/sections/json.tsx`
- Test: `e2e/studio-json.spec.ts`

**Interfaces:**
- Consumes: `asConfiguration`, `configurationProblem`, `prune`.
- Produces: `JsonSection(props)`.

- [ ] **Step 1: Failing e2e**

```ts
test('JSON is read-only until advanced editing is switched on, and bad text cannot be applied', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/json');
  const config = page.getByRole('region', { name: 'Configuration JSON' });
  await expect(config.getByRole('textbox')).toHaveCount(0);
  await config.getByRole('button', { name: 'Edit JSON (advanced)' }).click();
  const text = config.getByRole('textbox', { name: 'Configuration JSON text' });
  await text.fill('{ not json');
  await expect(config.getByRole('button', { name: 'Apply' })).toBeDisabled();
  await expect(config.getByRole('alert')).toBeVisible();
  await config.getByRole('button', { name: 'Revert' }).click();
  await expect(config.getByRole('textbox')).toHaveCount(0);
});
```

- [ ] **Step 2: Run**, expect FAIL. **Step 3: Implement.** Two regions, "Configuration JSON" (the assembled configuration, calendars included, read-only) and "Presentation JSON". Each has a `<pre>`, **Copy** (`navigator.clipboard.writeText`) and **Edit JSON (advanced)**. That switches to a textarea labelled "… JSON text" with Apply and Revert. Apply parses; on success for the configuration it strips `calendars` (calendars are edited in their section; say so in a hint) and calls `edit`. Apply is disabled with an alert while the text doesn't parse or `configurationProblem` reports one.
- [ ] **Step 4: Run**, expect PASS. **Step 5: Commit**: `git commit -m "Show draft JSON read-only with an advanced editor"`

### Task 18: Publish dialog, conflicts and banners

**Files:**
- Create: `src/components/studio/publish-dialog.tsx`
- Modify: `workspace.tsx` (bar button, base-missing banner, stale-base chip)
- Test: `e2e/studio-publish.spec.ts`

**Interfaces:**
- Consumes: `publishDraft`, `suggestedNote`, `draftStore`, `studioPaths`.
- Produces: `PublishDialog({ api, state: DraftState, open, onOpenChange })`.

- [ ] **Step 1: Failing e2e**

```ts
test('publishing an edit lands on the new revision and removes the draft', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  const label = page.getByRole('table', { name: 'Positions' }).getByLabel('Label of balance');
  await label.fill('Main balance'); await label.press('Enter');
  await page.locator('[data-tour="studio:publish"]').click();
  const dialog = page.getByRole('dialog', { name: /Publish revision 2 of Tiered savings/ });
  await expect(dialog.getByLabel('Note')).not.toHaveValue('');
  await dialog.locator('[data-tour="studio:publish-confirm"]').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tiered savings');
  await expect(page.getByText('Revision 2', { exact: true })).toBeVisible();
  await expect(page.locator('[data-tour="studio:open-account"]')).toBeVisible();
  await page.goto('#/studio/account-types');
  await expect(page.getByRole('region', { name: 'Drafts in this browser' })).toHaveCount(0);
});
test('a stale base keeps the draft and offers rebasing', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  const configuration = (await page.evaluate(() => window.__getApi!('account-type-revisions/fixed-mortgage-v1'))).body.configuration;
  const other = await page.evaluate(body => window.__postApi!('account-type-revisions', body), { configuration, base_revision: 'fixed-mortgage-v1' });
  expect(other.status).toBe(201);
  await page.locator('[data-tour="studio:publish"]').click();
  await page.locator('[data-tour="studio:publish-confirm"]').click();
  await expect(page.getByRole('dialog')).toContainText('Revision 2 is now the latest');
  await page.getByRole('button', { name: 'Rebase draft on revision 2' }).click();
  await expect(page.getByText('Draft of revision 2')).toBeVisible();
});
test('a draft whose base was removed can be kept as a new Account Type', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await expect(page).toHaveURL(/drafts\//);
  await page.evaluate(() => {
    const drafts = JSON.parse(localStorage.getItem('studio.drafts.v1')!);
    for (const draft of Object.values<any>(drafts)) draft.base_revision = 'gone-revision';
    localStorage.setItem('studio.drafts.v1', JSON.stringify(drafts));
  });
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('The revision this draft started from no longer exists');
  await page.getByRole('button', { name: 'Keep as a new Account Type' }).click();
  const dialog = page.getByRole('dialog', { name: /Name the new Account Type/ });
  await dialog.getByLabel('Name').fill('kept_saver');
  await dialog.getByRole('button', { name: 'Keep' }).click();
  await expect(page.getByText('New Account Type', { exact: true })).toBeVisible();
});
```

Check the e2e helpers on `window` (`grep -n "__postApi\|__getApi" e2e/fixtures.ts src -r`). If `__getApi` doesn't exist, read the configuration as the old test did. **Keep as a new Account Type** turns the draft into `origin: 'new'` (no `base_revision`). Because its lineage name still exists, it first asks for a new name in a dialog titled "Name the new Account Type", checked with `duplicateNameProblem`. **Discard** removes it.

- [ ] **Step 2: Run**, expect FAIL. **Step 3: Implement.** The dialog title is "Publish revision N+1 of <label>", or "Publish <label>" for a new lineage. It lists what will be created (calendar revisions per edit, then the type revision), "Accounts already open stay on revision N", and Note (prefilled with `suggestedNote`, max 200). Confirm runs `publishDraft`:
  - `published` → `draftStore.remove`, `location.hash = studioPaths.revision(revision) + '?published=1'`.
  - `calendar_conflict` → message, plus a button "Reload <name> from its latest revision", which drops the edit after a confirm, rebinds to the latest revision and re-applies nothing.
  - `type_conflict` → message, plus "Compare with revision N" and "Rebase draft on revision N" (sets `base_revision`).
  - `failed` → `state.replace(outcome.draft)`, the message, and diagnostics as a list that links to sections.

  The revision view reads `?published=1` and shows a success notice with **Open account** emphasised (`variant="default"` instead of outline).
- [ ] **Step 4: Run**, expect PASS. **Step 5: Commit**: `git commit -m "Publish Studio drafts with calendar revisions and conflict recovery"`

### Task 19: Compare view

**Files:**
- Create: `src/components/studio/compare.tsx`, `src/lib/change-groups.ts`, `src/lib/change-groups.test.ts`
- Modify: `studio-page.tsx` (`draft-compare`, `compare` routes)
- Test: `e2e/studio-compare.spec.ts`

**Interfaces:**
- Consumes: `api.compareTypes`, `OpeningForm`, `Comparison`, `sectionOf`, `toRateTables`.
- Produces: `groupChanges(changes: Comparison['changes'], left: Configuration, right: Configuration) → { section: SectionId; title: string; rates?: { table: string; date: string; rows: { tier: string; left?: string; right?: string }[] }[]; items: { path: string; left: unknown; right: unknown; label: string }[] }[]`, and `Compare({ api, left: ComparisonTarget source, right })`.

- [ ] **Step 1: Failing unit test for grouping**

```ts
import { expect, test } from 'bun:test';
import { groupChanges } from './change-groups';
const left = { rates: [{ name: 'interest', tiers: { '2026-01-01': [{ from: '0', to: '10000', rate: '0.01825' }] } }] } as any;
const right = { rates: [{ name: 'interest', tiers: { '2026-01-01': [{ from: '0', to: '10000', rate: '0.02' }] } }] } as any;
test('rate changes become tier tables in percent', () => {
  const groups = groupChanges([{ path: '/configuration/rates/0/tiers/2026-01-01/0/rate', left: '0.01825', right: '0.02' }] as any, left, right);
  expect(groups[0].section).toBe('rates');
  expect(groups[0].rates?.[0]).toEqual({ table: 'interest', date: '2026-01-01', rows: [{ tier: '0 – 10000', left: '1.825', right: '2' }] });
});
test('other changes keep a readable label', () => {
  const groups = groupChanges([{ path: '/presentation/account_type/label', left: 'A', right: 'B' }] as any, left, left);
  expect(groups).toEqual([{ section: 'overview', title: 'Overview', items: [{ path: '/presentation/account_type/label', left: 'A', right: 'B', label: 'Account type label' }] }]);
});
```

- [ ] **Step 2: Failing e2e**

```ts
test('a draft compares with its base on the same inputs', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/rates');
  const rate = page.locator('[data-tour="rate:interest:tier:2:rate"]');
  await rate.fill('4.65'); await rate.press('Enter');
  await page.locator('[data-tour="studio:compare"]').click();
  await page.locator('[data-tour="compare:form"]').getByLabel('Initial deposit').fill('25000');
  await page.locator('[data-tour="compare:through"]').fill('2027-01-31');
  await page.locator('[data-tour="compare:run"]').click();
  await expect(page.locator('[data-tour="compare:diff"]')).toContainText('4.65');
  await expect(page.locator('[data-tour="compare:side:right"]')).toContainText('Draft');
});
test('two revisions compare by URL', async ({ page }) => {
  // publish a second savings revision through __postApi, then open #/studio/compare?left=…&right=…
});
```

Use the opening field labels the savings form actually has (the old e2e uses "Initial deposit"). Write the second test's body as in the old `studio.spec.ts` comparison test (`grep -n "compare" e2e/studio.spec.ts`).

- [ ] **Step 3: Run both**, expect FAIL. **Step 4: Implement** `groupChanges` (rate changes grouped by table and date, tier label `from – to`, rates converted with `shiftDecimal(rate, 2)`; everything else labelled from the path's last two segments, humanised) and `Compare`. Compare follows the prototype:
  - An Inputs card (`compare:form`) with the real `OpeningForm` from the left side's display, without a name field, submitting with "Run both" (`compare:run`), and a through date (`compare:through`) shown when either side offers live mode.
  - A "What changed" card (`compare:diff`) with the groups. Rate groups render as tier tables with changed cells highlighted.
  - Two side cards (`compare:side:left|right`) with `PositionSummary` and `PostingTable`, outcomes differences under each position, and a side's error in place.

  A draft source is labelled "Draft" and the other side "Revision N". `draft-compare` defaults `against` to the draft's `base_revision`, and offers a select of the lineage's revisions.
- [ ] **Step 5: Run**, expect PASS. **Step 6: Commit**: `git commit -m "Compare drafts and revisions on the same inputs"`

### Task 20: Revision view

**Files:**
- Modify: `workspace.tsx` (revision mode), `studio-page.tsx` (`revision` route)
- Test: `e2e/studio-revision.spec.ts`

**Interfaces:**
- Consumes: every section with `readOnly: true`, `api.getType`, `api.listTypes(lineage)`.

- [ ] **Step 1: Failing e2e**

```ts
test('a revision renders read-only sections, history and actions', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tiered savings');
  await expect(page.getByText('Revision 1', { exact: true })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Positions' }).getByRole('textbox')).toHaveCount(0);
  await page.locator('[data-tour="studio:nav:rates"]').click();
  await expect(page.locator('[data-tour="rate:interest:preview"]')).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'History' })).toContainText('revision 1');
  await page.locator('[data-tour="studio:edit-draft"]').click();
  await expect(page).toHaveURL(/drafts\//);
});
```

- [ ] **Step 2: Run**, expect FAIL. **Step 3: Implement.** Revision mode shows no sticky bar. The header actions are **Edit as draft** (`studio:edit-draft`, opens or creates the edit draft of the latest revision), **Duplicate** (the Task 10 dialog), **Compare…** (a select of other revisions in the lineage, then `studioPaths.compare`) and **Open account** (`studio:open-account`, `configuredOpeningPath(revision)`). A history aside lists revisions with notes, "edited from" and a link each. When the revision is not the latest, a notice links to the latest.
- [ ] **Step 4: Run**, expect PASS. **Step 5: Commit**: `git commit -m "Show published revisions in the workspace layout, read-only"`

### Task 21: Calendars catalog and revision page

**Files:**
- Create: `src/components/studio/calendars.tsx`
- Modify: `studio-page.tsx` (`calendars`, `calendar` routes)
- Test: `e2e/studio-calendars.spec.ts` (replaces the Studio parts of `e2e/calendar-layout.spec.ts`)

**Interfaces:**
- Consumes: `api.listCalendars`, `api.getCalendar`, `api.listTypes`, `MonthGrid`, `latestByLineage`, `holidayYears`, `weekendDays`.

- [ ] **Step 1: Failing e2e**

```ts
test('the calendar catalog lists lineages and the types bound to them', async ({ page }) => {
  await page.goto('#/studio/calendars');
  const table = page.getByRole('table', { name: 'Calendars' });
  await expect(table.getByRole('row')).not.toHaveCount(1);
  await table.getByRole('link').first().click();
  await expect(page.getByRole('button', { name: /Edit in a draft of/ }).first()).toBeVisible();
  await page.getByRole('button', { name: /Edit in a draft of/ }).first().click();
  await expect(page).toHaveURL(/drafts\/.+\/schedules/);
});
```

- [ ] **Step 2: Run**, expect FAIL. **Step 3: Implement.** The catalog table has Calendar, Latest revision, Holidays and Used by (type labels linking to revisions). The revision page shows the month grid read-only with a Month select, a holiday table by year, weekend days in words, and **Edit in a draft of <type>** for each type bound to this lineage. That opens or creates that type's edit draft on its Schedules section.
- [ ] **Step 4: Run**, expect PASS. **Step 5: Commit**: `git commit -m "Rebuild the Studio calendar pages"`

### Task 22: Tour drivers

**Files:**
- Create: `src/components/studio/tour-drivers.ts`, `src/components/studio/tour-drivers.test.ts`
- Modify: the components that own each action, so they register their handlers (below)

**Interfaces:**
- Produces:

```ts
export type StudioDrivers = {
  duplicate(lineage: string, name: string, label: string): Promise<string>;   // resolves with the draft id once the workspace shows
  openSection(section: SectionId): Promise<void>;
  setRateTier(table: string, date: string, tier: number, field: 'from' | 'to' | 'rate', value: string): Promise<void>;
  addEffectiveDate(table: string, date: string): Promise<void>;
  setRuleAmount(rule: string, expression: string): Promise<void>;
  toggleHoliday(calendar: string, date: string): Promise<void>;
  validate(): Promise<'valid' | 'invalid'>;
  compare(form: OpeningForm, through?: string): Promise<void>;
  publish(note?: string): Promise<string>;   // the new revision id
  openAccount(): Promise<void>;
};
export function registerDriver<K extends keyof StudioDrivers>(name: K, run: StudioDrivers[K]): () => void;
export const studioDrivers: StudioDrivers;   // each call waits up to 10 s for its handler to be registered, then calls it
export function settled(check: () => boolean, timeout?: number): Promise<void>; // polls each animation frame
```

- [ ] **Step 1: Failing unit test for the registry**

```ts
import { expect, test } from 'bun:test';
import { registerDriver, settled, studioDrivers } from './tour-drivers';
test('a driver call waits for its handler and resolves with its result', async () => {
  const call = studioDrivers.validate();
  setTimeout(() => registerDriver('validate', async () => 'valid'), 10);
  expect(await call).toBe('valid');
});
test('unregistering removes the handler', async () => {
  const off = registerDriver('openAccount', async () => {}); off();
  await expect(Promise.race([studioDrivers.openAccount(), new Promise(r => setTimeout(() => r('timeout'), 50))])).resolves.toBe('timeout');
});
test('settled resolves once the check passes', async () => {
  let ready = false; setTimeout(() => { ready = true; }, 20);
  await settled(() => ready, 1000);
});
```

Under `bun test` there is no `requestAnimationFrame`, so make `settled` fall back to `setTimeout(16)`.

- [ ] **Step 2: Run**, expect FAIL. **Step 3: Implement** the registry. Then register in components with `useEffect(() => registerDriver(…), [deps])`, each through the same state setters the controls use:
  - `catalog.tsx`: `duplicate`.
  - `workspace.tsx`: `openSection`, `validate` (runs `validateNow`, resolves with the state), `openAccount` (revision mode).
  - `rates.tsx`: `setRateTier`, `addEffectiveDate`.
  - `rules.tsx`: `setRuleAmount`.
  - `schedules.tsx`: `toggleHoliday`.
  - `compare.tsx`: `compare` (fills the form state, runs, resolves when the result renders).
  - `publish-dialog.tsx`: `publish` (opens, sets the note, confirms, resolves with the revision id after the hash changes).

  Expose `studioDrivers` on `window.__studioDrivers` only when `import.meta.env.MODE === 'e2e'` or `import.meta.env.DEV`, for Task 24.
- [ ] **Step 4: Run**: `bun test src`. Expected: PASS. **Step 5: Commit**: `git commit -m "Let the tour drive Studio through registered handlers"`

### Task 23: Remove the old Studio and rewrite its specs

**Files:**
- Delete: every file in `src/components/studio/` not created in Tasks 7–22 (`account-type-editor.tsx`, `account-type-list.tsx`, `account-type-revision.tsx`, `action-inputs.tsx`, `actions-editor.tsx`, `calendar-binding-links.tsx`, `calendar-list.tsx`, `calendar-revision.tsx`, `configuration-controls.tsx`, `configuration-editor.tsx`, `configuration-summary.tsx`, `diagnostics-context.tsx`, `expression-editor.tsx`, `field-table.tsx`, `instalment-editor.tsx`, `labels-editor.tsx`, `layout-editor.tsx`, `names-editor.tsx`, `ordered-picker.tsx`, `override-step-editor.tsx`, `presentation-editor.tsx`, `presentation-summary.tsx`, `publish-failure.tsx`, `rate-editor.tsx`, `recipe-editor.tsx`, `revision-comparison.tsx`, `schedules-editor.tsx`, `screens-editor.tsx`, `source-picker.tsx`, `steps-editor.tsx`, `studio-paths.ts`, `transactions-editor.tsx`), plus `ui/primitives-demo.tsx`, its route and `e2e/studio-primitives.spec.ts`
- Modify: `src/main.tsx` (remove the old page names), anything still importing `studio-paths` (`grep -rn "studio-paths\|studio/" src --include=*.tsx | grep -v "components/studio/"`: `configured-accounts.tsx` links to Studio)
- Rewrite: `e2e/studio.spec.ts`, `e2e/configuration-editor.spec.ts`, `e2e/presentation-editor.spec.ts`; update the Studio parts of `e2e/unsaved-guard.spec.ts` (drafts no longer guard; assert that leaving and returning keeps the edit), `e2e/narrow.spec.ts` (Studio nav is a select, bar stays visible), `e2e/offline.spec.ts`, `e2e/calendar-layout.spec.ts`, `e2e/every-account-type.spec.ts`, `e2e/presentation.spec.ts`

- [ ] **Step 0:** Delete `studio-flag.ts` and its test, the `enableStudioNext` fixture helper and every `studioNext()` branch in `src/main.tsx` together with the old Studio. The new specs then stop calling `enableStudioNext`, and the switch-off test in `e2e/studio-primitives.spec.ts` goes with that spec.
- [ ] **Step 1:** Delete the files, run `bun run build`, and fix every import. Before deleting `src/lib` helpers that only old components used, check with `grep -rln "from '../../lib/<name>'" src`: helpers stay unless nothing imports them, and their tests stay with them. `configuration-summary.ts` and `recipe-summary.ts` may be unused now. Keep a helper if the revision view can use it for a section summary line (`SectionCard summary`); otherwise delete it and its test.
- [ ] **Step 2:** Rewrite each e2e spec on the new screens. For every test in the old specs, keep the behaviour it proves and express it in the new UI. List any behaviour dropped on purpose in the commit message (the unsaved guard in Studio).
- [ ] **Step 3: Run the full matrix**: `bun test src && bunx playwright test`. Expected: PASS on chromium, webkit and firefox.
- [ ] **Step 4: Commit**: `git commit -m "Remove the old Studio editors"`

### Task 24: No-JSON build and tour walkthrough specs

**Files:**
- Create: `e2e/studio-no-json.spec.ts`, `e2e/studio-walkthrough.spec.ts`

- [ ] **Step 1: Write `studio-no-json.spec.ts`**: build a type from nothing without visiting the JSON section, and assert it never was visited (`page.on('framenavigated')` collects URLs; none ends in `/json`):

```ts
test('a new Account Type is built, published and opened without JSON', async ({ page }) => {
  const visited: string[] = []; page.on('framenavigated', f => visited.push(f.url()));
  await page.goto('#/studio/account-types');
  await page.getByRole('link', { name: 'New Account Type' }).click();
  // Overview
  await page.getByLabel('Name').fill('simple_saver'); await page.getByLabel('Name').press('Enter');
  await page.getByLabel('Label', { exact: true }).fill('Simple saver'); await page.getByLabel('Label', { exact: true }).press('Enter');
  await page.getByRole('button', { name: 'Add position' }).click();
  // rename position1 → balance, label Balance, unit Currency
  // Rates: add table interest, effective 2026-01-01, tier 0–1000000 at 2%
  // Schedules: add schedule daily, Daily, every 1, starts account.start_date
  // Rules: add transaction types deposit (posted from outside, credits balance) and interest (accrual, credits balance)
  //        add scheduled rule interest: daily, end of day, posts interest, amount via Insert menu: balance × rate ÷ 365
  // Opening form: add field Opening deposit (number, currency, required), opening transaction = deposit of that field
  // Account screen: featured Balance, action Deposit (post, deposit)
  await page.locator('[data-tour="studio:validate"]').click();
  await expect(page.locator('[data-tour="studio:draft-state"]')).toContainText('Valid');
  await page.locator('[data-tour="studio:publish"]').click();
  await page.locator('[data-tour="studio:publish-confirm"]').click();
  await page.locator('[data-tour="studio:open-account"]').click();
  // open the account with a 1000 deposit and assert the balance shows 1,000.00
  expect(visited.some(url => url.endsWith('/json'))).toBe(false);
});
```

Replace each comment with the actual clicks and fills, using the labels built in Tasks 9–16. The test must type no JSON and no raw pointer. Expressions may be typed only through the Insert menu or the text mode of `ExpressionField`. If a step can't be done without JSON, that's a bug in the section: fix the section, not the test.

- [ ] **Step 2: Write `studio-walkthrough.spec.ts`** with the drivers, in tour order:

```ts
test('the Studio tour path works through drivers and every anchor it names exists', async ({ page }) => {
  await page.goto('#/studio/account-types');
  const anchors = ['studio:duplicate:tiered_savings'];
  for (const a of anchors) await expect(page.locator(`[data-tour="${a}"]`)).toBeVisible();
  const id = await page.evaluate(() => window.__studioDrivers!.duplicate('tiered_savings', 'bonus_saver', 'Bonus Saver'));
  expect(id).toMatch(/^[0-9a-f]+$/);
  await page.evaluate(() => window.__studioDrivers!.openSection('rates'));
  await expect(page.locator('[data-tour="rate:interest:tier:1:rate"]')).toBeVisible();
  await page.evaluate(() => window.__studioDrivers!.setRateTier('interest', '2026-01-01', 1, 'rate', '2'));
  await page.evaluate(() => window.__studioDrivers!.openSection('rules'));
  await page.evaluate(() => window.__studioDrivers!.setRuleAmount('interest', 'round(account.balance * 0.02 / 365, 10)'));
  await expect(await page.evaluate(() => window.__studioDrivers!.validate())).toBe('valid');
  await page.evaluate(() => window.__studioDrivers!.compare({ /* savings form */ } as any, '2027-01-31'));
  await expect(page.locator('[data-tour="compare:diff"]')).toBeVisible();
  const revision = await page.evaluate(() => window.__studioDrivers!.publish('Tour'));
  expect(revision).toBeTruthy();
  await page.evaluate(() => window.__studioDrivers!.openAccount());
  await expect(page).toHaveURL(/accounts\/new\//);
});
```

Fill the savings form with the fields `compare` needs (copy `savings_form()` values from `engine/src/tests/service.rs`). Add a `toggleHoliday` step on a type that binds a calendar: the savings type binds none until the tour work adds one, so run a second, shorter test on `calendar-mortgage-v1`: duplicate, toggle a holiday, validate, compare, publish. Declare `__studioDrivers` on `Window` in `e2e/fixtures.ts`.

- [ ] **Step 3: Run**: `bunx playwright test e2e/studio-no-json.spec.ts e2e/studio-walkthrough.spec.ts`. Expected: PASS on all three browsers.
- [ ] **Step 4: Commit**: `git commit -m "Prove Studio needs no JSON and can be driven by the tour"`

### Task 25: Docs and final verification

**Files:**
- Modify: `PLAN.md` (phase 3 row and the "Configuration-only walkthrough" bullet: say what the revamp delivered and what the tour still adds), `INFORMATION-ARCHITECTURE.md` (Studio routes and sections), `README.md` (if it describes Studio screens)

- [ ] **Step 1:** Update the docs. In PLAN.md, record the follow-ups: savings withholding and payout calendar for the tour; the tour's Studio scenario; point-in-time rule inspection; JSON file import/export; host extensions.
- [ ] **Step 2: Full verification**: `CARGO_BUILD_JOBS=4 cargo test --manifest-path engine/Cargo.toml -- --test-threads=4 && bun run lint:api && bun test src && bun run build && bunx playwright test`. Expected: all PASS. Paste the summary lines into the PR description.
- [ ] **Step 3: Commit**: `git commit -m "Document the revamped Product Studio"`
