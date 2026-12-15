# Posting modal and readable Terms — design

Date: 2026-12-14. Standing approval for the design; no spec review gate.

## Problem

1. Posting a transaction on the account detail page opens an inline panel below the overview, then a
   second inline "Preview" panel with "Apply preview". The user wants posting in a modal dialog.
2. The Terms tab renders every item as one `A · B · C` line of equal size and weight: property rows,
   overrides, ~25 resolved rules and effective rates. It is hard to scan.

## 1. Posting modal

**Scope.** Every action whose `kind` is `post` (Purchase, Cash advance, Balance transfer, Payment on the
credit card; Deposit, Withdrawal, "Post transaction" on savings and other types). Other action kinds
(property, date, advance, forecast, solve, override) keep their inline panels unchanged.

**UI kit.** `src/components/ui/` has no dialog. Add `src/components/ui/dialog.tsx`, a shadcn-style wrapper
over `Dialog` from the existing `radix-ui` dependency (no new package): `Dialog`, `DialogContent`
(portal + overlay + content, focus trap, Escape, focus return), `DialogHeader`, `DialogTitle`,
`DialogDescription`, `DialogFooter`. Styled with Tailwind / `styles.css` tokens; full-width sheet with
scrollable body at 375 px.

**Behaviour.**
- Clicking a post action button opens the dialog. Title = the action label (e.g. "Payment");
  description = "Post to <account label>. Business date <date>." Fields are the existing `ActionFields`
  (labelled inputs, units, help).
- Footer: **Cancel** (closes, nothing posted), **Preview** (secondary; shows the projected postings
  inside the dialog's scrollable body, using the existing `PostingTable`), **Post** (primary, submit).
- Post: validates the form (`buildAction`), previews if there is no current preview for these inputs,
  then applies. Editing any field drops the current preview (as today).
- Errors (client validation, server diagnostics, revision conflict) render as `role="alert"` inside the
  dialog; the dialog stays open.
- On success the dialog closes, the account reloads into state, the history table shows the new
  posting, and focus returns to the action button that opened it (Radix restores focus to the element
  focused when it opened; the button must not be disabled at that moment).
- Escape and Cancel close it and return focus the same way. While busy, buttons are disabled.

**Code.** Extract `PostingDialog` into `src/components/posting-dialog.tsx`. It owns its form state,
preview and error, and receives `api`, `id`, `loaded`, `action`, `onPosted(record)` and `onClose`.
`ConfiguredAccountDetail` renders it when the selected editor's kind is `post` and no longer shows the
inline editor or inline Preview panel for that kind.

## 2. Readable Terms and detail sections

A small set of presentational components in `src/components/term-list.tsx`:

- `TermSection` — `<section aria-labelledby>` with an `h3` heading, an optional count, consistent
  vertical spacing between sections.
- `TermGroup` — `h4` subheading with a count, e.g. "Schedules (3)".
- `TermList` / `TermRow` — a `<dl>`-based grid: name (`dt`, bold) | badges (muted pill: kind, source) |
  value/detail (`dd`, right-aligned for numbers, `numeric` tabular figures). Stacks to two lines at
  ≤ 480 px so nothing overflows at 375 px.
- `Badge` — muted pill; a `tone` for "In effect" vs "Outside effective period".

**Terms tab layout** (in order):
1. **Account properties** — one row per property: label bold, active value right-aligned. The row stays
   a `<details>`: expanding shows the timeline as a nested list of `effective from` / value pairs. The
   summary text keeps the label and value, so existing behaviour (click to expand) is kept.
2. **Overrides** (only when present) — name bold, kind badge, period ("2027-02-10 to 2027-03-01
   (exclusive)" / "from 2027-02-10 onward"), status badge.
3. **Resolved rules** — grouped by kind in a fixed order: Schedules, Scheduled transactions, Triggers,
   Rates; each a subheading with the count. Each row: readable name bold, source badge ("Product" /
   "Account override").
4. **Effective rates** — each rate a subheading (readable name + source badge) over its tier table;
   rate column right-aligned.
5. **Calendar bindings** — unchanged table; the registered-calendar list becomes a TermList.

**Readable names.** `ruleLabel(display, kind, name)` in `src/lib/presentation.ts`: use a presentation
label when one exists for the same name (transaction types, properties, positions, dates), else
`displayModelName(name)`. The presentation document has no labels for schedules, scheduled transactions,
triggers or rate tables, so ids like `accrue_purch`, `alloc_1_int`, `bt_apr` stay humanised ids. This is
reported as a gap; adding rule labels to the presentation schema touches `engine/src/presentation/`,
which another session owns, so it is a follow-up.

**Money.** Values go through the existing `formatAccountAmount` / `formatUnitValue`; a parallel session
is changing that formatter to `USD 1,000.00`. No new formatter. New tests do not assert money strings.

**Product Studio readable view** (`studio/configuration-summary.tsx`): the Positions / Properties /
Dates / Transaction types / Rates / Schedules lists get the same `TermSection` heading with count and
`TermList` rows (label bold, model id as muted `<code>`). Tables there are already columnar and stay.

## Testing

- Chromium e2e (`e2e/posting-modal.spec.ts`): open Payment on the credit card → dialog has role
  `dialog` and title; focus is inside; Escape closes and focus returns to the Payment button; reopen,
  invalid amount shows an alert inside the dialog; post a valid payment → dialog closes, history has
  the posting, focus on the Payment button. Same post on a savings Deposit.
- Chromium e2e: Terms tab on the credit card has headings Account properties, Resolved rules, Effective
  rates and grouped subheadings with counts (e.g. `Schedules (3)`), and an override shows under
  Overrides. Property rows still expand.
- Existing e2e tests that post inline (`credit-card`, `smoke`, `workspace`, `keyboard`, `offline`,
  `presentation`, `narrow`) move to the dialog flow through a shared helper in `e2e/fixtures.ts`.
- 375 px check in `narrow.spec.ts`: no horizontal overflow on the Terms tab; the dialog fits.
