# Account Type configuration editor design (phase 2)

Date: 2026-12-14
Status: approved for planning (decisions made autonomously, as requested; alternatives recorded below)
Builds on: [Structured presentation editor](2026-12-14-structured-presentation-editor-design.md) (phase 1), [Product Studio](2026-12-14-product-studio-design.md)
Research: engine model notes gathered from `transaction-rules` 0.3.1 and `safe-expr` 0.2.1 sources (summarised below with file references).

## Goal

The Account Type engine configuration is edited and read without JSON: names, rates (through the existing rate editor), schedule types, transaction types, scheduled and triggered transactions, instalment settings, constraints and validations. Every expression is written in a reusable expression editor with a palette of clickable tokens, insertion at the cursor, and a Validate button backed by the engine's own parser and name resolution. Engine problems are reported per field with JSON Pointer paths. The revision page reads all of it as prose and tables. "Advanced (JSON)" stays.

Done means: every member of the configuration can be edited without touching JSON, the revision page reads without JSON, the expression editor acceptance tests pass, and it is live and verified.

## What the engine gives us (facts that shape the design)

- `AccountType` (TR `model.rs:432`): `name`, `positions[]`, `properties[]`, `dates[]`, `rates[] {name, tiers{date:[{from,to,rate}]}}`, `transaction_types[] {name, rules:[[Op, position]], maximum_precision, frozen?, internal?, validations?[Rule]}`, `schedule_types[] {name, frequency: Daily|Monthly|MonthEnd, end_type: NoEnd|EndDate|EndRepeats, business_day_adjustment?, calendar_names?[], interval_expression, start_date_expression, end_date_expression?, number_of_repeats_expression?}`, `scheduled_transactions[] {name, schedule, timing: StartOfDay|EndOfDay, transaction_type, amount_expression}`, `triggered_transactions[] {name, trigger, generated, amount_expression}`, `instalment? {timing, schedule, transaction_type, solve_for_zero_position, solve_for_date}`, `version?`, `compatible_versions?[]`, `max_back_value_days?`, `constraints?[Rule {name, expression, reason}]`. Enums are PascalCase strings; decimals are strings. The demo adds `replay_minimums {position: decimal}` and `calendars[]` (owned by the calendar binding selects).
- Expressions live in 8 places (`AccountType::expressions()`, `model.rs:571`): schedule interval (whole number ≥ 1), start (date), end (date), repeats (whole number); scheduled amount (number); triggered amount (number, may use `transaction.amount`); validation (bool, may use `transaction.amount`); constraint (bool).
- Scope is the same for all (`namespaces.rs:48`): `value_date`; `transaction.amount`; `account.<position|property|date>` (properties and dates may be indexed `[date]`); `account.start_date`; `accountType.<rate>.get_rate(date, amount)`, `.get_fee(date, from, to)`, `.get_daily_fee(users, date)`; and the safe-expr built-ins (`abs floor ceil trunc sqrt exp ln log10 min max pow round date days months years add_months year month day days_in_month days_in_year start_of_month end_of_month days_between`). The registries are private and cannot be listed at run time.
- `safe-expr` compiles (parse + name and arity resolution); it has no static type checking. Its error is a plain string; only syntax errors carry a position, as text (`syntax error at N: …`, N a byte offset). The AST is private.
- Engine validation is `AccountTypeRuntime::build()`: fail-fast, one string, no path. `RuntimeBuilder::environment(|env| …)` runs inside `build()` with the full product environment; `Environment` is `Clone` and `compile` is public.
- The demo's `/account-type-validations` maps any engine failure to one `422 engine_rejected` string without diagnostics.

## Decisions

| Topic | Decision | Rejected alternatives and why |
|---|---|---|
| Per-field engine diagnostics | A new Rust check pass, `engine/src/configuration/check.rs`, runs before `build()` on validate and publish. It reports `Diagnostic`s with JSON Pointer paths under `/configuration`: duplicate and reserved names, names that are not identifiers (`[A-Za-z_][A-Za-z0-9_]*`), dangling references (rule positions, schedules, transaction types, triggers, instalment, calendar names, replay minimum keys), trigger cycles, frozen/internal conflicts, missing required members, and every expression compiled one by one. Any problems → `422 configuration_invalid` with all diagnostics. If the pass finds none, `build()` still runs and its message stays `engine_rejected`. | Parsing `build()`'s one message into a path: one problem at a time, and most messages have no locator. |
| Compiling single expressions | Capture the product `Environment` through `RuntimeBuilder::environment` on a **skeleton** product (the real names and rates, no transactions, schedules or instalment), then `env.compile(src)` per expression. | Patching or forking the crate: the demo pins the published 0.3.1. Hand-written name resolution: drifts from the engine. |
| Types | A dynamic check: open a forecast account on the skeleton runtime with zero properties and sample dates, `runtime.evaluate` the expression, and compare the value's type with what the place needs (date, whole number, number, bool). Only a definite type mismatch is reported; other evaluation errors (division by zero, missing rate tier) are ignored. `transaction.amount` is checked by token, not evaluation: outside triggered amounts and validations it is an error ("transaction.amount is only available in triggered amounts and validations"); inside them evaluation is skipped. | No type check: `account.start_date + 1` would pass until an account opens. A static type checker: the grammar is small but a second evaluator would drift. |
| Spans | Diagnostics gain an optional `span {start, end}` (UTF-8 byte offsets into the expression, as the engine counts them; the editor converts them to UTF-16 string indices before highlighting). Syntax errors: from `syntax error at N` to the end of the token at N. Name errors (`unknown variable 'a.b'`, `unknown function 'f'`, `unknown method 'a.m'`, arity errors): the first occurrence of that dotted path found by a small Rust tokenizer (a port of `safe-expr`'s lexer, whitespace allowed around dots). Otherwise the whole expression. | Spans computed in TypeScript from messages: two places would parse engine messages. |
| Expression endpoints | `POST /expression-validations {configuration, expression, place}` → `200 {valid, type?, diagnostics[]}` (a bad expression is a valid request: 200 with diagnostics, not 422). `place` is one of `schedule_interval`, `schedule_start`, `schedule_end`, `schedule_repeats`, `scheduled_amount`, `triggered_amount`, `validation`, `constraint`. `POST /expression-vocabularies {configuration}` → `200 {variables[], account[], rates[], functions[], operators[]}`. Both in `api/openapi.yaml` with conformance tests. A configuration whose names do not build returns `422 configuration_invalid` from both. | One combined endpoint: the palette is needed before any expression exists and changes only with names. Putting the vocabulary in TS: it would not be checked against the engine. |
| Function table | `engine/src/configuration/vocabulary.rs` holds the built-in function table (name, parameters, returns, description) because the engine cannot list it. A Rust test compiles every entry against the captured environment with its arity (and checks `Exact` arities reject one more argument), so a crate upgrade that changes the registry fails the build. | A hard-coded TS list: unverified. |
| Renames | Positions, properties, dates, rates, schedule types, transaction types, scheduled and triggered transactions can be renamed. A rename rewrites every reference: configuration references (rules, schedules, triggers, instalment, `replay_minimums` keys), expressions (by token: `account . N` not preceded by `.`; `accountType . R .`), and the presentation document (label keys, overview positions and series, ledger `running:<position>`, opening sources keys, action property and transaction type, opening transaction type and choice options). A rename that collides with an existing name of the same kind, is `start_date`, or is not an identifier is refused with an inline message. The rewrite is a pure TS function over both documents using a TS port of the lexer. | Refusing renames of referenced names: renaming is the common need. Server-side rename: the editor owns unsaved drafts. |
| Removing a referenced name | Allowed; the check pass reports each dangling reference beside it. | Blocking removal: the user may be about to re-point the references. |
| Editor structure | The configuration panel becomes tabs: **Names** (positions, properties, dates, rates with a link to the rate editor, replay minimums, version fields, back-value days), **Schedules**, **Transactions** (transaction types with rules and validations, scheduled transactions, triggered transactions), **Instalment & constraints**, **Advanced (JSON)**. Same model as phase 1: one configuration object in state, immutable updates that keep unknown members, a JSON tab in sync, a debounced describe giving diagnostics. | One long form: too much on one screen. |
| Expression editor | `ExpressionEditor` (`src/components/studio/expression-editor.tsx`): a one-line `<input>`, a palette below it, a Validate button and a result line. The palette groups: Account (`account.<name>` for positions, properties, dates, `account.start_date`), Account type (`accountType.<rate>.get_rate(date, amount)` …), Variables (`value_date`, and `transaction.amount` only where allowed), Operators (`( ) + - * / % ^ == != < <= > >= && || ! ? :`), Functions (with signatures, title = description). Clicking inserts at the cursor, replacing the selection; a function or method inserts `name(p1, p2)` and selects `p1`. Validate (and blur, and 600 ms after typing stops) calls `/expression-validations`; the result line says "Valid · date" or shows the message with the expression echoed and the span wrapped in `<mark>`. The editor takes `place`, `value`, `onChange`, `vocabulary`, `configuration`, `pointer` (for diagnostics from the whole-configuration describe). | Rich editors (CodeMirror): a dependency and bundle weight for one-line formulas. |
| Recipe-adjacent places | The presentation recipe has no expressions (its sources are structured), so the expression editor appears only in the configuration editor. It is generic over `place` so later screens (account overrides) can reuse it. | — |
| Readable revision view | The Engine configuration panel grows: names lists, rates (already shown), schedules as sentences ("interest: monthly every 1 month from account.start_date + months(1) to account.end_date, no business-day adjustment"), transaction types table (Rules: "Credit principal, Debit accrued"; precision; frozen/internal; validations), scheduled and triggered transactions tables with expressions in `<code>`, instalment sentence, constraints table. Expressions are shown as code, not paraphrased. | Paraphrasing expressions: lossy and error-prone. |

## Units

Rust (`engine/src/configuration/`):
- `lexer.rs` — tokens with byte ranges (port of `safe-expr` `parse.rs:113-176`).
- `check.rs` — `check(configuration: &Value, calendars: &[String]) -> Vec<Diagnostic>`.
- `expressions.rs` — skeleton environment capture, `compile_one`, `type_of`, span mapping, `Place`.
- `vocabulary.rs` — function table and `vocabulary(&AccountType)`.
- Service and router: `/expression-validations`, `/expression-vocabularies`; `checked` calls `check` first.

TypeScript:
- `src/lib/expression-lexer.ts` — the same tokenizer.
- `src/lib/configuration-doc.ts` — types for the configuration (hand-written from the Rust model, since the OpenAPI schema types the configuration as a free object), `prune`, `EXPRESSION_PLACES` (pointer → place).
- `src/lib/configuration-edit.ts` — pure updates for every list and member.
- `src/lib/configuration-rename.ts` — `rename(configuration, presentation, kind, from, to)` → `{configuration, presentation} | {problem}`.
- `src/lib/configuration-note.ts` — "Names: added position fee; Schedules: changed interest; Transactions: …".
- `src/lib/configuration-summary.ts` — readable sentences.
- Components: `configuration-editor.tsx` (tabs and JSON sync), `names-editor.tsx`, `schedules-editor.tsx`, `transactions-editor.tsx`, `instalment-editor.tsx`, `expression-editor.tsx`, `configuration-summary.tsx`.

## Error handling

- Check-pass diagnostics show beside controls and in a Problems list, as in phase 1, with locations such as "Schedules › interest › start date".
- Expression validation failures that are transport errors show "Could not validate the expression." and never block typing.
- `engine_rejected` still shows its message as today.

## Testing

- Rust unit tests for the lexer, each check, span mapping, type checks per place, and the function table; conformance tests for both new endpoints and for `configuration_invalid`.
- `bun test` for the TS lexer, renames (including presentation rewrites and refusals), edits, note and summary.
- Playwright:
  1. Readable configuration: the mortgage revision shows the interest schedule sentence and the `interestAccrued` scheduled transaction expression without opening Advanced.
  2. Expression editor: on the mortgage edit page, clear the `interestAccrued` amount, build `account.principal * accountType.interest.get_rate(value_date, account.principal) / 365` by clicking tokens (typing only `365`), Validate → "Valid · number"; then break it (delete a closing parenthesis) → the error is shown with the offending span highlighted.
  3. Names and renames: rename position `accrued` to `accrued_interest`; the transaction rules, the expressions and the presentation labels follow; publish; open an account on the new revision.
  4. Schedules, instalment and constraints: change the interest schedule to MonthEnd and add a constraint on savings; publish; the revision page shows both.

## Delivery slices

5. Engine check pass, expression endpoints, OpenAPI, conformance tests (no visible UI change beyond better diagnostics on Validate).
6. Readable configuration view.
7. Expression editor and the Transactions tab (types, rules, validations, scheduled, triggered).
8. Names (with renames), Schedules, Instalment & constraints tabs.

Each slice: tests pass, rebase on `origin/main`, push to `main`, confirm the Pages run, verify on the live site.

## Out of scope

- Editing rate tiers here (the rate editor owns them; the Names tab links to it).
- Account-level override expressions (they can reuse the editor later).
- A static type checker for expressions.
