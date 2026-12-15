# Currency display: ISO codes, room for 15 digits, right alignment

## Problem

Money is formatted with `Intl.NumberFormat` `style: 'currency'`, which prints `$1,000.00`.
The overview tiles (`.metrics`) wrap the number onto two lines (`overflow-wrap: anywhere`), full-precision
amounts print every decimal the engine returns, and some full-precision amounts print as a raw decimal
with no currency at all (`formatAccountAmount(…, fullPrecision = true)` returns the input string).

## Requirements

1. Show the ISO 4217 code, never a symbol: `USD 1,000.00`, `USD -1,000.00`.
2. Every amount fits at least 15 integer digits, grouping, sign and code on one line:
   `USD -999,999,999,999,999.00`. On a 375 px viewport, horizontal scroll inside `.table-scroll` is fine;
   a number split across lines is not.
3. At most 6 digits after the decimal point anywhere. Money shows 2; full-precision money shows 2–6
   (trailing zeros past the second trimmed, rounded half away from zero at the sixth).
4. Every money amount is right-aligned with tabular figures: table cells and their headers, tiles,
   list rows, and inputs whose unit is currency.

## Where the currency comes from

Nothing new is needed in presentation documents. Every account snapshot carries `currency`
(`AccountView.currency`), and the Account Type configuration has `currency_default` / `currency_fixed`.
Studio previews already pass the revision's currency or fall back to `USD`. The formatter's default stays `USD`.

## Design

One module, `src/lib/account-money.ts`, owns all money and decimal formatting:

- `formatMoney(amount: string, currency = 'USD', options?: { precision?: 'standard' | 'full'; signed?: boolean })`
  → `CODE␣NUMBER` where `␣` is U+00A0 (no break between code and number), the sign sits on the number
  (`USD -12.50`, `USD +12.50` with `signed`). `standard`: exactly 2 decimals. `full`: min 2, max 6.
  Uses `Intl.NumberFormat('en-US', { style: 'decimal', … roundingMode: 'halfExpand' })` on the decimal
  string, so digits are not converted through a binary float. The code is upper-cased; an invalid code is
  shown as given rather than throwing.
- `formatDecimal(value: string, maxDecimals = 6)`: a plain number capped at 6 decimals (for full-precision
  positions whose unit is not currency, and for `percent`, `rate`, `number` unit values).
- `formatAccountAmount` and `formatPreciseAmount` are removed; their callers, plus `formatPositionAmount`
  (`src/lib/position-amount.ts`) and `formatUnitValue` (`src/lib/presentation.ts`), go through the two
  functions above. A full-precision posting or running position whose unit is currency (or unknown, in a
  posting table, where amounts are money) becomes `formatMoney(…, { precision: 'full' })`.
- `signedDifference` in `src/lib/comparison.ts` uses `signed: true` instead of prefixing `+`.

One component, `src/components/money.tsx`: `<Money amount currency precision? signed? />` renders
`<span className="money">…</span>`. JSX call sites that show an amount on its own (tiles, table cells,
list rows, `dd` values, Terms and Compare cells, studio revision comparison, forecast/solve summaries)
use it; string-only contexts (labels joined into sentences) call `formatMoney`.

CSS (`src/styles.css`):

- `.money { white-space: nowrap; font-variant-numeric: tabular-nums; }`
- `.numeric` (already right-aligned, tabular) also gets `white-space: nowrap`; headers of money columns
  keep `className="numeric"`.
- `.metrics`: tiles become `minmax(260px, 1fr)`, each `section` is an inline-size container and
  `strong` is `text-align: right; white-space: nowrap; font-size: clamp(14px, 6.5cqi, 30px)`, dropping
  `overflow-wrap: anywhere`. A 27-character monospace amount needs about 14.9 em, so it fits at the
  narrowest tile (≈226 px content at 14 px) and at 375 px (one tile per row).
- Money inputs (`account-actions.tsx`, `opening-form.tsx` fields whose unit is currency) get class
  `numeric-input`: `text-align: right; font-variant-numeric: tabular-nums`.

## Guard

`src/lib/money-guard.test.ts` (bun) scans `src/**/*.{ts,tsx}` (excluding tests and generated
`src/api/schema.d.ts`) and fails on `style: 'currency'`, `Intl.NumberFormat` outside
`account-money.ts`, `toFixed(`, or a template/string literal building `$` + amount.

## Tests

- Unit (`account-money.test.ts`): code prefix and NBSP; 15-digit integer part with grouping; negatives;
  `signed`; `full` precision trims to 6 and rounds half away from zero (`0.1234565` → `0.123457`,
  `-0.0000005` → `-0.000001`); standard rounds to 2; `formatDecimal` caps at 6.
- Existing unit tests that assert `$` move to codes.
- Chromium e2e (`e2e/currency-display.spec.ts`): credit-card overview tiles show `USD …`, are one line and
  right-aligned (computed `text-align`), and a tile filled with `USD -999,999,999,999,999.00` does not
  overflow at desktop and at 375 px; an Accounts list row amount is `USD …` and right-aligned; a
  posting-table amount column (cells and header) is right-aligned with `tabular-nums`.
- Existing e2e assertions on `$` amounts become `USD` amounts.

## Out of scope

Locale-specific grouping, currency-specific minor units (JPY with 0 decimals), and changing what currency
an account has.
