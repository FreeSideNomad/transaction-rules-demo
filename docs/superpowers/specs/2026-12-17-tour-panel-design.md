# Tour instructions in a docked panel

## Problem

Every guided tour, account tours and the Studio build tours alike, shows its step as a floating card placed
just below the step's target. The card often lands on the very fields the step asks for: on "Build a savings
account", step 4 of 15, it covers the Add rule controls next to the spotlit Transaction types section, and on a
phone it is docked over the lower part of the screen, where the page simply runs on underneath it.

## Decision

The tour's instructions live in a panel of their own, docked to the edge of the window. While a tour runs, the page
scrolls in the space that is left, so no page content is ever under the panel, whatever it is or how far it scrolls.

A prototype (CSS injected into the running app at 1440, 1280, 1180, 1024 and 375 px wide) settled the shape:

| Width | Panel | Page |
| --- | --- | --- |
| 1200 px and wider | A full-height column on the right, 340 px wide | Everything to its left |
| Below 1200 px | A sheet across the bottom, as tall as its content, at most `min(45dvh, 360px)`; its text scrolls inside it, its buttons stay in view | Everything above it |

At 1024 px a right column left the Studio's two-column editor too narrow, so it pushed its own controls under the
panel. Below 1200 px the bottom sheet keeps the full width for the page.

## How the page makes room

`TourOverlay` marks the document while its panel shows (`html[data-tour-panel]`) and keeps the panel's measured
height in `--tour-dock`, as it does today. CSS does the rest:

- `html[data-tour-panel]` stops scrolling (`overflow: hidden`), and `body` becomes the page's scroll container: at
  1200 px and wider it is `calc(100% - 340px)` wide, below it is `calc(100dvh - var(--tour-dock))` tall. The page's
  visible area then ends exactly at the panel. A tall section, a wide table and a long ledger all scroll inside that area.
- The sidebar, which is sticky and as tall as the window, is as tall as the body instead.
- Overlays that use the whole window move out of the panel's way: the Studio's bottom sheet (`.studio-sheet`) sits
  on top of the tour sheet, no taller than the room left above it, and a dialog is centred in the space beside the
  panel. While a dialog or sheet is open the panel drops beneath every modal backdrop; menus and popovers open above
  the panel.
- Moving the scroll between the window and the body keeps the reading position: the overlay copies `scrollY` into
  the body when the panel opens and back when it closes. The app's scroll-to-top on a new route resets both.

## Spotlight and scroll into view

- The spotlight is unchanged: a fixed box around the target, dimming the rest. The panel sits above the dimming, so it
  stays readable.
- On each step the overlay scrolls the target into view inside the body: `block: 'nearest'`, or `block: 'start'` when
  the target is taller than the visible area, so its start is in view.
- The Studio's sticky action bar stays sticky beside a right-hand column. Above a bottom sheet it stops being
  sticky and ends the draft, so it does not take up the little room the page has left. The publish step scrolls it
  into view like any other target.

## Focus and keys

- The panel is a complementary landmark, `<aside aria-label="Guided tour">`, no longer a non-modal dialog. Its step
  text is still a polite live region.
- Each step moves focus to the panel (`preventScroll`), as the card does now; Enter on the panel plays Next; Escape
  exits, except in a field outside the panel and while a publish is under way; Back, Next, Reset scenario and Exit
  are the same buttons.
- While a dialog is open it has the screen: the panel stays where it is, under the dialog's backdrop
  (`data-aside` lowers it beneath the overlay rather than hiding it), and focus stays in the dialog.

## Opening and closing

The panel opens when a tour starts, or when a reload finds a tour in progress, and it closes on Exit, Finish or
Escape. When it closes, the page gets its full width and height back, at the same reading position. A tour that
could not load shows its reason and an Exit button in the same panel.

## Out of scope

Collapsing the sheet to one line, resizing the panel, and remembering a hidden panel. The panel is always open while
a tour runs.

## Testing

- New Playwright spec `e2e/tour-panel.spec.ts`: it walks every step of every tour, at the desktop project's own
  viewport and at 375 x 812. At each step it waits for the target and checks two things. The part of the target inside
  the page's visible area is not empty, and it does not intersect the panel's box. The visible area is the body's
  client box while a tour runs.
  Red on today's floating card; green with the panel.
- The existing narrow-dock test in `e2e/tour.spec.ts` checked that the docked card left room below the content.
  It now checks that the page's visible area ends at the sheet's top, and that the end of the page can be scrolled
  into view above it.
- Tests that looked the card up as a dialog look up the complementary landmark instead.
- All existing tour, Studio tour and narrow-layout specs stay green in Chromium and Firefox, and WebKit in CI.
