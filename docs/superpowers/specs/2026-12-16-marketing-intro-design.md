# Marketing intro design

Date: 2026-12-16. Status: approved in brainstorming. The prototype is the [Marketing intro prototype canvas](https://claude.ai/artifact/HAmK7pCkqWjaqZ21vrTZ1p). It precedes the [guided tours](2026-12-15-guided-tour-design.md) and the [Studio walkthroughs](2026-12-16-studio-walkthroughs-design.md), and hands off to them.

## Goal

A first-time visitor to the Pages site sees a short, upbeat intro before the app. It sells the value of the transaction-rules engine in business terms. It introduces the four concepts that the guided tours demonstrate, and it ends by handing off to those tours. It says plainly that this is a fully working application. It mentions the technology only at the end, as an interesting fact: the real Rust engine is embedded in the page as WebAssembly and keeps its books in SQLite on the visitor's device.

## Decisions

| Question | Decision |
|---|---|
| Placement | A full-screen overlay above the app. It is not a route. It plays while the workspace seeds underneath. |
| When it plays | On the first visit, unless a guided tour is in progress. The **Intro** link in the top bar replays it. |
| Length | Six scenes: a hook, four concept pages, and a finale. This replaces the original 3-page limit, at the user's request, so that each tour concept gets a business page. |
| Pacing | Scenes advance on their own. Visitors can pause, go back, go forward, skip or press Esc. The finale waits for the visitor. |
| Lead | Business value comes first. Technology appears only in the finale's "Under the hood" strip, which never says "hack". |
| Figures | No performance figures. Where the copy states a fact (a tour's dates or behaviour), it comes from the shipped tour documents. |
| Music | "Easy Lemon" by Kevin MacLeod (incompetech.com), CC BY 4.0: a shortened excerpt committed to the repo, with the licence in `LICENSES/`. It is silent by default and loads only when the visitor turns sound on. |
| Tours | The finale and the concept pages read `GET /tours`. Product Studio tours appear when the Studio walkthroughs ship them. |
| Look | A fresh palette on a mint-white ground (below), deliberately unlike the app's blue-gray. It uses the app's own font stack and loads no web fonts. |

## 1. Scenes

The copy below is final and matches the prototype canvas. Scene durations apply only while the intro plays with motion allowed.

| # | Scene | Auto-advance |
|---|---|---|
| 1 | Hook | 21 s |
| 2 | Backdating | 27 s |
| 3 | Forecasting | 27 s |
| 4 | Account rules | 27 s |
| 5 | Products as data | 27 s |
| 6 | Finale | none; it waits |

### 1. Hook

- Badge: **Not a mock-up: every figure is real**
- Headline: **Post yesterday. Forecast tomorrow.** then, in teal, **Launch products without code.**
- Body: "transaction-rules is a ledger engine for savings, mortgages, cards and loans. It stays right to the cent when history changes, and it can tell you what happens next."
- Right side: four tiles in a 2×2 grid, one per concept, in the concept's colour: `01 Backdating`, `02 Forecasting`, `03 Account rules`, `04 Products as data`. Each tile is a button that jumps to its scene.

### 2–5. Concept pages

Every concept page uses one template:

- a badge `0N · Name` in the concept's colour;
- the headline;
- the body;
- three points with check marks;
- a panel in the concept's colour that holds:
  - a title;
  - illustration rows, each with a label and a note, and no amounts;
  - a dark tour row: "Guided tour · {title}" with a **Start this tour** button (section 3).

| Scene | Colour | Headline | Body | Points | Panel title, then rows | Tour |
|---|---|---|---|---|---|---|
| Backdating | mint `#2EE6B0` | Money that arrives late still lands on the right day. | A payment file arrives two weeks late; a correction comes after month-end. Post it with its true value date. | Interest and fees re-accrue from the value date. · Closed days keep their postings, so statements already sent stay true. · Every difference is a dated adjustment you can trace. | What the ledger shows: Deposit, *value 18 Dec · posted 31 Dec*; Interest adjustments, *one per affected day*; Closed postings, *unchanged* | `tiered-savings-backdate` |
| Forecasting | sky `#8FD3FF` | Every live account knows its future. | A customer asks "what if?" Answer while they wait: the account projects itself forward from today. | Fix a payment, take a payment holiday or extend the term. · The engine re-solves what is left; paid instalments never move. · Business-day calendars move due dates the way your bank does. | What the schedule shows: Fixed payment, *15 Mar 2027*; Payment holiday, *15 Jun 2027*; Due on a Saturday, *moves to Mon 17 May*; Remaining instalments, *re-solved* | `calendar-mortgage-future` |
| Account rules | sun `#FFE27A` | Make an exception without a new product. | Goodwill waivers, negotiated rates, a fee holiday: give one account its own dated terms. | A rule applies for its effective period, then ends on its own. · Compare the account with its untouched twin, side by side. · Payments follow the product's waterfall, posting by posting. | What the account shows: Late fee, *waived 31 Dec – 1 Feb*; Twin account, *charged as usual*; Payment, *interest → fees → purchases* | `credit-card-waiver` |
| Products as data | coral `#FF7A59` (ink `#2A0E05`) | Launch a product without a release. | Savings, mortgages, cards and loans are Account Types: positions, rates, schedules and rules, described as configuration. | Build one in Product Studio and open an account on it straight away. · Revisions are versioned; existing accounts keep the terms they opened with. · Every product in this demo, from checking to treasury sweep, is configuration. | What an Account Type holds: Positions, *balance, accrued interest*; Rates, *tiered, effective-dated*; Schedules, *on a business-day calendar*; Revision 2, *published* | every tour with `kind: "studio"` |

The dated rows repeat facts from the shipped tour documents and PLAN.md:

- **Backdating:** a deposit valued 2026-12-18 at business date 2026-12-31.
- **Forecasting:** 6,000 fixed on 2027-03-15, a zero payment on 2027-06-15, and the 15 May 2027 payment due on Monday 17 May.
- **Account rules:** the waiver runs 2026-12-31 to 2027-02-01, and the payment waterfall goes interest, fees, purchases.

If a tour document changes these, update the copy with it. A unit test checks the dates against the tour documents (section 6).

### 6. Finale

- Headline: **Don't take our word for it.**
- Body: "Pick a guided tour. It opens its own account, and you watch the engine do the work."
- Tour cards, one row on desktop:
  - Each account tour gets a card with its concept tag (colour and name), its title and summary from `GET /tours`, and **Start · N steps**.
  - All Studio tours share one card, tagged **Products as data**, titled **Build a product in Product Studio**, with the summary "Design a savings product or a term loan, publish it, open an account." It holds one start button per Studio tour, labelled with the tour's title.
  - Unknown tours get a card with no tag.
  - Cards come in `order` from `GET /tours`, with the Studio card last.
- Under the hood, a dark strip: "**Under the hood:** a high-performance Rust core with exact decimal arithmetic. The full engine is embedded in this page as WebAssembly and keeps its books in SQLite on your device. There is no server; nothing is simulated." It carries an **Explore on my own** button.
- Credit line, always shown, in small type, with "CC BY 4.0" linking to the licence: "Music: "Easy Lemon" Kevin MacLeod (incompetech.com), CC BY 4.0, shortened".

## 2. Overlay and controls

- **Layering.** The overlay is portalled into `document.body` (z-index 80, above the tour card) as a full-viewport `role="dialog"` with `aria-modal="true"`, labelled by the current scene's headline. While it is open, `#root` gets `inert`.
- **Top bar.** Shows the brand mark and "Transaction Rules", a sound toggle whose label names the current state, **Sound off** or **Sound on**, and **Skip intro · Esc**.
- **Bottom bar.** Holds the following controls:
  - **Back**;
  - **Pause / Play**, whose label names the action;
  - a six-segment progress bar, where the current segment fills over the scene's duration;
  - an `N / 6` counter;
  - **Next**, which reads **Replay** on the finale.
- **Keyboard.** The controls follow normal tab order, and focus is trapped in the overlay. Keys are handled on the document while the intro is open, so they work wherever focus is, and Esc never reaches a guided tour behind a replay. If a scene change removes or disables the focused control, focus moves to Next. Esc skips. ArrowLeft and ArrowRight go back and forward when focus is not in a text field. Space on the Pause button pauses, as any button does. There is no global Space handler.
- **Timer.** A scene timer advances to the next scene and stops at the finale. Back, Next and the hook tiles restart the timer for the scene they land on. Pause stops it, and Play resumes it from where it stopped. The timer also stops while the tab is hidden (`visibilitychange`).
- **Announcements.** When the scene changes, focus stays where it was. A polite live region announces "Scene N of 6: {headline}".
- **Motion.** Each scene's blocks rise in with a stagger of 0.6 s each and 0.15 s delays. Under `prefers-reduced-motion: reduce` nothing animates, the intro starts paused with no auto-advance, and the Pause control is hidden.
- **Phone layout.** Below 640 px:
  - The hook's tiles go under the copy.
  - A concept page drops its illustration rows and keeps the headline, body, points and the tour row.
  - The finale's cards stack in one column, with the scene scrolling inside the overlay.
  - The top bar shows icon-only sound (`aria-label`) and **Skip**.
  - Every control stays at least 44 px.
  - It must work at 375 px wide.
- **Palette.**
  - Ground `#F3FBF7`.
  - Ink `#0E2A3B`.
  - Body text `#2F4A5C`.
  - Muted text `#4A6476`, which is 5.6:1 on the ground.
  - Teal: button fills use `#00806A`, where white text is 4.9:1. `#00A57F` is for non-text accents (the progress bar, the check marks) and for the hook's 60 px accent line, which as large text needs 3:1 and gets 3.3:1.
  - Lines `#CFE9DE`.
  - The concept colours from section 1.
  - All text meets 4.5:1.

## 3. When it plays, and the hand-off

- **Storage.** `localStorage['intro-seen'] = '1'` is set whenever the intro closes: by Skip, Esc, Explore on my own, Open Product Studio, or starting a tour.
- **Autoplay rule** (pure function `shouldAutoplay`). The intro plays on load when all of these hold:
  - `intro-seen` is absent;
  - no tour is in progress (`readProgress` returns nothing);
  - the page is not driven by automation (`navigator.webdriver` is false), unless `localStorage['intro-autoplay'] === '1'`, which the intro's own e2e tests set.
- **Workspace.** The overlay opens at once, while the workspace seeds. Until `onWorkspaceStatus` reports `ready`, each concept page's tour row shows a disabled "Getting the demo ready…" button and the finale shows "Getting the demo ready…" in place of the cards. If the workspace is locked or fails, the intro treats the tours as unavailable (section 3, Tours list load), and the closing buttons reveal the app's existing workspace message.
- **Start a tour.** A **Start** button closes the intro, marks it seen, goes to `#/accounts` and calls `useTour().start(id)`, the same entry point the tour list uses. A Studio tour starts by whatever path `start` provides for `kind: "studio"`. The intro adds nothing tour-specific. If leaving the current page asks about unsaved changes and the visitor declines, no tour starts. If `start` rejects, the intro host shows the error in a dismissible alert at the top of the page.
- **Concept page tour row.**
  - If the concept's tour exists, **Start this tour** starts it as above.
  - Products as data with no Studio tour: the row reads "Product Studio" and offers **Open Product Studio**, which closes the intro, marks it seen and goes to `#/studio/account-types`.
  - Any other concept whose tour is missing hides its row.
- **Replay.** The top bar gets an **Intro** link before **Tour**. It opens the overlay at scene 1, playing unless motion is reduced. A replay has the same controls, and Skip intro closes it.
- **Tours list load.** The intro calls `api.listTours()` once when it opens. If that fails, the finale shows "Tours are on the Accounts page" with **Explore on my own**, and concept rows are hidden.

## 4. Music

- **Source.** "Easy Lemon" by Kevin MacLeod, 126 s. Download it from `https://incompetech.com/music/royalty-free/mp3-royaltyfree/Easy%20Lemon.mp3` after confirming CC BY 4.0 on the track's incompetech page.
- **Excerpt.** `public/intro/easy-lemon.mp3`: the first 60 s, with a 0.5 s fade-in and a 3 s fade-out, stereo, 96 kbps MP3 (about 720 KB):

  ```
  ffmpeg -i "Easy Lemon.mp3" -t 60 -af "afade=t=in:d=0.5,afade=t=out:st=57:d=3" -b:a 96k -ac 2 public/intro/easy-lemon.mp3
  ```
- **Licence.** `LICENSES/easy-lemon-CC-BY-4.0.txt` holds:
  - the credit line;
  - the source URL;
  - the licence URL (`https://creativecommons.org/licenses/by/4.0/`);
  - the changes: "shortened to 60 s, faded, re-encoded";
  - the date it was fetched.

  The finale shows the credit on screen, and the README's credits section repeats it.
- **Playback.** Sound starts off.
  - The first press of the toggle creates `new Audio(base + 'intro/easy-lemon.mp3')` with `loop = true` and `volume = 0.5`, then calls `play()`. The click counts as user activation, so the browser allows it.
  - Pressing again pauses. Closing the intro pauses and releases the element.
  - If `play()` rejects, the toggle returns to Sound off and stays usable.
  - The MP3 is never requested while sound is off. The choice is not remembered.
  - Pause in the bottom bar does not stop the music: only the sound toggle does.
- **Offline.** The MP3 is not precached. Offline, the sound toggle simply fails as above.

## 5. Code layout and budget

```
src/lib/intro.ts                   shouldAutoplay, INTRO_SEEN_KEY, markSeen, scene list and durations, concept ↔ tour mapping, finale card grouping
src/lib/intro.test.ts              unit tests (bun test)
src/components/intro/intro-content.ts   scene copy as data (section 1)
src/components/intro/intro-overlay.tsx  overlay, controls, timer, focus trap, audio toggle
src/components/intro/intro-scenes.tsx   Hook, ConceptScene, Finale
src/components/intro/intro.css          intro-only styles (imported by intro-overlay.tsx)
src/components/intro/intro-host.tsx     tiny always-loaded host: decides autoplay, owns open state, lazy-loads the overlay
public/intro/easy-lemon.mp3
LICENSES/easy-lemon-CC-BY-4.0.txt
e2e/intro.spec.ts
```

- **Lazy loading.** `intro-host.tsx` loads the overlay with a dynamic `import('./intro-overlay')` only when the intro opens, so the overlay and its CSS are a separate chunk. A returning visitor downloads only the host and its autoplay rule (`src/lib/intro-autoplay.ts`), under 1.5 KB minified, plus Vite's dynamic-import preload helper, a one-time cost of about 1.35 KB that the app's first lazy chunk brings in. Measured: host 1,329 bytes, helper 1,345 bytes, main bundle +2,674 bytes; intro chunk 15.2 KB (5.6 KB gzipped) plus 5.8 KB of CSS. If the chunk fails to load (for example, a replay while offline), the intro stays closed. The plan records the measured sizes.
- **Budget.** The intro chunk is at most 25 KB minified (about 8 KB gzipped). It adds no dependencies, using `lucide-react` icons that are already bundled. It loads no fonts and uses no images: the illustrations are markup. The MP3 loads only on demand.
- **Load time.** The overlay must not delay workspace startup. Seeding starts as it does today, and the intro only listens to its status.

## 6. Testing

### `bun test src/lib/intro.test.ts`

- `shouldAutoplay` covers each combination: seen, tour in progress, webdriver, and the autoplay override.
- The scene list has six scenes, and its durations are 7, 9, 9, 9, 9 and none.
- Grouping of tour summaries into finale cards: account tours map to their concepts; Studio tours (`kind: "studio"`) share one card, last; unknown ids get an untagged card; `order` is kept.
- The concept pages' dated rows agree with the bundled tour documents. The test reads `engine/fixtures/tours/*.tour.json` and checks for these values:
  - `2026-12-18` in the savings tour;
  - `2027-03-15`, `2027-06-15` and `2027-05-17` in the mortgage tour;
  - `2026-12-31` and `2027-02-01` in the card tour.

### Playwright (`e2e/intro.spec.ts`)

Every test sets `intro-autoplay` with `addInitScript`.

- **First visit:** the intro opens; scene 1 is visible; Esc closes it; a reload does not reopen it.
- **Walkthrough:** Next walks all six scenes, the counter reads `6 / 6`, and Replay returns to scene 1.
- **Hand-off:** **Start · 6 steps** on the *Back-value a deposit* card closes the intro and shows the tour card at step 1. A reload resumes the tour, not the intro.
- **Replay:** the top bar **Intro** link reopens the intro after it was seen.
- **Keyboard:** Tab reaches every control, focus never leaves the overlay, and ArrowRight goes forward.
- **Phone:** at 375×812 every scene's headline and the Next button are visible, and nothing overflows horizontally (`scrollWidth <= clientWidth`).
- **Reduced motion:** with `emulateMedia({ reducedMotion: 'reduce' })`, the intro starts paused. After waiting 10 s, it is still on scene 1.
- **Music:** no request for `easy-lemon.mp3` is made before the sound toggle is pressed; after the press there is one, and the toggle reads Sound on. Chromium only, since it is about network behaviour.

### Existing specs

They need no change: `navigator.webdriver` suppresses autoplay. `e2e/fixtures.ts` stays as it is.

## 7. Out of scope

- Autoplaying sound.
- Remembering the sound choice.
- Translations.
- Analytics.
- A shareable intro URL.
- Changes to the tours themselves.
- Studio tour content.
- Performance figures in the copy.
