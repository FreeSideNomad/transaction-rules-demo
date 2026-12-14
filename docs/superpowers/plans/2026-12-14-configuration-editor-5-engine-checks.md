# Configuration editor 5 — engine checks and expression endpoints Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Rust wrapper reports configuration problems per field (JSON Pointer paths, expression spans) and offers two endpoints: validate one expression in the context of a draft configuration, and list the expression vocabulary of a configuration.

**Architecture:** A new module `engine/src/configuration/` holds a port of `safe-expr`'s lexer (for spans), an expression compiler that captures the product `Environment` through `RuntimeBuilder::environment` on a skeleton product, a dynamic type check, a verified built-in function table, and a structural check pass. `Service::checked` runs the check pass before the engine build; the router adds `POST /expression-validations` and `POST /expression-vocabularies`, documented in `api/openapi.yaml` with conformance tests. The TS `AccountApi` gains `validateExpression` and `expressionVocabulary`.

**Tech Stack:** Rust (edition as in `engine/Cargo.toml`), `transaction-rules` 0.3.1, `safe-expr` 0.2.1, axum router, serde_json; OpenAPI 3.1 + `bun run generate:api`; TypeScript.

Spec: `docs/superpowers/specs/2026-12-14-account-type-configuration-editor-design.md`. Engine facts with file:line references: `.superpowers/sdd/engine-model-research.md` (read sections 1–5 and 7 before starting).

## Global Constraints

- Do not modify the `transaction-rules` or `safe-expr` crates; only use their public API. `safe_expr` must be added to `engine/Cargo.toml` as a direct dependency with the version already locked in `engine/Cargo.lock` (0.2.1) if it is not already a direct dependency.
- Diagnostics are `crate::presentation::Diagnostic { path, code, message }` plus a new optional `span: Option<Span>` (`Span { start: usize, end: usize }`, offsets into the expression text, serialized only when present). `Diagnostic::new` keeps its signature; add `Diagnostic::with_span(self, start, end)`.
- Configuration diagnostic paths start with `/configuration` (as `name_required` does today), for example `/configuration/schedule_types/1/start_date_expression`.
- New error code `configuration_invalid` (422) with all diagnostics; `engine_rejected` remains for problems only `build()` finds.
- Places (`snake_case` in JSON): `schedule_interval` (whole number), `schedule_start` (date), `schedule_end` (date), `schedule_repeats` (whole number), `scheduled_amount` (number), `triggered_amount` (number, may use `transaction.amount`), `validation` (bool, may use `transaction.amount`), `constraint` (bool).
- Everything must compile for `wasm32-unknown-unknown` (the browser build): no threads, no filesystem.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Commands: `cargo test --locked --manifest-path engine/Cargo.toml` (native), `bun run build:engine` (WASM), `bun run generate:api`, `bun run lint:api`, `bunx tsc --noEmit`, `bun test src`.

---

### Task 1: expression lexer

**Files:**
- Create: `engine/src/configuration/mod.rs` (declares submodules; `#[cfg(test)] mod tests;` optional), `engine/src/configuration/lexer.rs`
- Modify: `engine/src/lib.rs` (`mod configuration;`)

**Interfaces — Produces:**
```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TokenKind { Number, Ident, String, Op }
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Token { pub kind: TokenKind, pub start: usize, pub end: usize }
/// Tokens of `source` with byte ranges; lexing stops at the first character it cannot read.
pub fn tokens(source: &str) -> Vec<Token>;
/// The byte range of the token that starts at or covers `offset`, else `offset..offset+1` clamped to the source.
pub fn token_at(source: &str, offset: usize) -> (usize, usize);
/// The range of the first occurrence of the dotted path `path` (e.g. "account.foo" or "f"), allowing whitespace around dots, where the first identifier is not preceded by a `.` token.
pub fn find_path(source: &str, path: &str) -> Option<(usize, usize)>;
```
Lexical rules (port of `safe-expr` `parse.rs:113-176`): whitespace skipped; Number `[0-9][0-9_]*(\.[0-9][0-9_]*)?` (a `.` is a decimal point only when a digit follows); Ident `[A-Za-z_][A-Za-z0-9_]*`; String `'…'` or `"…"` without escapes (unterminated: stop); Ops `== != <= >= && ||` then single `+ - * / % ^ ( ) [ ] . , < > ! ? :`.

- [ ] **Step 1: Write failing tests** in `lexer.rs` (`#[cfg(test)] mod tests`):
```rust
#[test]
fn lexes_a_formula() {
    let src = "account.principal * accountType.interest.get_rate(value_date, account.principal) / 365";
    let kinds: Vec<_> = tokens(src).iter().map(|t| (t.kind, &src[t.start..t.end])).collect();
    assert_eq!(kinds[..4], [(TokenKind::Ident, "account"), (TokenKind::Op, "."), (TokenKind::Ident, "principal"), (TokenKind::Op, "*")]);
    assert_eq!(kinds.last(), Some(&(TokenKind::Number, "365")));
}
#[test]
fn two_character_operators_and_strings() {
    let src = "a <= 'x y' && b != 1.5";
    let texts: Vec<_> = tokens(src).iter().map(|t| &src[t.start..t.end]).collect();
    assert_eq!(texts, ["a", "<=", "'x y'", "&&", "b", "!=", "1.5"]);
}
#[test]
fn finds_paths_and_tokens() {
    let src = "x.account.foo + account . foo";
    assert_eq!(find_path(src, "account.foo"), Some((16, 29)));
    assert_eq!(token_at("max(1,, 2)", 6), (6, 7));
    assert_eq!(find_path("months(2)", "months"), Some((0, 6)));
    assert_eq!(find_path("a", "b"), None);
}
```
- [ ] **Step 2: Run** `cargo test --locked --manifest-path engine/Cargo.toml configuration::lexer` — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS. **Step 5: Commit** "Tokenise expressions for spans".

### Task 2: compiling one expression, types and vocabulary

**Files:**
- Create: `engine/src/configuration/expressions.rs`, `engine/src/configuration/vocabulary.rs`
- Modify: `engine/src/presentation/mod.rs` (`Span`, `span` field, `with_span`), `engine/Cargo.toml` if `safe_expr` must become a direct dependency

**Interfaces — Produces:**
```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Place { ScheduleInterval, ScheduleStart, ScheduleEnd, ScheduleRepeats, ScheduledAmount, TriggeredAmount, Validation, Constraint }
impl Place { pub fn expects(self) -> ValueType; pub fn allows_transaction_amount(self) -> bool; }
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ValueType { Number, WholeNumber, Bool, Date, Period, String }
/// Compiles in the scope of `product`'s names and rates. Built once per configuration.
pub struct Scope { /* captured safe_expr::Environment<AccountCore>, skeleton runtime for evaluation */ }
impl Scope {
    pub fn new(product: &transaction_rules::AccountType) -> Result<Scope, String>;
    /// Problems with `source` at `place`; empty when valid. `path` is the JSON Pointer the diagnostics carry.
    pub fn check(&self, source: &str, place: Place, path: &str) -> Vec<Diagnostic>;
    /// The type `source` evaluates to on a sample account, when that can be found.
    pub fn type_of(&self, source: &str) -> Option<ValueType>;
}
// vocabulary.rs
#[derive(serde::Serialize)] pub struct FunctionDoc { pub name: &'static str, pub parameters: &'static [&'static str], pub returns: &'static str, pub description: &'static str }
pub const FUNCTIONS: &[FunctionDoc];
#[derive(serde::Serialize)] pub struct Vocabulary { pub variables: Vec<Token_>, pub account: Vec<Token_>, pub rates: Vec<Token_>, pub functions: Vec<Token_>, pub operators: Vec<String> }
#[derive(serde::Serialize)] pub struct Token_ { pub insert: String, pub label: String, pub detail: String, pub places: Option<Vec<Place>> }
pub fn vocabulary(product: &transaction_rules::AccountType) -> Vocabulary;
```
(Name `Token_` something clearer, e.g. `PaletteItem`; keep fields `insert`, `label`, `detail`, `places`.)

Behaviour:
- `Scope::new`: build a skeleton `AccountType` with the product's `name`, `positions`, `properties`, `dates`, `rates` and empty lists for everything else and `instalment: None`; call `AccountTypeRuntime::builder(skeleton).environment(|env| capture a clone)`, `.build()`. Use `Rc<RefCell<Option<_>>>` (no threads in WASM; check the closure bounds in `runtime.rs:212` — if it requires `Send + 'static`, use `Arc<Mutex<_>>`, which also compiles on WASM). If the closure cannot be captured, stop and report BLOCKED with the exact bound.
- `check(source, place, path)`: (1) if `source.trim()` is empty → `required` "Enter an expression."; (2) `env.compile(source)`; on error the message is the safe-expr message; span: `syntax error at N` → `lexer::token_at(source, N)`; `unknown variable 'P'` / `'P' cannot be indexed` / `'P' must be indexed…` / `unknown function 'P'` / `unknown method 'P'` / `function 'P' does not accept…` / `method 'P' does not accept…` → `lexer::find_path(source, P)`; otherwise the whole source; code `expression_invalid`; (3) if it compiled: when the source contains the path `transaction.amount` and `!place.allows_transaction_amount()` → `expression_invalid` "transaction.amount is only available in triggered amounts and validations." with its span; (4) otherwise, unless the source uses `transaction.amount`, compare `type_of(source)` with `place.expects()` (`WholeNumber` accepts a `Number` that has no fraction; a `Number` place accepts `WholeNumber`); a definite mismatch → `expression_type` "This gives a {actual}; a {expected} is needed here." (words: number, whole number, true/false value, date, period, text) with the whole-source span.
- `type_of`: open a forecast account on the skeleton runtime (see `OpenParams` in the crate; set every property to 0 and every date to a sample date 2027-01-01, start 2027-01-01) and `runtime.evaluate(&account, source, date)`; map the value to `ValueType` (a `Num` with no fraction is `WholeNumber`); any evaluation error → `None`. Build the sample account lazily once per `Scope`.
- `FUNCTIONS`: the 26 built-ins from research section 4 with parameter names (`abs(x)`, `round(x, places)`, `date(year, month, day)`, `days(n)`, `months(n)`, `years(n)`, `add_months(date, n)`, `days_between(from, to)`, `min(a, b)`, `max(a, b)`, `pow(x, y)`, …) and one-line descriptions; `returns` one of `number|date|period`.
- `vocabulary(product)`: `variables`: `value_date` (detail "The day being processed", places None) and `transaction.amount` (places `[triggered_amount, validation]`); `account`: `account.<name>` for each position ("position"), property ("property"), date ("date"), plus `account.start_date` ("opening date"); `rates`: for each rate `accountType.<r>.get_rate(date, amount)`, `.get_fee(date, from, to)`, `.get_daily_fee(users, date)`; `functions`: from `FUNCTIONS` as `name(p1, p2)`; `operators`: `( ) + - * / % ^ == != < <= > >= && || ! ? :` in that order.

- [ ] **Step 1: Write failing tests** (`engine/src/configuration/tests.rs` or `#[cfg(test)]` in each file) using the mortgage fixture (`include_str!("../../fixtures/mortgage.json")`, deserialized via the wrapper's `ProductConfiguration` or directly `AccountType` after removing wrapper keys):
```rust
#[test] fn the_mortgage_interest_formula_is_valid() {
    let scope = Scope::new(&mortgage()).unwrap();
    let src = "account.principal * accountType.interest.get_rate(value_date, account.principal) / 365";
    assert!(scope.check(src, Place::ScheduledAmount, "/x").is_empty());
    assert_eq!(scope.type_of("account.start_date + months(1)"), Some(ValueType::Date));
}
#[test] fn a_syntax_error_points_at_its_token() {
    let scope = Scope::new(&mortgage()).unwrap();
    let src = "account.principal * (1 + 2";
    let found = scope.check(src, Place::ScheduledAmount, "/configuration/scheduled_transactions/0/amount_expression");
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].code, "expression_invalid");
    assert_eq!(found[0].path, "/configuration/scheduled_transactions/0/amount_expression");
    assert!(found[0].span.is_some());
}
#[test] fn an_unknown_name_is_spanned() {
    let scope = Scope::new(&mortgage()).unwrap();
    let found = scope.check("account.principl * 2", Place::ScheduledAmount, "/p");
    let span = found[0].span.unwrap();
    assert_eq!((span.start, span.end), (0, 16));
    assert!(found[0].message.contains("account.principl"));
}
#[test] fn types_and_transaction_amount_follow_the_place() {
    let scope = Scope::new(&mortgage()).unwrap();
    assert_eq!(scope.check("account.start_date", Place::ScheduledAmount, "/p")[0].code, "expression_type");
    assert!(scope.check("account.start_date + months(1)", Place::ScheduleStart, "/p").is_empty());
    assert!(scope.check("1", Place::ScheduleInterval, "/p").is_empty());
    assert_eq!(scope.check("1.5", Place::ScheduleInterval, "/p")[0].code, "expression_type");
    assert_eq!(scope.check("transaction.amount", Place::ScheduledAmount, "/p")[0].code, "expression_invalid");
    assert!(scope.check("transaction.amount * 2", Place::TriggeredAmount, "/p").is_empty());
    assert_eq!(scope.check("  ", Place::Constraint, "/p")[0].code, "required");
}
#[test] fn every_listed_function_exists_with_its_arity() {
    let scope = Scope::new(&mortgage()).unwrap();
    for f in FUNCTIONS {
        let args = vec!["1"; f.parameters.len()].join(", ");
        let diags = scope.check(&format!("{}({})", f.name, args), Place::ScheduledAmount, "/p");
        assert!(diags.iter().all(|d| d.code != "expression_invalid"), "{} {:?}", f.name, diags);
    }
}
#[test] fn the_vocabulary_lists_names_and_rates() {
    let v = vocabulary(&mortgage());
    assert!(v.account.iter().any(|t| t.insert == "account.principal"));
    assert!(v.rates.iter().any(|t| t.insert == "accountType.interest.get_rate(date, amount)"));
    assert!(v.functions.iter().any(|t| t.insert == "months(n)"));
    assert_eq!(v.variables[1].places, Some(vec![Place::TriggeredAmount, Place::Validation]));
}
```
(Functions whose literal-argument call fails during constant folding, e.g. `date(1, 1, 1)`, are fine: folding errors are deferred, so `compile` succeeds. If a function's arity is `AtLeast`/`Range`, the listed parameters must be a valid count.)
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** native tests and `bun run build:engine` (WASM compiles). **Step 5: Commit** "Check single expressions in the scope of an Account Type".

### Task 3: configuration check pass

**Files:**
- Create: `engine/src/configuration/check.rs`
- Modify: `engine/src/service.rs` (`checked` runs the pass first), `engine/src/tests/service.rs` (tests)

**Interfaces — Produces:** `pub fn check(configuration: &serde_json::Value) -> Vec<Diagnostic>` (paths under `/configuration`).

Checks, in this order, collecting all problems (paths in parentheses):
1. Shape: if `configuration` does not deserialize as the wrapper `ProductConfiguration`, report one `invalid_shape` diagnostic using `serde_path_to_error` (already a dependency, see `presentation/validate.rs:57`) at the failing path, and stop.
2. Names, for positions, properties, dates (`/positions/<i>` …), rates (`/rates/<i>/name`), transaction types, schedule types, scheduled and triggered transactions (`/…/<i>/name`): empty → `required`; duplicate within its kind → `duplicate_name` "Another position is named x."; `start_date` for positions/properties/dates → `reserved_name`; not matching `^[A-Za-z_][A-Za-z0-9_]*$` → `invalid_name` "Use letters, digits and _ only, starting with a letter or _." for positions, properties, dates and rates (they appear in expressions).
3. References: rule positions (`/transaction_types/<i>/rules/<j>/1`, `unknown_position`), scheduled `schedule` and `transaction_type` (`unknown_schedule`, `unknown_transaction_type`), triggered `trigger` and `generated`, instalment `schedule`, `transaction_type`, `solve_for_zero_position`, `solve_for_date` (`unknown_date`), schedule `calendar_names/<k>` against the configuration's `calendars[].name` (`unknown_calendar`), `replay_minimums/<key>` (`unknown_position`).
4. Schedules: `end_type` `EndDate` without `end_date_expression` → `required` at `/schedule_types/<i>/end_date_expression`; `EndRepeats` without repeats → `required` at `…/number_of_repeats_expression`.
5. Kinds: frozen and internal both true → `invalid_kind` at `/transaction_types/<i>/internal`.
6. Trigger cycles: `trigger_cycle` "Triggered transactions form a cycle: a → b → a." at `/triggered_transactions/<i>` of the first member.
7. Expressions: if the names passed (no `invalid_name`/`duplicate_name`/`reserved_name`), build a `Scope` and check each expression at its place and path (`/schedule_types/<i>/interval_expression` → `schedule_interval`, `start_date_expression` → `schedule_start`, `end_date_expression` → `schedule_end` (only when present), `number_of_repeats_expression` → `schedule_repeats` (only when present), `/scheduled_transactions/<i>/amount_expression`, `/triggered_transactions/<i>/amount_expression`, `/transaction_types/<i>/validations/<j>/expression` → `validation`, `/constraints/<j>/expression` → `constraint`).

`Service::checked`: run `check(configuration)` first; non-empty → `ApiError::invalid("configuration_invalid", "The configuration has N problem(s).", diagnostics)`; then the existing describe/name/presentation steps unchanged.

- [ ] **Step 1: Write failing tests** in `engine/src/tests/service.rs` (follow the file's helpers, e.g. `seeded()`, `block_on`) and unit tests in `check.rs`:
  - the four fixture configurations (`engine/fixtures/{mortgage,tiered-savings-v2,credit-card,calendar-mortgage}.json`, with calendars where the fixture needs them) produce no diagnostics;
  - mortgage with `rules[0][1] = "nope"` → `/configuration/transaction_types/0/rules/0/1` `unknown_position`;
  - mortgage with positions `["principal","principal","accrued","interest_capitalized"]` → `duplicate_name` at `/configuration/positions/1` and no expression diagnostics;
  - mortgage with the interestAccrued amount `account.principl * 2` → `expression_invalid` at `/configuration/scheduled_transactions/0/amount_expression` with span `(0, 16)`;
  - two problems at once (an unknown schedule and a bad expression) are both reported;
  - `validate_type` on a bad configuration answers 422 `configuration_invalid` with diagnostics.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** `cargo test --locked --manifest-path engine/Cargo.toml` (all tests, including existing ones — fix any existing test that expected `engine_rejected` for something `check` now reports, keeping its intent). **Step 5: Commit** "Report configuration problems per field".

### Task 4: endpoints, OpenAPI, TypeScript client

**Files:**
- Modify: `engine/src/router.rs`, `engine/src/service.rs`, `api/openapi.yaml`, `engine/src/tests/conformance.rs`, `engine/src/tests/router.rs`, `src/account-api.ts`, `src/account-browser-api.ts`; regenerate `api/openapi.json` and `src/api/schema.d.ts` with `bun run generate:api`.

**Interfaces — Produces:**
- `POST /expression-validations` body `{ configuration: object, expression: string, place: Place }` → 200 `{ valid: boolean, type?: ValueType, diagnostics: Diagnostic[] }` (diagnostic paths are `''`, spans into `expression`). 422 `configuration_invalid` when the configuration's names do not build a scope (diagnostics from `check`, restricted to the name checks). 400 for a malformed body.
- `POST /expression-vocabularies` body `{ configuration: object }` → 200 `Vocabulary`; 422 as above.
- OpenAPI: `Diagnostic` gains optional `span {start, end}` (integers ≥ 0); new schemas `ExpressionPlace` (enum), `ValueType` (enum), `ExpressionValidationRequest`, `ExpressionValidation`, `ExpressionVocabularyRequest`, `PaletteItem`, `ExpressionVocabulary`; `UnprocessableType` description mentions `configuration_invalid`; both paths documented with 200/400/405/415/422 like `/account-type-validations`.
- TS: `AccountApi.validateExpression(configuration, expression, place): Promise<ExpressionValidation>` and `expressionVocabulary(configuration): Promise<ExpressionVocabulary>`, exported types `ExpressionPlace`, `ExpressionValidation`, `ExpressionVocabulary`, `PaletteItem`.

- [ ] **Step 1: Write failing tests**: router tests for both routes (200 valid, 200 with a spanned diagnostic, 422 for duplicate positions, 405 for GET); conformance tests that call both operations and validate responses against the schema (follow how `conformance.rs` exercises `validateAccountType`, and make sure the documented-operations coverage check includes the new operations).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** routes, service methods, OpenAPI, `bun run generate:api`, TS client.
- [ ] **Step 4: Run** `cargo test --locked --manifest-path engine/Cargo.toml`, `bun run lint:api`, `bun run build:engine`, `bunx tsc --noEmit`, `bun test src`, and `bunx playwright test --project=chromium e2e/studio.spec.ts e2e/presentation-editor.spec.ts` (the Validate button must still work) — PASS.
- [ ] **Step 5: Commit** "Validate expressions and list their vocabulary over REST".
