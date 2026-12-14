# Structured presentation editor design

Date: 2026-12-14
Status: approved for planning (decisions made autonomously, as requested; alternatives recorded below)
Builds on: [Account Type configuration](2026-12-14-account-type-configuration-design.md) and [Product Studio](2026-12-14-product-studio-design.md)

## Goal

Product Studio edits and shows an Account Type revision's presentation document without JSON. The editor gets structured controls for the opening recipe and for the labels, with a live preview of the real opening form and diagnostics beside the control they concern. The revision page reads as prose and tables. JSON stays available as an "Advanced (JSON)" tab in the editor and a collapsed "Advanced" section on the revision page.

Done means:

1. Every member of the presentation document can be edited without touching JSON.
2. The revision page reads without JSON (schedules and formulas of the engine configuration may stay JSON).
3. It is live on GitHub Pages and verified there.

## What exists today

- The presentation model is the Rust `engine/src/presentation/model.rs` (`Presentation`, `Opening`, `Field`, `Group`, `Source`, `TypeRef`, `OpeningTransaction`, `Step`, `Overview`, `Chart`, `ActionSpec`, `ActionInput`, `Ledger`, `Schedule`). `validate.rs` reports `Diagnostic {path, code, message}` with JSON Pointer paths; through `describeType` and publishing those paths are prefixed with `/presentation`. TypeScript types come from `api/openapi.yaml` (`AccountTypePresentation`, `AccountTypeDisplay`, `AccountTypeDescriptor`).
- `AccountTypeEditor` (`src/components/studio/account-type-editor.tsx`) has two JSON textareas (configuration, presentation), calendar binding selects, Validate (`api.describeType`) and Publish (`api.publishType` with `base_revision`, `calendars`, `note`).
- `AccountTypeRevision` prints the configuration and the presentation as `<pre>` JSON.
- `OpeningForm` (`src/components/opening-form.tsx`) renders an opening form from a resolved `AccountTypeDisplay`.

## Decisions

| Topic | Decision | Rejected alternatives and why |
|---|---|---|
| Source of truth in the editor | One JS object, the presentation document, held in React state. The structured tabs and the JSON tab are views of it. Structured edits are immutable updates that spread the object they change, so members the UI does not know survive. | Keeping JSON text as the truth and parsing on every keystroke: every structured control would re-serialise the whole document and lose the user's formatting anyway. |
| JSON tab sync | The JSON tab shows `pretty(document)` until the user types in it. Typing parses the text: a valid object replaces the document; invalid text keeps the last document, shows the parse error, and disables the structured tabs with a notice until the JSON parses. Switching back to a structured tab after a successful parse re-pretty-prints. | Two-way merge of partial JSON: no benefit for a demo. |
| Engine names | Pickers list positions, properties, dates, transaction types and calendars from the `descriptor` of the last successful describe of the current configuration (initially the base revision's). External transaction types come from `display.transaction_types[].external`. When describing with the document fails, the editor describes the configuration alone to refresh the names. | Parsing the configuration JSON in React: duplicates the engine's resolution of positions and modes. |
| Live preview | A debounced (400 ms) `api.describeType(configuration with bound calendars, document)`. A successful answer renders `<OpeningForm display preview />`; a failure keeps the last good preview, dimmed, under "Fix the problems to update the preview". `preview` disables submitting and shows a "Preview only" button. | Re-implementing resolution in TS: the engine already fills modes, layout and defaults. A fake form: would drift from the real one. |
| Diagnostics placement | Paths starting `/presentation` have the prefix stripped. A React context offers `errorAt(pointer)` (exact) and `errorsUnder(prefix)`. Each control declares its pointer, for example `/opening/fields/2/min`, and shows its message beside it with `aria-invalid` and `aria-describedby`. Every diagnostic is also listed in a Problems list at the top of the presentation panel with a readable location, so one no control shows is never lost. Diagnostics come from both the live describe and a failed publish. | Showing all diagnostics in one list: the user has to translate pointers. |
| Sources offered | Properties (decimal): `field` (decimal or integer fields), `fixed` (a decimal), `percent` of a field. Dates: `field` (date fields), `fixed` (a date), `opened_on`, `date_offset` from `opened_on` or a date field plus optional years, months and days, each a field or a constant. A nested source the picker cannot show (for example an offset from another offset) is shown as its summary with "Edit in Advanced (JSON)". | Arbitrary nesting in the UI: no bundled product needs it. |
| Field id renames | Changing a field id rewrites every reference: layout groups, sources at any depth, and a transaction type chosen by the field. Removing a field removes it from layout groups and leaves sources that named it in place, where validation reports them beside the source. | Silently deleting bindings: hides the consequence of a removal. |
| Empty values | Controls never write `null` or empty strings. Clearing an optional control deletes the key; a label map entry left as `{}` is deleted; an empty optional list (`layout`, `steps`, `fields`) is deleted. `presentation_version` stays 1. | Writing empty strings: the engine would accept "" labels and show blank text. |
| No document | A revision without a document shows "No presentation document — screens use engine names" and an "Add presentation document" button that starts `{presentation_version: 1}`. Advanced has "Remove presentation document". | Always sending a document: changes existing types' behaviour on republish. |
| Publish note | Generated from the difference between the base document and the edited one, unless the user typed a note: for example `Opening: renamed field Loan amount to Mortgage amount, added field Extra months, changed end_date; Labels: principal`. Joined with the calendar note by `; ` and cut to 200 characters with `…`. | A free-text note only: the history would read "—" for most edits. |
| Readable revision view | Recipe as sentences, labels and actions as tables, engine configuration as lists of positions, properties, dates and transaction types (with labels from the display). The JSON of both moves under one collapsed `<details>` "Advanced (JSON)". | Keeping JSON visible: the brief asks for a page that reads without it. |
| Configuration editor | Stays a JSON textarea. | Out of scope for this release. |

## Units

All logic that can be is a pure function in `src/lib`, tested with `bun test`. Components are thin.

- `src/lib/presentation-doc.ts` — type aliases from the OpenAPI schema (`Presentation`, `Opening`, `Field`, `Source`, `Step`, `ActionSpec`, …), `jsonPointer(...parts)` with `~0`/`~1` escaping, `prune(document)` applying the empty-value rule, `EngineNames` (`{positions, properties, dates, transactionTypes, externalTypes, calendars, modes, instalments}`) built from a descriptor and display.
- `src/lib/recipe-summary.ts` — `describeSource(source, context)` and `describeRecipe(opening, context)` returning `{offers, asks[], sets[], transaction?, then[]}` of plain strings; `context` gives field labels, currency and engine labels.
- `src/lib/presentation-edit.ts` — pure updates: `addField`, `removeField`, `moveField`, `updateField` (with id rename rewrite), `setSource(kind: 'properties'|'dates', name, source|undefined)`, layout group add/remove/rename/move and field membership, `setSteps`, `setOpeningTransaction`, label map `setLabel(map, name, patch)`, actions add/remove/move/update, overview, ledger, schedule setters. Each returns a new pruned document.
- `src/lib/presentation-note.ts` — `presentationNote(before, after)`.
- `src/lib/presentation-diagnostics.ts` — `presentationDiagnostics(diagnostics)` strips the prefix; `locate(pointer, document)` gives a readable location ("Opening › field Term › max") for the Problems list; `diagnosticsAt(list, pointer, deep)` picks a control's messages.

Components under `src/components/studio/`:

- `presentation-summary.tsx` — `RecipeSummary`, `LabelTables`, `ActionsTable`, `ScreensSummary` (overview, ledger, schedule), `ConfigurationSummary`.
- `presentation-editor.tsx` — tabs (radix `Tabs`): Opening, Labels, Advanced (JSON); JSON sync; diagnostics context provider; preview pane.
- `diagnostics-context.tsx` — context, `useDiagnostic(pointer)`, `<DiagnosticText>`.
- `use-describe.ts` — debounced describe hook returning `{display, descriptor, diagnostics, pending, error}`.
- `recipe-editor.tsx`, `field-table.tsx`, `source-picker.tsx`, `layout-editor.tsx`, `steps-editor.tsx` — the opening recipe.
- `labels-editor.tsx`, `actions-editor.tsx`, `screens-editor.tsx` — labels, actions, overview, ledger, schedule.

## Screens

### Revision page (`#/studio/account-types/<rev>`)

After Facts and Rates:

- **Opening** — "Offers: Forecast. Currency: USD (default)." then "Asks for: Loan amount (USD, required, at least 1), Term (years, 1–40, default 30)." then "Sets: advance = Loan amount; payment = 0; end_date = opening date + Term years." then "Opening transaction: Loan advance of Loan amount (live only)." then "Then: solves instalments from the opening date, adjusting the final instalment." Layout groups follow as "Form sections: Loan (Loan amount, Term)." Unit wording: currency shows the default currency code, percent shows `%`, years/months/days their word; `min`/`max` together read `1–40`, alone `at least 1` / `at most 40`; `fixed` reads `fixed at X`. Percent sources read `margin = Bonus margin ÷ 100`.
- **Labels** — tables Positions, Properties, Dates (Engine name, Label, Description, Unit), Transaction types (Engine name, Label, Description, Accrual). Engine names with no label show "—" in Label.
- **Screens** — Overview (featured positions, summary position, chart series), Actions table (Label, Kind, Placement, Target, Inputs), Ledger columns and default filters, Schedule columns and fixable.
- **Engine configuration** — lists: positions, properties, dates, transaction types, each "label (engine_name)".
- **Advanced (JSON)** — a closed `<details>` holding the configuration and presentation JSON.

Without a document: "No presentation document. Screens use engine names." replaces Opening, Labels and Screens.

### Editor (`#/studio/account-types/<rev>/edit`)

The configuration panel and calendar selects stay. The presentation panel becomes:

- Tab **Opening**: Modes (checkboxes over the type's modes), Currency (default select, optional fixed), Opening date default (today, a date, or none). **Fields** table, one row per field: id, label, type, unit, required, default, fixed, min, max, help, and options (value, label rows) for a choice; buttons Move up, Move down, Remove; "Add field". **Form sections**: title, member fields with order, add/remove sections, add a field to a section from the unplaced ones. **Engine properties** and **Engine dates**: one row per descriptor name with the source picker, "Not set" allowed. **Opening transaction**: none, a named external type, or chosen by a choice field; amount source. **Steps**: list of solve (from, adjust final) and advance (to) steps. **Calendars**: default calendars checkboxes when the type registers any. Beside it, **Preview**: the real opening form.
- Tab **Labels**: account type label and description; Positions, Properties, Dates tables (label, description, unit) over every descriptor name; Transaction types (label, description, accrual); Overview (featured positions as an ordered list with add/remove/move, summary position select, chart series rows); Actions (rows: id, kind, label, placement, transaction type or property where the kind takes one, inputs allowed by the kind with label, help, default, type, unit, convert); Ledger (columns ordered list from value_date, action_date, transaction_type, origin, amount and `running:<position>`, default origins checkboxes, show accruals); Schedule (columns from due_date, status, amount; fixable).
- Tab **Advanced (JSON)**: the textarea, labelled "Presentation document JSON" (existing tests and users keep working).

Accessible names follow "<Column> <row identity>", for example `Label for field loan_amount`, `Source for date end_date`, so tests and screen readers can target them.

## Error handling

- Describe and publish diagnostics are shown beside controls and in the Problems list. Publishing stays enabled: the server is the judge, as today.
- JSON syntax errors block the structured tabs and publishing, with the parse message.
- Describe network or 5xx failures show "The preview could not be updated" and keep the last preview.
- A stale base still answers 409 with the existing "Open the latest revision" link.

## Testing

- `bun test src` for every `src/lib` unit (TDD): summaries for the four bundled documents, each edit operation including id-rename rewriting and pruning, note generation, pointer escaping and diagnostic location.
- Playwright (`e2e/presentation-editor.spec.ts`), one test per slice:
  1. Readable view: the mortgage revision page shows "Asks for: Loan amount (USD, required, at least 1), Term (years, 1–40, default 30)", the labels table row for `principal`, and no visible JSON until Advanced is opened.
  2. Recipe editor: on the mortgage, rename the field label Loan amount to Mortgage amount, add an integer field Extra months (unit months, default 0), see the inline "No value of the opening uses the field" diagnostic beside it, bind `end_date` months to it, see the preview show "Mortgage amount" and "Extra months", publish with the generated note, and open an account on the new revision through the new form.
  3. Labels editor: relabel the savings position and an action, publish, and see the new labels on the revision page and an account page.
- The existing `e2e/studio.spec.ts` keeps passing (it edits the JSON tab).

## Delivery slices

1. Readable revision view.
2. Opening recipe editor with tabs, JSON sync, preview, diagnostics and generated note.
3. Labels, actions and screens editor.

Each slice: tests pass, rebase on `origin/main`, push to `main`, confirm the Pages run, verify on the live site.

## Phase 2

The engine configuration editor and the expression editor follow as slices 5–8 in [Account Type configuration editor](2026-12-14-account-type-configuration-editor-design.md).

## Out of scope

- A structured configuration (engine) editor in this phase (see Phase 2).
- Structured editing of the revision comparison page.
- New engine or REST behaviour: the editor uses `describeType` and `publishType` as they are.
