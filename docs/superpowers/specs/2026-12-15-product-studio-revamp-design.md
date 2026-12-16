# Product Studio revamp design

Date: 2026-12-15
Status: approved in brainstorming, awaiting spec review
Release: *Product Studio* (phase 3) in [PLAN.md](../../../PLAN.md)
Prototype: [Product Studio revamp prototype](https://claude.ai/artifact/HGhGorLMsvWM83no3vZVZv) (catalog, draft workspace, compare; private to the owner)
Replaces the UI parts of: [Product Studio](2026-12-14-product-studio-design.md), [Structured presentation editor](2026-12-14-structured-presentation-editor-design.md), [Account Type configuration](2026-12-14-account-type-configuration-design.md). Their REST resources, revision model and calendar bindings stay.

## Goal

Rebuild Product Studio so that a person who never reads JSON can create, duplicate and change an Account Type, including its rates, calendars, rules and presentation. The Studio guided tour drives the same screens step by step. The tour runs: duplicate the savings type, edit rate tiers, withholding and the payout calendar, validate, compare both revisions on the same inputs, publish, then open an account from the result.

## Why

- The editor is one long form. Engine-centric tabs stack bare labels, full-width inputs, floating delete icons and detached Rename buttons. Nothing is a table and nothing shows what a section contains.
- Rates, calendars and the configuration are edited on three pages that each publish their own revision. One product change therefore takes several revisions.
- Nothing exists before publishing. You can't validate and compare a change and then decide whether to publish it.
- Parts of the presentation document can only be written as JSON, which only an AI can realistically write by hand.
- There's no Duplicate, and there are no stable anchors for a tour.

## Decisions

| Question | Decision | Rejected |
|---|---|---|
| Scope | Workflow plus visual redesign of every Studio page: catalog, revision, editor, compare, calendars. | Tour enablers only; a full phase-3 rebuild (point-in-time inspection, file import/export, host extensions). |
| Drafts | **Browser-only**, in `localStorage`, autosaved. | A server-side draft resource: more REST and SQL for data that only ever lives in one browser's OPFS workspace anyway. No drafts: the tour could not compare before publishing. |
| Editor organisation | One **draft workspace** with a left section nav and a sticky action bar. Rates and calendars are edited inside the draft and published with it. | Restyled engine tabs; a wizard plus an expert mode. |
| Visual language | The app's existing tokens and components (panels, `Button`, Radix), with real layouts: editable tables, section cards, side panels, live previews. | A separate designer-tool look. |
| Build | **Rewrite** `src/components/studio/` from scratch. Keep `src/lib/*` helpers and their unit tests. | Moving the existing editors into a new shell; a schema-driven editor. |
| JSON | Read-only **View JSON** with Copy. Raw editing sits behind an "Edit JSON (advanced)" toggle, only as an escape hatch for a malformed document. | JSON as a co-equal editor. |
| No-JSON rule | Everything in the configuration and the presentation document can be authored without JSON. An e2e test proves it by building a type from nothing. | Structured editing for common parts only. |

## 1. Pages and routes

| Route | Page |
|---|---|
| `#/studio/account-types` | **Catalog.** A table of lineages: label, latest revision, revisions, accounts, and a *Draft* badge when this browser holds a draft for the lineage. Row actions are Open, Edit and Duplicate. The header holds **New Account Type**, which creates a `new` draft. |
| `#/studio/account-types/:rev?section=` | **Revision view.** The workspace layout in read-only mode, plus a history rail listing the lineage's revisions with notes. Header actions: **Edit as draft**, **Duplicate**, **Compare…** (pick another revision), **Open account**. When the revision is not the latest, a notice links to the latest. |
| `#/studio/drafts/:id[/:section]` | **Draft workspace** (§3). |
| `#/studio/drafts/:id/compare` | **Compare** the draft with its base revision (or any revision of the same lineage, for a duplicate the revision it was copied from) on the same opening inputs (§5). |
| `#/studio/compare?left=&right=` | The same compare view for two published revisions. |
| `#/studio/calendars` | **Calendar catalog**: lineage, latest revision, holidays count, and the Account Types bound to it. |
| `#/studio/calendars/:rev` | **Calendar revision**: month grid, a holiday table and weekend days, read-only, with **Edit in a draft of…** for each bound Account Type. |

Until the old Studio is removed, the new Studio sits behind a switch (`?studio=next` sets `localStorage['studio.next']`, `?studio=old` clears it; code in `studio-flag.ts`), because the new Studio is pushed and deployed before it is finished. With the switch off, every Studio URL behaves exactly as before this branch: the URLs the old Studio knew open it, and any other URL is an unknown path (the Accounts page).

Old routes keep working. `…/edit` opens (or creates) the lineage's edit draft. `…/rates` does the same and lands on the Rates section. `…/new` creates a new draft. Each redirects with `location.replace`. A revision's section is carried in the query (`…/:rev?section=rates`), not the path, because the old `…/rates` path must keep redirecting to the edit draft and view state a link should reproduce goes in the query (INFORMATION-ARCHITECTURE.md).

The top navigation keeps "Product Studio" with Account Types and Calendars.

## 2. Drafts

### Store

`src/lib/studio-drafts.ts` owns `localStorage["studio.drafts.v1"]`. That's a JSON object keyed by draft id:

```ts
type Draft = {
  id: string;                         // random hex
  origin: 'edit' | 'duplicate' | 'new';
  base_revision?: string;             // edit: the revision edited; duplicate: the revision copied (for compare only)
  configuration: Configuration;       // calendars stripped, as the editor works on them separately
  presentation?: Presentation;
  bindings: { name: string; revision: string }[];   // calendar revisions bound, in configuration order
  calendar_edits: Record<string, { base_revision: string; calendar: Record<string, unknown> }>;  // edited calendar bodies, by calendar name
  typed_rates?: Record<string, RateTable>;          // rate grids as typed, including unfinished text, by table name; ignored when assembling and publishing
  json_pending?: { configuration?: JsonPending; presentation?: JsonPending };  // JSON text typed in the JSON section but not yet applied
  note?: string;                      // user note; when absent the suggested note is used
  updated_at: string;
};
```

- Every change writes the draft back, debounced by 300 ms and flushed on `pagehide`. Leaving a draft never loses work (unfinished rate text and unapplied JSON text are saved in the draft too), so the app-wide unsaved-changes guard was removed.
- A lineage has at most one `edit` draft. **Edit** opens it if it exists.
- **Duplicate** opens a dialog asking for a new configuration name and label, then creates a `duplicate` draft. The name is the lineage, so it must not match an existing lineage. It publishes without `base_revision` and starts a new lineage at revision 1.
- **New** starts from an empty configuration and an empty presentation document, with `origin: 'new'`.
- **Discard** deletes the draft after a confirm.
- Entries that don't parse are dropped, with a one-time notice in the catalog.

### Assembling a draft

`assembleDraft(draft, calendarRevisions)` in `src/lib/studio-drafts.ts` returns the configuration the engine sees: `withBoundCalendars` with each bound calendar's body, replaced by `calendar_edits[name]` when present. Validate, Compare and every preview use it.

### Validate

**Validate** calls `describeType(assembled, presentation)`. The result goes to two places:

- The sticky bar shows *Valid* or *N problems*.
- Each diagnostic is routed by its JSON pointer to the section and field it names. `lib/configuration-diagnostics` and `lib/presentation-diagnostics` do the mapping. The section nav shows a count per section, and the field shows the message under it. A pointer that no field claims is listed in the bar's problem popover.

Validation also runs automatically, debounced by 800 ms after each change. The **Validate** button forces a run and opens the problem popover.

### Publish

1. For each `calendar_edits` entry, `POST /calendar-revisions` with its `calendar` body and `base_revision`, and collect the new ids. A `409` stops here: "Calendar *X* changed since you started; reload its latest into the draft?"
2. `POST /account-type-revisions` with the assembled configuration (calendars stripped), the presentation, `base_revision` for `edit` drafts, `calendars` (the bound and newly published ids), and the note.
3. On success, delete the draft and go to the new revision view, with a success banner and **Open account** emphasised.
4. A `409 revision_conflict` keeps the draft and shows "Revision N is now the latest" with *Compare with N* and *Rebase draft on N*. Rebasing sets `base_revision` to N and keeps the draft's content.
5. If step 2 fails after step 1 published calendars, the draft records the new calendar ids as its bindings and drops those `calendar_edits`, so a retry doesn't publish them twice. The error says the calendar revisions exist and are not yet used.

The note defaults to `joinNotes` of `calendarNote`, `configurationNote` and `presentationNote` against the base, and is editable in the publish dialog.

A draft whose `base_revision` no longer exists, for example after a workspace reset, opens with a banner: *Keep as a new Account Type* (asks for a new name, then makes a new draft with origin `new` and no `base_revision`) or *Discard*.

## 3. Draft workspace

Layout: page title (label, lineage, the *Draft of revision N* or *New* chip), a left section nav with diagnostic counts, the section body, and a **sticky action bar** at the bottom. The bar shows the draft state (*Saved · Valid* / *N problems*), **Validate**, **Compare**, **Publish…** and **Discard**. On narrow screens the nav becomes a select at the top, and the bar stays.

Sections:

| Section | Content |
|---|---|
| **Overview** | Identity card: name (read-only for `edit` drafts), label, description, version, compatible versions, max back-value days. Three editable tables. **Positions**: name · label · unit · replay minimum · ⋯. **Properties**: name · label · unit · ⋯. **Dates**: name · label · ⋯. Renaming edits the name cell and propagates through the configuration and the presentation via `lib/configuration-rename`. ⋯ holds Delete. If anything still uses the name, Delete is disabled and the menu says what uses it. |
| **Rates** | One card per rate table, with Add, rename and delete. Its effective dates are tabs, with an *Add effective date* tab that copies the latest tiers. The tier grid is From · To · Rate %. A new tier's From is the previous To. The **rate preview** takes a balance and a date and shows the tier and rate that apply, computed client-side from `lib/rate-tables`. |
| **Schedules & calendars** | **Schedule types** table: name · frequency · interval · start · end · business-day adjustment · calendar. Selecting a row opens a side panel with every field; expressions use the expression editor. **Calendars**: one card per bound calendar, with a revision picker and **Edit holidays**, which opens the month grid and holiday table and records a `calendar_edits` entry. **Add calendar** binds an existing calendar lineage or creates a new one. The **schedule preview** lists the next 6 dates of the selected schedule from a chosen start date, with this draft's calendars and adjustment applied (client-side, `lib/calendar-days`). |
| **Transactions & rules** | **Transaction types** table: name · label · accrual · external · ⋯. **Rules**: scheduled and triggered transactions as cards, each reading "On *schedule/trigger* → post *type* of *amount expression* to *position*", with filters by type and kind. Selecting a card opens a side panel editing every field; expressions use the expression editor with pickers for positions, properties, dates, rates and calendars, and show a live evaluation where the vocabulary allows. |
| **Instalment & constraints** | Instalment card: off/on, and when on every field of the engine's `instalment` object, as labelled inputs and expression fields. Constraints table. Override steps. |
| **Opening form** | Left: modes (checkboxes limited to the modes `describe` offers), currency default/fixed, opened-on default, field groups, and the **fields** table (id · label · type · unit · required · min/max · default · group), with a side panel for choice options and help. **Property sources**: one row per property with *comes from* field / fixed value / formula. **Opening transaction**: type and amount source. **Steps**: an ordered list with add, reorder and remove and a side panel per step. Right: a **live preview** rendering the real `OpeningForm` from the draft's `describe` display. |
| **Account screen** | **Overview**: featured positions (pick and reorder), summary position, summary instalment label, chart. **Actions**: list of kind · label · transaction type · placement, with add, reorder and remove. **Ledger**: column checklist with order, default origins, show accruals. **Schedule**: columns, fixable. Right: a **live preview** of the account overview, action buttons and posting table, rendered with the real components on a sample account opened in memory from the preview form. It opens the sample through §5's draft compare. |
| **JSON** | Read-only configuration and presentation panes with Copy. "Edit JSON (advanced)" switches a pane to an editable code field with Apply and Revert. While the text doesn't parse, Apply is disabled and the other sections keep the last applied draft. |

Labels and units live next to the thing they label. There is no separate Labels section.

### Read-only mode

The revision view renders the same section components with `readOnly`. Inputs become text, add, remove and rename disappear, and previews stay. Editor and viewer can't drift apart, and the tour can point at the same anchors in both.

### Shared primitives

New, in `src/components/studio/ui/`:

- `SectionCard`: title, one-line summary, header actions, empty state.
- `EditableTable<Row>`: inline cells, an add row, a row menu, per-cell diagnostics. Enter commits a cell and never submits a form. Arrow keys move between cells.
- `InlineName`: name cell with rename and propagation.
- `SidePanel`: right-hand detail editor, and a sheet on narrow screens.
- `DiagnosticBadge`, `ProblemPopover`, `StickyActionBar`, `StudioNav`.
- `ExpressionField`: wraps the expression editor and its vocabulary.

## 4. Tour anchors and drivers

Every control the Studio tour may point at carries a `data-tour` role key. Anchors name roles, never CSS, and don't depend on labels:

| Area | Anchors |
|---|---|
| Catalog | `studio:new`, `studio:row:<lineage>`, `studio:edit:<lineage>`, `studio:duplicate:<lineage>` |
| Calendars catalog | `calendar:<lineage>:day:<yyyy-mm-dd>` (month grid on a calendar revision page), `studio:calendar:<calendar lineage>` (a row of the calendars catalog), `studio:calendar-edit:<type lineage>` (the button on a calendar revision page that edits the calendar in a draft of that Account Type) |
| Duplicate dialog | `studio:duplicate-name`, `studio:duplicate-label`, `studio:duplicate-confirm` |
| Workspace | `studio:nav:<section>`, `studio:draft-state`, `studio:validate`, `studio:compare`, `studio:publish`, `studio:publish-confirm`, `studio:discard` |
| Rates | `rate:<table>`, `rate:<table>:date:<yyyy-mm-dd>`, `rate:<table>:tier:<n>:from|to|rate`, `rate:<table>:add-tier`, `rate:<table>:preview` |
| Schedules & calendars | `schedule:<name>`, `calendar:<name>`, `calendar:<name>:edit`, `calendar:<name>:default`, `calendar:<name>:day:<yyyy-mm-dd>`, `schedule:<name>:preview` |
| Transactions & rules | `transaction-type:<name>`, `rule:<name>`, `rule:<name>:amount` |
| Overview | `position:<name>`, `property:<name>`, `date:<name>` |
| Compare | `compare:form`, `compare:through`, `compare:run`, `compare:diff`, `compare:side:left`, `compare:side:right` |
| Revision view | `studio:open-account`, `studio:edit-draft`, `studio:duplicate`, `studio:compare` (the Compare with select) |
| Section cards | `transaction-types`, `rules`, `schedules`, `instalment`, `constraints`, `opening-general`, `opening-groups`, `opening-steps`, `opening-fields`, `opening-sources`, `screen-overview`, `screen-ledger`, `screen-schedule`, `screen-actions`; opening field rows carry `opening-field:<id>` and steps `step:<index>` |

`src/components/studio/tour-drivers.ts` exports drivers that perform a step through the same handlers the controls use. Each resolves once the UI has settled:

`duplicate(lineage, name, label)`, `openSection(section)`, `setRateTier(table, date, n, field, value)`, `addEffectiveDate(table, date)`, `setRuleAmount(rule, expression)`, `toggleHoliday(calendar, date)`, `validate()`, `compare(form, through?)`, `publish(note?)`, `openAccount()`.

"Settled" means: the draft is saved, validation is done, the comparison is shown, or the hash has changed. The tour spec will add `studio-*` screens and step kinds that call these drivers. This spec only promises the anchors and drivers.

## 5. Compare and preview with a draft

Compare and the Account screen preview need the engine to open a configuration that isn't published. That's one backend change.

- `ComparisonRequest.left` and `.right` each accept either a revision id (string, as today) or `{draft: {configuration, presentation?}}`, where `configuration` is the assembled configuration with calendar bodies embedded. A draft side is described and opened in memory like a revision. Nothing is stored. Its `product_revision` in the response is `null` and its `number` is `null`.
- An invalid draft returns its side with `error` (`code`, `detail`, `diagnostics`), as a rejected opening does today. An unknown revision id is still `404`.
- `changes` diffs the draft's `{configuration, presentation, calendars}` against the other side as today. A draft side has no calendar bindings (`calendars: []`). Its calendar bodies are embedded in its configuration, so holiday changes show under `/configuration/calendars/<name>/…`.
- The Account screen preview calls compare with the same draft on both sides and shows the left snapshot. That reuses the one endpoint, so no preview endpoint is added.

Files: `engine/src/service.rs` (comparison), `engine/src/router.rs` request parsing, `api/openapi.yaml` (`ComparisonRequest`, `ComparisonSide` with `oneOf`), `src/account-api.ts` (`compareTypes(left: string | DraftSide, right: string | DraftSide, …)`), and the in-worker client.

The compare view: the opening form (prefilled from the presentation's defaults, and editable), a *through* date when either side offers live mode, **Run**, then the configuration diff grouped by section (with rate changes shown as tier tables, not pointers), then the two sides' positions and ledgers aligned side by side with differences highlighted. A side whose opening fails shows its error in place.

## 6. Live and forecast modes

Studio has no mode logic of its own. The modes it offers come from `describe` (`descriptor.modes`, `display.opening.modes`) and, for a draft that doesn't describe yet, from `draftNames` in `src/lib/presentation-doc.ts`. The live-switch plan (`docs/superpowers/plans/2026-12-15-live-instalment-accounts.md`) makes both return `["live","forecast"]` for every type, instalment types included. The opening-form editor lets any step sit in either mode when the engine allows it. Compare shows *through* whenever a side offers live mode.

## 7. Errors

| Case | Behaviour |
|---|---|
| Draft base revision missing | Banner: *Keep as a new Account Type* / *Discard*. |
| Base no longer latest | Warning chip in the bar before publishing; `409` handling as in §2. |
| Calendar changed since the edit began | Step 1 of publish stops, and the user is offered a reload of that calendar into the draft. |
| `describe` fails to reach the worker | Bar shows *Couldn't validate*, with Retry. The draft is unaffected. |
| Corrupt `localStorage` | Bad entries dropped, with a notice. |
| JSON escape hatch text invalid | Apply disabled, message under the pane, and the other sections keep the last applied draft. |

## 8. Testing

- **Unit (bun):** the draft store (create, edit, duplicate, one edit draft per lineage, dropping corrupt entries, flush), `assembleDraft`, the rate preview, the schedule preview with calendars and adjustment, diagnostic routing to sections, and the driver settle conditions.
- **Rust:** compare with a draft side (valid, invalid → side error, other side unknown → 404, draft vs revision diff), and the OpenAPI conformance test.
- **e2e (Playwright), rewritten:** `studio.spec.ts` (catalog, revision view, edit and publish, conflict), `configuration-editor.spec.ts` (each section's tables and side panels), `presentation-editor.spec.ts` (opening form and account screen with previews), and the Studio parts of `unsaved-guard.spec.ts`, `narrow.spec.ts`, `calendar-layout.spec.ts` and `offline.spec.ts`.
- **e2e, new:**
  - `studio-no-json.spec.ts` builds a new Account Type from nothing without opening the JSON section: positions, a rate table, a schedule with a calendar, a deposit and an interest rule, the opening form, the account screen. It then publishes and opens an account.
  - `studio-walkthrough.spec.ts` plays the future tour path with the drivers on tiered savings: duplicate, edit a rate tier, edit a rule's amount, toggle a holiday, validate, compare, publish, open an account. It checks every anchor in §4 that the path uses.

## 9. Out of scope (follow-ups)

- Giving the savings product a withholding rule and a payout calendar for the tour. That belongs to the Studio tour work.
- The tour's Studio scenario, its document and its player step kinds.
- Point-in-time rule inspection, JSON file import/export, host extensions (Goal Saver loyalty).
- Server-side drafts and sharing drafts between browsers.

## 10. Overlap with the live switch

The live-switch plan changes `engine/src/accounts.rs` `describe` modes, `presentation/{model,recipe,resolve}.rs`, `src/lib/presentation-doc.ts:75` (`draftNames` modes), the bundled presentation documents (modes and an `advance` action), and the account screens. Studio's rewrite touches none of those files. The exception is `engine/src/service.rs`: §5 changes `compare` (around line 1007), and the live plan changes `comparison_outcomes` (lines 469–499) in the same file. These are separate functions, but whichever lands second rebases. The rewritten opening-form editor must be built and tested after the live switch lands. Its tests assume instalment types offer `live`.
