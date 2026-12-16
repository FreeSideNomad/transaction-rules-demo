# Marketing intro implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the first-visit marketing intro described in [the spec](../specs/2026-12-16-marketing-intro-design.md): a six-scene overlay that sells the engine's value and hands off to the guided tours.

**Architecture:** Three layers, each with one job:

- **Pure logic** (`src/lib/intro.ts`): when to autoplay, the scene list, and mapping tours to concepts and finale cards. Unit-tested with `bun test`.
- **A tiny host** (`src/components/intro/intro-host.tsx`): in the main bundle. It decides whether to open, lazy-loads the overlay chunk and performs the hand-off.
- **The overlay chunk** (`intro-overlay.tsx`, `intro-scenes.tsx`, `intro-content.ts`, `intro.css`): the scenes, controls, timer and sound.

The music is a committed MP3 excerpt under `public/intro/`, fetched only when the visitor turns sound on.

**Tech stack:** React 19, TypeScript, Vite 7, `lucide-react` (already a dependency), plain CSS for the intro chunk, `bun test`, Playwright 1.66.

## Global constraints

- **Spec:** `docs/superpowers/specs/2026-12-16-marketing-intro-design.md` is the source of truth. The copy in section 1 is final; reproduce it character for character, including curly quotes and apostrophes (’ “ ”) and the en dash in "31 Dec – 1 Feb".
- **Scenes:** six, in the order hook, Backdating, Forecasting, Account rules, Products as data, finale. Auto-advance 7, 9, 9, 9 and 9 s; the finale waits.
- **Figures:** no performance figures anywhere in the intro.
- **Music:** "Easy Lemon" by Kevin MacLeod (incompetech.com), CC BY 4.0.
  - Credit line, exactly: `Music: “Easy Lemon” Kevin MacLeod (incompetech.com), CC BY 4.0, shortened`.
  - The MP3 is never requested while sound is off.
- **Storage keys:** `intro-seen` (value `'1'`) and `intro-autoplay` (value `'1'`, e2e only). The existing tour key `tour` is read, never written.
- **Autoplay rule:** plays only when all of these hold:
  - `intro-seen` is absent;
  - no tour is in progress;
  - `navigator.webdriver` is false, unless `intro-autoplay === '1'`.
- **Palette:**
  - Ground `#F3FBF7`, ink `#0E2A3B`, body `#2F4A5C`, muted `#4A6476`, lines `#CFE9DE`.
  - Button fill `#00806A`; accent `#00A57F` for non-text accents and for large text only.
  - Concept colours: mint `#2EE6B0`, sky `#8FD3FF`, sun `#FFE27A`, coral `#FF7A59` with coral ink `#2A0E05`.
  - No web fonts: use the app's font stack.
- **Budget:**
  - The intro chunk is at most 25 KB minified, and it is a separate chunk.
  - The always-loaded host adds at most 1.5 KB minified, plus Vite's one-time dynamic-import preload helper (about 1.35 KB; accepted by the user 2026-12-16).
  - No new npm dependencies.
- **Accessibility:**
  - Controls are at least 44 px.
  - Text meets 4.5:1.
  - Focus is trapped in the overlay and `#root` is `inert`.
  - Esc skips.
  - Under `prefers-reduced-motion: reduce`, nothing animates and nothing advances on its own.
  - The intro works at 375 px wide.
- **Do not touch:** the tour components (`src/components/tour/*`), tour documents (`engine/fixtures/tours/*`), `src/components/studio/*`, or any file the Product Studio revamp or the Studio walkthroughs own. The intro only calls `useTour().start(id)` and `api.listTours()`.
- **Rust gate:** `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4` (no Rust changes are planned; run it to prove that).
- **Frontend gates:** `bun test src` and `bun run build`.
- **Before main:**
  - An Opus whole-branch review, plus at most two Codex passes.
  - Run Codex from its own worktree copy (`git worktree add ../intro-codex <branch>`).
  - `codex exec review --base X` cannot take a prompt, so run it bare.
- **Browsers:**
  - Run Chromium and Firefox locally with the untracked `playwright.local.config.ts` on port 4397.
  - Local WebKit is broken on this machine (the disk is nearly full and OPFS fails), so run WebKit with `gh workflow run browsers.yml --ref <pushed branch>`.
- **Release:** push to main only after every gate passes, then check the Pages deploy at https://freesidenomad.github.io/transaction-rules-demo/.
- **Commits:** every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## File map

| File | Responsibility |
|---|---|
| `src/lib/intro.ts` | Pure logic: storage keys, `shouldAutoplay`, `introShouldPlay`, `markSeen`, `SCENES`, `ConceptId`, `TOUR_CONCEPTS`, `conceptTours`, `finaleCards`. |
| `src/lib/intro.test.ts` | Unit tests for the above. |
| `src/components/intro/intro-content.ts` | The scene copy as data, and `MUSIC_CREDIT`. |
| `src/components/intro/intro-content.test.ts` | Checks the copy's dates against the tour documents. |
| `src/components/intro/intro-scenes.tsx` | `Hook`, `ConceptScene`, `Finale`. |
| `src/components/intro/intro-overlay.tsx` | The dialog, controls, timer, keyboard, focus, `inert`, audio and workspace status. |
| `src/components/intro/intro.css` | Intro-only styles, in the lazy chunk. |
| `src/components/intro/intro-host.tsx` | `IntroHost`, `replayIntro`, the lazy import, the hand-off and the start-failure alert. |
| `src/main.tsx` | Mounts `IntroHost`; adds the top bar **Intro** button. |
| `src/styles.css` | The top bar button reset and the start-failure alert (always-loaded CSS, two rules). |
| `public/intro/easy-lemon.mp3` | The 60 s excerpt. |
| `LICENSES/easy-lemon-CC-BY-4.0.txt` | The licence notice. |
| `README.md`, `PLAN.md`, `INFORMATION-ARCHITECTURE.md` | Credits and release notes. |
| `e2e/intro.spec.ts` | Browser acceptance tests. |

---

### Task 1: Music excerpt and licence

**Files:**
- Create: `public/intro/easy-lemon.mp3`
- Create: `LICENSES/easy-lemon-CC-BY-4.0.txt`
- Modify: `README.md`, the line that says third-party notices are in `LICENSES/`

**Interfaces:**
- Produces: the served path `intro/easy-lemon.mp3`, relative to `import.meta.env.BASE_URL`, which Task 4 uses.

- [ ] **Step 1: Ask the user before downloading.** Downloading needs their explicit yes. Ask: "Download `Easy Lemon.mp3` (5.06 MB) from https://incompetech.com/music/royalty-free/mp3-royaltyfree/Easy%20Lemon.mp3 into the scratchpad to cut the intro excerpt?" Wait for a yes.

- [ ] **Step 2: Confirm the licence on incompetech.** Open https://incompetech.com/music/royalty-free/faq.html. It states the music is licensed under Creative Commons By Attribution 4.0, with the credit format "Title Kevin MacLeod (incompetech.com)". If it now says otherwise, stop and tell the user.

- [ ] **Step 3: Download and cut the excerpt**

```bash
mkdir -p "$TMPDIR/intro-audio" public/intro
curl -fL -o "$TMPDIR/intro-audio/Easy Lemon.mp3" "https://incompetech.com/music/royalty-free/mp3-royaltyfree/Easy%20Lemon.mp3"
ffmpeg -y -i "$TMPDIR/intro-audio/Easy Lemon.mp3" -t 60 -af "afade=t=in:d=0.5,afade=t=out:st=57:d=3" -b:a 96k -ac 2 public/intro/easy-lemon.mp3
ffprobe -v error -show_entries format=duration,bit_rate -of default=nw=1 public/intro/easy-lemon.mp3
ls -l public/intro/easy-lemon.mp3
```

Expected: a duration of about `60.0`, a bit rate of about `96000`, and a size of about 720 KB (at most 800 KB).

- [ ] **Step 4: Write the licence notice** to `LICENSES/easy-lemon-CC-BY-4.0.txt`. Replace `<YYYY-MM-DD>` with the download date.

```text
Intro music: public/intro/easy-lemon.mp3

"Easy Lemon" Kevin MacLeod (incompetech.com)
Licensed under Creative Commons: By Attribution 4.0 License
https://creativecommons.org/licenses/by/4.0/

Source: https://incompetech.com/music/royalty-free/mp3-royaltyfree/Easy%20Lemon.mp3
Fetched: <YYYY-MM-DD>
Changes: shortened to the first 60 seconds, faded in (0.5 s) and out (3 s), re-encoded as 96 kbps MP3.

The intro's final scene shows this credit on screen:
Music: “Easy Lemon” Kevin MacLeod (incompetech.com), CC BY 4.0, shortened
```

- [ ] **Step 5: Credit it in the README.** In `README.md`, replace:

```text
Third-party notices for the bundled mortgage fixture and shadcn/ui components are in `LICENSES/`.
```

with:

```text
Third-party notices for the bundled mortgage fixture, shadcn/ui components and the intro music ("Easy Lemon" Kevin MacLeod (incompetech.com), CC BY 4.0) are in `LICENSES/`.
```

- [ ] **Step 6: Commit**

```bash
git add public/intro/easy-lemon.mp3 LICENSES/easy-lemon-CC-BY-4.0.txt README.md
git commit -m "Add the intro music excerpt and its CC BY licence notice

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Intro logic

**Files:**
- Create: `src/lib/intro.ts`
- Test: `src/lib/intro.test.ts`

**Interfaces:**
- Consumes: `TourSummary` from `src/account-api.ts`, which is `{ id: string; title: string; summary: string; order: number; steps: number }`; and `readProgress(storage)` from `src/lib/tour.ts`.
- Produces:
  - `INTRO_SEEN_KEY = 'intro-seen'`, `INTRO_AUTOPLAY_KEY = 'intro-autoplay'`
  - `shouldAutoplay(input: { seen: boolean; tourInProgress: boolean; automated: boolean; forced: boolean }): boolean`
  - `introShouldPlay(storage: Storage, automated: boolean): boolean`
  - `markSeen(storage: Storage): void`
  - `type ConceptId = 'backdating' | 'forecasting' | 'rules' | 'products'`
  - `SCENES: readonly { id: 'hook' | ConceptId | 'finale'; seconds: number | null }[]`
  - `TOUR_CONCEPTS: Record<string, ConceptId>`
  - `type IntroTour = TourSummary & { kind?: string }`
  - `conceptTours(tours: IntroTour[], concept: ConceptId): IntroTour[]`
  - `type FinaleCard = { kind: 'tour'; concept?: ConceptId; tour: IntroTour } | { kind: 'studio'; tours: IntroTour[] }`
  - `finaleCards(tours: IntroTour[]): FinaleCard[]`

- [ ] **Step 1: Write the failing tests** in `src/lib/intro.test.ts`:

```ts
import { describe, expect, test } from 'bun:test';
import {
  INTRO_AUTOPLAY_KEY, INTRO_SEEN_KEY, SCENES, TOUR_CONCEPTS, conceptTours, finaleCards, introShouldPlay, markSeen, shouldAutoplay,
  type IntroTour,
} from './intro';
import { TOUR_KEY } from './tour';

class MemoryStorage implements Storage {
  private items = new Map<string, string>();
  get length() { return this.items.size; }
  clear() { this.items.clear(); }
  getItem(key: string) { return this.items.get(key) ?? null; }
  key(index: number) { return [...this.items.keys()][index] ?? null; }
  removeItem(key: string) { this.items.delete(key); }
  setItem(key: string, value: string) { this.items.set(key, value); }
}

const tour = (id: string, order: number, kind?: string): IntroTour =>
  ({ id, title: id, summary: id + ' summary', order, steps: 5, ...(kind ? { kind } : {}) });

describe('shouldAutoplay', () => {
  const base = { seen: false, tourInProgress: false, automated: false, forced: false };
  test('plays for a first-time visitor', () => expect(shouldAutoplay(base)).toBe(true));
  test('stays closed once seen', () => expect(shouldAutoplay({ ...base, seen: true })).toBe(false));
  test('stays closed while a tour is in progress', () => expect(shouldAutoplay({ ...base, tourInProgress: true })).toBe(false));
  test('stays closed under automation', () => expect(shouldAutoplay({ ...base, automated: true })).toBe(false));
  test('plays under automation when forced', () => expect(shouldAutoplay({ ...base, automated: true, forced: true })).toBe(true));
  test('forcing never overrides seen', () => expect(shouldAutoplay({ ...base, automated: true, forced: true, seen: true })).toBe(false));
});

describe('introShouldPlay and markSeen', () => {
  test('reads the keys from storage', () => {
    const storage = new MemoryStorage();
    expect(introShouldPlay(storage, false)).toBe(true);
    expect(introShouldPlay(storage, true)).toBe(false);
    storage.setItem(INTRO_AUTOPLAY_KEY, '1');
    expect(introShouldPlay(storage, true)).toBe(true);
    storage.setItem(TOUR_KEY, JSON.stringify({ tourId: 't', accountId: 'a', step: 0 }));
    expect(introShouldPlay(storage, false)).toBe(false);
  });
  test('markSeen stops autoplay', () => {
    const storage = new MemoryStorage();
    markSeen(storage);
    expect(storage.getItem(INTRO_SEEN_KEY)).toBe('1');
    expect(introShouldPlay(storage, false)).toBe(false);
  });
  test('a storage that throws counts as seen and is never fatal', () => {
    const broken = new MemoryStorage();
    broken.getItem = () => { throw new Error('denied'); };
    broken.setItem = () => { throw new Error('denied'); };
    expect(introShouldPlay(broken, false)).toBe(false);
    expect(() => markSeen(broken)).not.toThrow();
  });
});

describe('scenes', () => {
  test('six scenes with the spec durations', () => {
    expect(SCENES.map(scene => scene.id)).toEqual(['hook', 'backdating', 'forecasting', 'rules', 'products', 'finale']);
    expect(SCENES.map(scene => scene.seconds)).toEqual([7, 9, 9, 9, 9, null]);
  });
});

describe('tours', () => {
  const tours = [
    tour('credit-card-waiver', 3), tour('build-term-loan', 5, 'studio'), tour('tiered-savings-backdate', 1),
    tour('mystery', 9), tour('calendar-mortgage-future', 2), tour('build-simple-savings', 4, 'studio'),
  ];
  test('the shipped account tours map to their concepts', () => {
    expect(TOUR_CONCEPTS).toEqual({
      'tiered-savings-backdate': 'backdating', 'calendar-mortgage-future': 'forecasting', 'credit-card-waiver': 'rules',
    });
  });
  test('conceptTours finds a concept\'s tours, Studio tours for products', () => {
    expect(conceptTours(tours, 'forecasting').map(item => item.id)).toEqual(['calendar-mortgage-future']);
    expect(conceptTours(tours, 'products').map(item => item.id)).toEqual(['build-simple-savings', 'build-term-loan']);
    expect(conceptTours([], 'products')).toEqual([]);
  });
  test('finaleCards keeps order, tags concepts and groups Studio tours last', () => {
    const cards = finaleCards(tours);
    expect(cards.map(card => card.kind === 'tour' ? [card.tour.id, card.concept ?? null] : ['studio', card.tours.map(item => item.id)]))
      .toEqual([
        ['tiered-savings-backdate', 'backdating'], ['calendar-mortgage-future', 'forecasting'], ['credit-card-waiver', 'rules'],
        ['mystery', null], ['studio', ['build-simple-savings', 'build-term-loan']],
      ]);
  });
  test('no Studio card without Studio tours', () => {
    expect(finaleCards([tour('tiered-savings-backdate', 1)]).some(card => card.kind === 'studio')).toBe(false);
  });
});
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `bun test src/lib/intro.test.ts`
Expected: FAIL, because the module `./intro` is not found.

- [ ] **Step 3: Implement** `src/lib/intro.ts`:

```ts
import type { TourSummary } from '../account-api';
import { readProgress } from './tour';

export const INTRO_SEEN_KEY = 'intro-seen';
/** Set only by the intro's own end-to-end tests, to let it play under automation. */
export const INTRO_AUTOPLAY_KEY = 'intro-autoplay';

export type ConceptId = 'backdating' | 'forecasting' | 'rules' | 'products';
export type SceneId = 'hook' | ConceptId | 'finale';

/** The six scenes in order. `seconds` is how long a scene plays before it advances; the finale waits. */
export const SCENES: readonly { id: SceneId; seconds: number | null }[] = [
  { id: 'hook', seconds: 7 },
  { id: 'backdating', seconds: 9 },
  { id: 'forecasting', seconds: 9 },
  { id: 'rules', seconds: 9 },
  { id: 'products', seconds: 9 },
  { id: 'finale', seconds: null },
];

export function shouldAutoplay(input: { seen: boolean; tourInProgress: boolean; automated: boolean; forced: boolean }): boolean {
  return !input.seen && !input.tourInProgress && (!input.automated || input.forced);
}

/** Whether the intro opens on this page load. Storage that cannot be read counts as seen. */
export function introShouldPlay(storage: Storage, automated: boolean): boolean {
  try {
    return shouldAutoplay({
      seen: storage.getItem(INTRO_SEEN_KEY) === '1',
      tourInProgress: readProgress(storage) !== undefined,
      automated,
      forced: storage.getItem(INTRO_AUTOPLAY_KEY) === '1',
    });
  } catch {
    return false;
  }
}

export function markSeen(storage: Storage): void {
  try {
    storage.setItem(INTRO_SEEN_KEY, '1');
  } catch {
    // Storage refused (private mode, quota): the intro may play again next time, which is harmless.
  }
}

/** The account tours each concept page links to. Studio tours are found by `kind` instead. */
export const TOUR_CONCEPTS: Record<string, ConceptId> = {
  'tiered-savings-backdate': 'backdating',
  'calendar-mortgage-future': 'forecasting',
  'credit-card-waiver': 'rules',
};

/** A tour summary. `kind` arrives with the Studio walkthroughs; until then it is absent, meaning an account tour. */
export type IntroTour = TourSummary & { kind?: string };

const isStudio = (tour: IntroTour) => tour.kind === 'studio';
const byOrder = (a: IntroTour, b: IntroTour) => a.order - b.order;

export function conceptTours(tours: IntroTour[], concept: ConceptId): IntroTour[] {
  const matching = concept === 'products'
    ? tours.filter(isStudio)
    : tours.filter(tour => !isStudio(tour) && TOUR_CONCEPTS[tour.id] === concept);
  return [...matching].sort(byOrder);
}

export type FinaleCard =
  | { kind: 'tour'; concept?: ConceptId; tour: IntroTour }
  | { kind: 'studio'; tours: IntroTour[] };

/** Account tours in `order`, each tagged with its concept, then one card holding every Studio tour. */
export function finaleCards(tours: IntroTour[]): FinaleCard[] {
  const sorted = [...tours].sort(byOrder);
  const cards: FinaleCard[] = sorted.filter(tour => !isStudio(tour))
    .map(tour => ({ kind: 'tour', concept: TOUR_CONCEPTS[tour.id], tour }));
  const studio = sorted.filter(isStudio);
  if (studio.length) cards.push({ kind: 'studio', tours: studio });
  return cards;
}
```

- [ ] **Step 4: Run the tests and see them pass**

Run: `bun test src/lib/intro.test.ts`
Expected: PASS, 14 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/intro.ts src/lib/intro.test.ts
git commit -m "Decide when the intro plays and how tours map to its scenes

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Intro copy

**Files:**
- Create: `src/components/intro/intro-content.ts`
- Test: `src/components/intro/intro-content.test.ts`

**Interfaces:**
- Consumes: `ConceptId`, `TOUR_CONCEPTS` from `src/lib/intro.ts`.
- Produces:
  - `hook: { badge: string; lines: [string, string, string]; body: string }`
  - `type Concept = { id: ConceptId; number: string; name: string; color: string; ink: string; headline: string; body: string; points: string[]; panelTitle: string; rows: { what: string; note: string }[]; sources: string[] }`
  - `concepts: Concept[]`
  - `finale: { headline: string; body: string; hood: string; explore: string; toursMissing: string }`
  - `studioCard: { title: string; summary: string }`
  - `MUSIC_CREDIT: string`
  - `sceneHeadlines: string[]` (six entries, in scene order)

- [ ] **Step 1: Write the failing test** in `src/components/intro/intro-content.test.ts`:

```ts
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { TOUR_CONCEPTS } from '../../lib/intro';
import { concepts, hook, finale, MUSIC_CREDIT, sceneHeadlines } from './intro-content';

const tourFile = (id: string) => readFileSync(new URL(`../../../engine/fixtures/tours/${id}.tour.json`, import.meta.url), 'utf8');
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayMonth = (iso: string) => `${Number(iso.slice(8, 10))} ${months[Number(iso.slice(5, 7)) - 1]}`;

describe('intro copy', () => {
  test('four concepts in scene order', () => {
    expect(concepts.map(concept => concept.id)).toEqual(['backdating', 'forecasting', 'rules', 'products']);
    expect(concepts.map(concept => concept.number)).toEqual(['01', '02', '03', '04']);
  });

  test('every dated row repeats a date from its tour document', () => {
    const tourOf = Object.fromEntries(Object.entries(TOUR_CONCEPTS).map(([tour, concept]) => [concept, tour]));
    for (const concept of concepts) {
      if (!concept.sources.length) continue;
      const source = tourFile(tourOf[concept.id]);
      const notes = concept.rows.map(row => row.note).join(' | ');
      for (const iso of concept.sources) {
        expect(source).toContain(iso);
        expect(notes).toContain(dayMonth(iso));
      }
    }
  });

  test('the dates the spec names are all checked', () => {
    expect(concepts.flatMap(concept => concept.sources)).toEqual([
      '2026-12-18', '2027-03-15', '2027-06-15', '2027-05-17', '2026-12-31', '2027-02-01',
    ]);
  });

  test('no performance figures', () => {
    const copy = JSON.stringify({ concepts, hook, finale });
    expect(copy).not.toMatch(/\b\d+\s?(ms|milliseconds|seconds|x faster)\b/i);
  });

  test('headlines and credit', () => {
    expect(sceneHeadlines).toHaveLength(6);
    expect(sceneHeadlines[0]).toBe('Post yesterday. Forecast tomorrow. Launch products without code.');
    expect(sceneHeadlines[5]).toBe('Don’t take our word for it.');
    expect(MUSIC_CREDIT).toBe('Music: “Easy Lemon” Kevin MacLeod (incompetech.com), CC BY 4.0, shortened');
  });
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `bun test src/components/intro/intro-content.test.ts`
Expected: FAIL, because the module `./intro-content` is not found.

- [ ] **Step 3: Implement** `src/components/intro/intro-content.ts`:

```ts
import type { ConceptId } from '../../lib/intro';

export type Concept = {
  id: ConceptId; number: string; name: string; color: string; ink: string;
  headline: string; body: string; points: string[];
  panelTitle: string; rows: { what: string; note: string }[];
  /** ISO dates the rows repeat from the concept's tour document; a unit test checks them. */
  sources: string[];
};

export const hook = {
  badge: 'Not a mock-up: every figure is real',
  lines: ['Post yesterday.', 'Forecast tomorrow.', 'Launch products without code.'] as [string, string, string],
  body: 'transaction-rules is a ledger engine for savings, mortgages, cards and loans. It stays right to the cent when history changes, and it can tell you what happens next.',
};

const ink = '#0E2A3B';

export const concepts: Concept[] = [
  {
    id: 'backdating', number: '01', name: 'Backdating', color: '#2EE6B0', ink,
    headline: 'Money that arrives late still lands on the right day.',
    body: 'A payment file arrives two weeks late; a correction comes after month-end. Post it with its true value date.',
    points: [
      'Interest and fees re-accrue from the value date.',
      'Closed days keep their postings, so statements already sent stay true.',
      'Every difference is a dated adjustment you can trace.',
    ],
    panelTitle: 'What the ledger shows',
    rows: [
      { what: 'Deposit', note: 'value 18 Dec · posted 31 Dec' },
      { what: 'Interest adjustments', note: 'one per affected day' },
      { what: 'Closed postings', note: 'unchanged' },
    ],
    sources: ['2026-12-18'],
  },
  {
    id: 'forecasting', number: '02', name: 'Forecasting', color: '#8FD3FF', ink,
    headline: 'Every live account knows its future.',
    body: 'A customer asks “what if?” Answer while they wait: the account projects itself forward from today.',
    points: [
      'Fix a payment, take a payment holiday or extend the term.',
      'The engine re-solves what is left; paid instalments never move.',
      'Business-day calendars move due dates the way your bank does.',
    ],
    panelTitle: 'What the schedule shows',
    rows: [
      { what: 'Fixed payment', note: '15 Mar 2027' },
      { what: 'Payment holiday', note: '15 Jun 2027' },
      { what: 'Due on a Saturday', note: 'moves to Mon 17 May' },
      { what: 'Remaining instalments', note: 're-solved' },
    ],
    sources: ['2027-03-15', '2027-06-15', '2027-05-17'],
  },
  {
    id: 'rules', number: '03', name: 'Account rules', color: '#FFE27A', ink,
    headline: 'Make an exception without a new product.',
    body: 'Goodwill waivers, negotiated rates, a fee holiday: give one account its own dated terms.',
    points: [
      'A rule applies for its effective period, then ends on its own.',
      'Compare the account with its untouched twin, side by side.',
      'Payments follow the product’s waterfall, posting by posting.',
    ],
    panelTitle: 'What the account shows',
    rows: [
      { what: 'Late fee', note: 'waived 31 Dec – 1 Feb' },
      { what: 'Twin account', note: 'charged as usual' },
      { what: 'Payment', note: 'interest → fees → purchases' },
    ],
    sources: ['2026-12-31', '2027-02-01'],
  },
  {
    id: 'products', number: '04', name: 'Products as data', color: '#FF7A59', ink: '#2A0E05',
    headline: 'Launch a product without a release.',
    body: 'Savings, mortgages, cards and loans are Account Types: positions, rates, schedules and rules, described as configuration.',
    points: [
      'Build one in Product Studio and open an account on it straight away.',
      'Revisions are versioned; existing accounts keep the terms they opened with.',
      'Every product in this demo, from checking to treasury sweep, is configuration.',
    ],
    panelTitle: 'What an Account Type holds',
    rows: [
      { what: 'Positions', note: 'balance, accrued interest' },
      { what: 'Rates', note: 'tiered, effective-dated' },
      { what: 'Schedules', note: 'on a business-day calendar' },
      { what: 'Revision 2', note: 'published' },
    ],
    sources: [],
  },
];

export const finale = {
  headline: 'Don’t take our word for it.',
  body: 'Pick a guided tour. It opens its own account, and you watch the engine do the work.',
  hood: 'a high-performance Rust core with exact decimal arithmetic. The full engine is embedded in this page as WebAssembly and keeps its books in SQLite on your device. There is no server; nothing is simulated.',
  explore: 'Explore on my own',
  toursMissing: 'Tours are on the Accounts page.',
};

export const studioCard = {
  title: 'Build a product in Product Studio',
  summary: 'Design a savings product or a term loan, publish it, open an account.',
};

export const MUSIC_CREDIT = 'Music: “Easy Lemon” Kevin MacLeod (incompetech.com), CC BY 4.0, shortened';

export const sceneHeadlines = [hook.lines.join(' '), ...concepts.map(concept => concept.headline), finale.headline];
```

- [ ] **Step 4: Run it and see it pass**

Run: `bun test src/components/intro/intro-content.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
git add src/components/intro/intro-content.ts src/components/intro/intro-content.test.ts
git commit -m "Write the intro's scene copy, checked against the tour documents

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Scenes, overlay and styles

**Files:**
- Create: `src/components/intro/intro-scenes.tsx`
- Create: `src/components/intro/intro-overlay.tsx`
- Create: `src/components/intro/intro.css`

**Interfaces:**
- Consumes:
  - From Task 2: `SCENES`, `conceptTours`, `finaleCards`, `IntroTour`, `ConceptId`.
  - From Task 3: `hook`, `concepts`, `Concept`, `finale`, `studioCard`, `MUSIC_CREDIT`, `sceneHeadlines`.
  - `AccountApi.listTours(): Promise<TourSummary[]>` from `src/account-api.ts`.
  - `onWorkspaceStatus(listener): () => void` from `src/worker-fetch.ts`.
- Produces:
  - `type IntroExit = { tour?: string; hash?: string }`
  - `IntroOverlay({ api, onClose }: { api: AccountApi; onClose(exit?: IntroExit): void }): ReactPortal`

This task has no unit test of its own. The components are exercised by `e2e/intro.spec.ts` in Task 5, and Task 4 ends with a type check and a build.

- [ ] **Step 1: Write** `src/components/intro/intro-scenes.tsx`:

```tsx
import { Check } from 'lucide-react';
import { conceptTours, finaleCards, type IntroTour } from '../../lib/intro';
import { concepts, finale, hook, MUSIC_CREDIT, studioCard, type Concept } from './intro-content';

const READYING = 'Getting the demo ready…';

export function Hook({ onJump }: { onJump(scene: number): void }) {
  return <div className="intro-hook">
    <div>
      <p className="intro-badge intro-rise">{hook.badge}</p>
      <h1 id="intro-heading" className="intro-h1 intro-rise intro-d1">
        <span className="intro-line">{hook.lines[0]}</span>{' '}
        <span className="intro-line">{hook.lines[1]}</span>{' '}
        <span className="intro-line intro-accent">{hook.lines[2]}</span>
      </h1>
      <p className="intro-lead intro-rise intro-d2">{hook.body}</p>
    </div>
    <div className="intro-tiles intro-rise intro-d3">
      {concepts.map((concept, index) => <button type="button" key={concept.id} className="intro-tile"
        style={{ background: concept.color, color: concept.ink }} onClick={() => onJump(index + 1)}>
        <span>{concept.number}</span><strong>{concept.name}</strong>
      </button>)}
    </div>
  </div>;
}

type Starts = { ready: boolean; onStart(tourId: string): void };

export function ConceptScene({ concept, tours, ready, onStart, onStudio }: Starts & {
  concept: Concept; tours: IntroTour[] | undefined; onStudio(): void;
}) {
  const matching = tours ? conceptTours(tours, concept.id) : [];
  const studioFallback = tours !== undefined && !matching.length && concept.id === 'products';
  const label = matching.length === 1 ? 'Guided tour · ' + matching[0].title
    : matching.length > 1 ? 'Guided tours · Product Studio' : 'Product Studio';
  return <div className="intro-concept">
    <div>
      <p className="intro-badge intro-rise" style={{ background: concept.color, color: concept.ink }}>{concept.number} · {concept.name}</p>
      <h1 id="intro-heading" className="intro-h1 intro-h1-concept intro-rise intro-d1">{concept.headline}</h1>
      <p className="intro-lead intro-rise intro-d2">{concept.body}</p>
      <ul className="intro-points intro-rise intro-d3">
        {concept.points.map(point => <li key={point}><Check size={20} aria-hidden="true" />{point}</li>)}
      </ul>
    </div>
    <div className="intro-panel intro-rise intro-d2" style={{ background: concept.color, color: concept.ink }}>
      <p className="intro-panel-title">{concept.panelTitle}</p>
      <ul className="intro-rows">
        {concept.rows.map(row => <li key={row.what}><strong>{row.what}</strong><span>{row.note}</span></li>)}
      </ul>
      {(matching.length > 0 || studioFallback) && <div className="intro-tour-row">
        <span>{label}</span>
        <div className="intro-tour-buttons">
          {matching.map(tour => <button type="button" key={tour.id} className="intro-button intro-on-dark" disabled={!ready}
            onClick={() => onStart(tour.id)}>
            {!ready ? READYING : matching.length > 1 ? 'Start: ' + tour.title : 'Start this tour'}
          </button>)}
          {studioFallback && <button type="button" className="intro-button intro-on-dark" onClick={onStudio}>Open Product Studio</button>}
        </div>
      </div>}
    </div>
  </div>;
}

export function Finale({ tours, failed, ready, onStart, onExplore }: Starts & {
  tours: IntroTour[] | undefined; failed: boolean; onExplore(): void;
}) {
  const cards = tours ? finaleCards(tours) : [];
  const conceptOf = (id: string | undefined) => concepts.find(concept => concept.id === id);
  const products = conceptOf('products')!;
  return <div className="intro-finale">
    <h1 id="intro-heading" className="intro-h1 intro-h1-finale intro-rise">{finale.headline}</h1>
    <p className="intro-lead intro-rise intro-d1">{failed ? finale.toursMissing : finale.body}</p>
    {!failed && <ul className="intro-cards">
      {cards.map(card => {
        if (card.kind === 'studio') return <li key="studio" className="intro-card intro-rise intro-d2">
          <span className="intro-tag" style={{ background: products.color, color: products.ink }}>{products.name}</span>
          <h2>{studioCard.title}</h2>
          <p>{studioCard.summary}</p>
          {card.tours.map(tour => <button type="button" key={tour.id} className="intro-button" disabled={!ready}
            onClick={() => onStart(tour.id)}>{ready ? tour.title : READYING}</button>)}
        </li>;
        const concept = conceptOf(card.concept);
        return <li key={card.tour.id} className="intro-card intro-rise intro-d2">
          {concept && <span className="intro-tag" style={{ background: concept.color, color: concept.ink }}>{concept.name}</span>}
          <h2>{card.tour.title}</h2>
          <p>{card.tour.summary}</p>
          <button type="button" className="intro-button" disabled={!ready} onClick={() => onStart(card.tour.id)}>
            {ready ? `Start · ${card.tour.steps} steps` : READYING}
          </button>
        </li>;
      })}
    </ul>}
    <div className="intro-hood intro-rise intro-d3">
      <p><strong>Under the hood:</strong> {finale.hood}</p>
      <button type="button" className="intro-button intro-outline-light" onClick={onExplore}>{finale.explore}</button>
    </div>
    <p className="intro-credit">{MUSIC_CREDIT}</p>
  </div>;
}
```

- [ ] **Step 2: Write** `src/components/intro/intro-overlay.tsx`:

```tsx
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import type { AccountApi } from '../../account-api';
import { onWorkspaceStatus } from '../../worker-fetch';
import { SCENES, type IntroTour } from '../../lib/intro';
import { concepts, sceneHeadlines } from './intro-content';
import { ConceptScene, Finale, Hook } from './intro-scenes';
import './intro.css';

export type IntroExit = { tour?: string; hash?: string };

const TICK = 100;
const LAST = SCENES.length - 1;
const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';
const editable = (target: EventTarget | null) => target instanceof HTMLElement
  && (target.matches('input, textarea, select') || target.isContentEditable);

function useDocumentHidden() {
  const [hidden, setHidden] = useState(() => document.hidden);
  useEffect(() => {
    const update = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return hidden;
}

export function IntroOverlay({ api, onClose }: { api: AccountApi; onClose(exit?: IntroExit): void }) {
  const [reduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [scene, setScene] = useState(0);
  const [playing, setPlaying] = useState(!reduced);
  const [elapsed, setElapsed] = useState(0);
  const elapsedRef = useRef(0);
  const [ready, setReady] = useState(false);
  const [tours, setTours] = useState<IntroTour[]>();
  const [toursFailed, setToursFailed] = useState(false);
  const [sound, setSound] = useState(false);
  const audio = useRef<HTMLAudioElement | undefined>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const hidden = useDocumentHidden();
  const duration = SCENES[scene].seconds;

  const go = useCallback((index: number) => {
    elapsedRef.current = 0;
    setElapsed(0);
    setScene(Math.max(0, Math.min(LAST, index)));
  }, []);

  // The scene timer: stops while paused, while the tab is hidden, and on the finale.
  useEffect(() => {
    if (!playing || hidden || duration === null) return;
    const timer = setInterval(() => {
      elapsedRef.current += TICK;
      if (elapsedRef.current >= duration * 1000) go(scene + 1);
      else setElapsed(elapsedRef.current);
    }, TICK);
    return () => clearInterval(timer);
  }, [playing, hidden, duration, scene, go]);

  useEffect(() => onWorkspaceStatus(status => setReady(status.state === 'ready')), []);

  // The worker answers only once the workspace is ready, so the tours load after seeding.
  useEffect(() => {
    if (!ready) return;
    let live = true;
    api.listTours().then(value => { if (live) setTours(value); }).catch(() => { if (live) setToursFailed(true); });
    return () => { live = false; };
  }, [api, ready]);

  // The app behind the overlay is inert; focus starts on Skip and goes back where it was on close.
  useEffect(() => {
    const app = document.getElementById('root');
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    app?.setAttribute('inert', '');
    root.current?.querySelector<HTMLElement>('[data-intro-initial]')?.focus();
    return () => {
      app?.removeAttribute('inert');
      previous?.focus();
    };
  }, []);

  // Music stops and is released when the overlay closes.
  useEffect(() => () => {
    audio.current?.pause();
    audio.current = undefined;
  }, []);

  const toggleSound = () => {
    if (sound) {
      audio.current?.pause();
      setSound(false);
      return;
    }
    if (!audio.current) {
      audio.current = new Audio(import.meta.env.BASE_URL + 'intro/easy-lemon.mp3');
      audio.current.loop = true;
      audio.current.volume = 0.5;
    }
    setSound(true);
    audio.current.play().catch(() => setSound(false));
  };

  const replay = () => {
    go(0);
    setPlaying(!reduced);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      // Marked handled, so a running guided tour behind a replay does not also exit.
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'Tab' && root.current) {
      const items = Array.from(root.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      return;
    }
    if (editable(event.target)) return;
    if (event.key === 'ArrowRight') { event.preventDefault(); go(scene + 1); }
    if (event.key === 'ArrowLeft') { event.preventDefault(); go(scene - 1); }
  };

  const start = (tour: string) => onClose({ tour });
  const id = SCENES[scene].id;
  const concept = concepts.find(item => item.id === id);
  const fill = (index: number) => index < scene ? 100 : index > scene ? 0
    : duration === null || reduced ? 100 : Math.min(100, elapsed / (duration * 10));

  return createPortal(<div ref={root} className="intro" role="dialog" aria-modal="true" aria-labelledby="intro-heading"
    onKeyDown={onKeyDown} data-reduced={reduced || undefined}>
    <header className="intro-top">
      <span className="intro-brand"><span className="intro-brand-mark" aria-hidden="true"><span /></span>Transaction Rules</span>
      <div className="intro-top-actions">
        <button type="button" className="intro-pill" aria-pressed={sound} aria-label={sound ? 'Sound on' : 'Sound off'} onClick={toggleSound}>
          {sound ? <Volume2 size={18} aria-hidden="true" /> : <VolumeX size={18} aria-hidden="true" />}
          <span className="intro-wide" aria-hidden="true">{sound ? 'Sound on' : 'Sound off'}</span>
        </button>
        <button type="button" className="intro-pill intro-dark" data-intro-initial onClick={() => onClose()}>
          <span className="intro-wide">Skip intro · Esc</span><span className="intro-narrow">Skip</span>
        </button>
      </div>
    </header>
    <main className="intro-stage">
      <div className="intro-scene" key={scene}>
        {id === 'hook' && <Hook onJump={go} />}
        {concept && <ConceptScene concept={concept} tours={toursFailed ? undefined : tours} ready={ready}
          onStart={start} onStudio={() => onClose({ hash: '#/studio/account-types' })} />}
        {id === 'finale' && <Finale tours={tours} failed={toursFailed} ready={ready} onStart={start} onExplore={() => onClose()} />}
      </div>
    </main>
    <p className="sr-only" aria-live="polite">{`Scene ${scene + 1} of ${SCENES.length}: ${sceneHeadlines[scene]}`}</p>
    <footer className="intro-bottom">
      <button type="button" className="intro-round" aria-label="Previous scene" disabled={scene === 0} onClick={() => go(scene - 1)}>
        <ChevronLeft size={18} aria-hidden="true" />
      </button>
      {!reduced && duration !== null && <button type="button" className="intro-round" aria-label={playing ? 'Pause' : 'Play'}
        onClick={() => setPlaying(value => !value)}>
        {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
      </button>}
      <div className="intro-progress" aria-hidden="true">
        {SCENES.map((item, index) => <span key={item.id}><span style={{ width: fill(index) + '%' }} /></span>)}
      </div>
      <span className="intro-counter">{scene + 1} / {SCENES.length}</span>
      <button type="button" className="intro-button intro-next" onClick={() => scene === LAST ? replay() : go(scene + 1)}>
        {scene === LAST ? 'Replay' : 'Next'}
      </button>
    </footer>
  </div>, document.body);
}
```

- [ ] **Step 3: Write** `src/components/intro/intro.css`:

```css
/* The marketing intro. Loaded only with the intro chunk. Colours: docs/superpowers/specs/2026-12-16-marketing-intro-design.md §2. */
.intro { position: fixed; inset: 0; z-index: 80; display: flex; flex-direction: column; background: #F3FBF7; color: #0E2A3B;
  font: 15px/1.5 "Inter", system-ui, sans-serif; overflow: hidden; }
.intro button { font: inherit; cursor: pointer; }
.intro button:disabled { cursor: default; opacity: .65; }
.intro :focus-visible { outline: 3px solid #0E2A3B; outline-offset: 3px; }
.intro-top, .intro-bottom { display: flex; align-items: center; gap: 14px; padding: 18px clamp(16px, 3vw, 40px); }
.intro-top { justify-content: space-between; }
.intro-brand { display: flex; align-items: center; gap: 10px; font-weight: 750; font-size: 17px; letter-spacing: -.02em; }
.intro-brand-mark { width: 28px; height: 28px; border-radius: 8px; background: #0E2A3B; display: grid; place-items: center; }
.intro-brand-mark span { width: 10px; height: 10px; border-radius: 50%; background: #2EE6B0; }
.intro-top-actions { display: flex; gap: 10px; }
.intro-pill { min-height: 44px; min-width: 44px; padding: 0 16px; border-radius: 22px; border: 1.5px solid #0E2A3B; background: transparent;
  color: #0E2A3B; display: inline-flex; align-items: center; justify-content: center; gap: 8px; font-weight: 600; font-size: 14px; }
.intro-dark { border-color: #0E2A3B; background: #0E2A3B; color: #F3FBF7; }
.intro-narrow { display: none; }
.intro-stage { flex: 1; min-height: 0; overflow-y: auto; padding: 0 clamp(16px, 5.6vw, 72px); display: flex; flex-direction: column; justify-content: center; }
.intro-scene { max-width: 1180px; width: 100%; margin-inline: auto; }
.intro-badge { display: inline-block; margin: 0 0 16px; padding: 6px 12px; border-radius: 999px; background: #FFE27A; font-weight: 650; font-size: 13px;
  letter-spacing: .04em; text-transform: uppercase; }
.intro-h1 { margin: 0; font-size: clamp(34px, 4.7vw, 60px); line-height: 1.04; letter-spacing: -.03em; font-weight: 780; }
.intro-h1-concept { font-size: clamp(30px, 3.9vw, 50px); }
.intro-h1-finale { font-size: clamp(30px, 3.6vw, 46px); }
.intro-line { display: block; }
.intro-accent { color: #00A57F; }
.intro-lead { margin: 18px 0 0; max-width: 580px; font-size: clamp(16px, 1.5vw, 19px); color: #2F4A5C; }
.intro-hook, .intro-concept { display: grid; grid-template-columns: 1.15fr 1fr; gap: clamp(28px, 5vw, 64px); align-items: center; }
.intro-tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.intro-tile { min-height: 132px; padding: 22px; border: 0; border-radius: 20px; display: flex; flex-direction: column; justify-content: space-between;
  align-items: flex-start; text-align: left; }
.intro-tile span { font-size: 13px; font-weight: 650; }
.intro-tile strong { font-size: 22px; line-height: 1.15; letter-spacing: -.02em; }
.intro-points { margin: 20px 0 0; padding: 0; list-style: none; display: grid; gap: 10px; font-size: 16px; }
.intro-points li { display: flex; gap: 12px; align-items: flex-start; }
.intro-points svg { flex: none; margin-top: 2px; color: #00806A; }
.intro-panel { padding: 24px; border-radius: 24px; display: grid; gap: 12px; }
.intro-panel-title { margin: 0; font-size: 13px; font-weight: 650; letter-spacing: .04em; text-transform: uppercase; }
.intro-rows { margin: 0; padding: 0; list-style: none; display: grid; gap: 10px; }
.intro-rows li { padding: 13px 16px; border-radius: 14px; background: #fff; color: #0E2A3B; display: flex; justify-content: space-between; gap: 14px; }
.intro-rows span { color: #4A6476; text-align: right; }
.intro-tour-row { margin-top: 4px; padding: 12px 14px; border-radius: 14px; background: #0E2A3B; color: #F3FBF7; display: flex; flex-wrap: wrap;
  align-items: center; justify-content: space-between; gap: 10px; }
.intro-tour-buttons { display: flex; flex-wrap: wrap; gap: 8px; }
.intro-button { min-height: 44px; padding: 0 18px; border-radius: 22px; border: 0; background: #00806A; color: #fff; font-weight: 650; }
.intro-on-dark { background: #F3FBF7; color: #0E2A3B; }
.intro-outline-light { background: transparent; border: 1.5px solid #F3FBF7; color: #F3FBF7; white-space: nowrap; }
.intro-cards { margin: 20px 0 0; padding: 0; list-style: none; display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; }
.intro-card { padding: 18px; border-radius: 20px; background: #fff; border: 1.5px solid #CFE9DE; display: flex; flex-direction: column; gap: 10px; }
.intro-card h2 { margin: 0; font-size: 21px; line-height: 1.15; letter-spacing: -.02em; }
.intro-card p { margin: 0; flex: 1; color: #2F4A5C; }
.intro-tag { align-self: flex-start; padding: 4px 10px; border-radius: 999px; font-size: 13px; font-weight: 650; }
.intro-hood { margin-top: 18px; padding: 14px 18px; border-radius: 18px; background: #0E2A3B; color: #F3FBF7; display: flex; align-items: center; gap: 20px; }
.intro-hood p { margin: 0; flex: 1; font-size: 14px; }
.intro-hood strong { color: #2EE6B0; }
.intro-credit { margin: 8px 0 0; font-size: 12px; color: #4A6476; }
.intro-round { width: 44px; height: 44px; flex: none; border-radius: 50%; border: 1.5px solid #0E2A3B; background: transparent; color: #0E2A3B;
  display: grid; place-items: center; }
.intro-progress { flex: 1; display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px; }
.intro-progress > span { height: 6px; border-radius: 3px; background: #CFE9DE; overflow: hidden; }
.intro-progress > span > span { display: block; height: 100%; background: #00A57F; }
.intro-counter { min-width: 44px; text-align: right; font-weight: 650; font-size: 14px; }
.intro-next { padding: 0 22px; }
@keyframes intro-rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
.intro-rise { animation: intro-rise .6s cubic-bezier(.2, .7, .2, 1) both; }
.intro-d1 { animation-delay: .15s; } .intro-d2 { animation-delay: .3s; } .intro-d3 { animation-delay: .45s; }
@media (prefers-reduced-motion: reduce) { .intro-rise { animation: none; } }
@media (max-width: 639px) {
  .intro-wide { display: none; }
  .intro-narrow { display: inline; }
  .intro-stage { justify-content: flex-start; padding-top: 4px; padding-bottom: 12px; }
  .intro-hook, .intro-concept { grid-template-columns: minmax(0, 1fr); gap: 20px; }
  .intro-tile { min-height: 88px; padding: 14px; }
  .intro-tile strong { font-size: 18px; }
  .intro-panel { padding: 0; background: none !important; }
  .intro-panel-title, .intro-rows { display: none; }
  .intro-hood { flex-direction: column; align-items: stretch; }
  .intro-bottom { gap: 10px; padding-bottom: 22px; }
  .intro-progress { gap: 5px; }
  .intro-counter { display: none; }
}
```

- [ ] **Step 4: Type-check and build**

Run: `bun run build`
Expected: PASS. Until Task 5 mounts the overlay, nothing imports it, so Vite emits no intro chunk yet; `tsc --noEmit` still checks the files.

- [ ] **Step 5: Run the unit tests**

Run: `bun test src`
Expected: PASS, with no failures.

- [ ] **Step 6: Commit**

```bash
git add src/components/intro/intro-scenes.tsx src/components/intro/intro-overlay.tsx src/components/intro/intro.css
git commit -m "Build the intro's six scenes, controls, timer and sound toggle

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Host, top bar replay and browser tests

**Files:**
- Create: `src/components/intro/intro-host.tsx`
- Modify: `src/main.tsx` (imports; the `topbar-links` block; after `<TourOverlay />`)
- Modify: `src/styles.css` (append two rules after `.topbar-links`)
- Test: `e2e/intro.spec.ts`
- Create, untracked: `playwright.local.config.ts`

**Interfaces:**
- Consumes:
  - From Task 2: `introShouldPlay`, `markSeen`.
  - From Task 4: `IntroOverlay`, `IntroExit`.
  - `useTour().start(id: string): Promise<void>` from `src/components/tour/tour-provider.tsx`.
  - `Notice({ text, error })` from `src/components/page-chrome.tsx`.
- Produces: `IntroHost({ api }: { api: AccountApi })` and `replayIntro(): void`.

- [ ] **Step 1: Create the local Playwright config** as `playwright.local.config.ts`, untracked. Check that `git status` shows it as untracked and that it is not committed.

```ts
import base from './playwright.config';
import { defineConfig } from '@playwright/test';

// Local runs on port 4397, so they never collide with another checkout's preview. Not committed.
const url = 'http://127.0.0.1:4397/transaction-rules-demo/';
export default defineConfig({
  ...base,
  use: { ...base.use, baseURL: url },
  webServer: {
    ...(base.webServer as object),
    command: 'bun run build --base /transaction-rules-demo/ --outDir dist-e2e --emptyOutDir && bunx vite preview --base /transaction-rules-demo/ --outDir dist-e2e --host 127.0.0.1 --port 4397 --strictPort',
    url,
  },
});
```

- [ ] **Step 2: Write the failing browser tests** in `e2e/intro.spec.ts`:

```ts
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const intro = (page: Page) => page.locator('.intro');
const counter = (page: Page) => intro(page).locator('.intro-counter');

/** A first visit, with the intro allowed to play under automation. */
async function firstVisit(page: Page) {
  await page.addInitScript(() => localStorage.setItem('intro-autoplay', '1'));
  await page.goto('');
  await expect(intro(page)).toBeVisible();
}

async function pause(page: Page) {
  await intro(page).getByRole('button', { name: 'Pause', exact: true }).click();
}

async function nextScene(page: Page, times = 1) {
  for (let i = 0; i < times; i += 1) await intro(page).getByRole('button', { name: 'Next', exact: true }).click();
}

test('the intro plays on a first visit and stays closed after Esc', async ({ page }) => {
  await firstVisit(page);
  await expect(intro(page)).toHaveAttribute('aria-modal', 'true');
  await expect(intro(page).getByRole('heading', { level: 1 })).toHaveText('Post yesterday. Forecast tomorrow. Launch products without code.');
  await page.keyboard.press('Escape');
  await expect(intro(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Accounts', level: 1 })).toBeVisible();
  await expect(intro(page)).toHaveCount(0);
});

test('Next walks all six scenes and Replay starts again', async ({ page }) => {
  await firstVisit(page);
  await pause(page);
  const headlines = [
    'Money that arrives late still lands on the right day.', 'Every live account knows its future.',
    'Make an exception without a new product.', 'Launch a product without a release.', 'Don’t take our word for it.',
  ];
  for (const [index, headline] of headlines.entries()) {
    await nextScene(page);
    await expect(intro(page).getByRole('heading', { level: 1 })).toHaveText(headline);
    await expect(counter(page)).toHaveText(`${index + 2} / 6`);
  }
  await expect(intro(page).getByText('Music: “Easy Lemon” Kevin MacLeod (incompetech.com), CC BY 4.0, shortened')).toBeVisible();
  await intro(page).getByRole('button', { name: 'Replay', exact: true }).click();
  await expect(counter(page)).toHaveText('1 / 6');
});

test('a tour card hands off to the guided tour', async ({ page }) => {
  await firstVisit(page);
  await pause(page);
  await nextScene(page, 5);
  const card = intro(page).getByRole('listitem').filter({ hasText: 'Back-value a deposit' });
  await card.getByRole('button', { name: 'Start · 6 steps' }).click();
  await expect(intro(page)).toHaveCount(0);
  const tourCard = page.getByRole('dialog', { name: 'Guided tour' });
  await expect(tourCard).toContainText('1 of 6');
  await page.reload();
  await expect(tourCard).toContainText('1 of 6');
  await expect(intro(page)).toHaveCount(0);
});

test('a concept page starts its own tour', async ({ page }) => {
  await firstVisit(page);
  await pause(page);
  await nextScene(page, 2);
  await intro(page).getByRole('button', { name: 'Start this tour' }).click();
  await expect(page.getByRole('dialog', { name: 'Guided tour' })).toContainText('1 of 8');
});

test('the top bar replays the intro', async ({ page }) => {
  await firstVisit(page);
  await intro(page).getByRole('button', { name: 'Skip intro · Esc' }).click();
  await expect(intro(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Intro', exact: true }).click();
  await expect(intro(page)).toBeVisible();
  await expect(counter(page)).toHaveText('1 / 6');
});

test('keyboard: focus stays in the intro and arrows change scenes', async ({ page }) => {
  await firstVisit(page);
  await pause(page);
  for (let i = 0; i < 14; i += 1) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.querySelector('.intro')!.contains(document.activeElement))).toBe(true);
  }
  await intro(page).getByRole('button', { name: 'Next', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(counter(page)).toHaveText('2 / 6');
  await page.keyboard.press('ArrowLeft');
  await expect(counter(page)).toHaveText('1 / 6');
});

test('reduced motion: nothing advances on its own', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await firstVisit(page);
  await expect(intro(page).getByRole('button', { name: 'Pause' })).toHaveCount(0);
  await page.waitForTimeout(10_000);
  await expect(counter(page)).toHaveText('1 / 6');
});

test('sound is fetched only when it is turned on', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'network behaviour, checked once');
  const requests: string[] = [];
  page.on('request', request => { if (request.url().includes('easy-lemon.mp3')) requests.push(request.url()); });
  await firstVisit(page);
  await page.waitForTimeout(1_000);
  expect(requests).toHaveLength(0);
  await intro(page).getByRole('button', { name: 'Sound off' }).click();
  await expect.poll(() => requests.length).toBeGreaterThan(0);
  await expect(intro(page).getByRole('button', { name: 'Sound on' })).toHaveAttribute('aria-pressed', 'true');
});

test.describe('phone width', () => {
  test.use({ viewport: { width: 375, height: 812 } });
  test('every scene fits 375 px', async ({ page }) => {
    await firstVisit(page);
    await pause(page);
    for (let scene = 1; scene <= 6; scene += 1) {
      await expect(intro(page).getByRole('heading', { level: 1 })).toBeVisible();
      await expect(intro(page).getByRole('button', { name: scene === 6 ? 'Replay' : 'Next', exact: true })).toBeInViewport();
      const overflow = await intro(page).evaluate(element => element.scrollWidth - element.clientWidth);
      expect(overflow, `scene ${scene}`).toBeLessThanOrEqual(0);
      if (scene < 6) await nextScene(page);
    }
  });
});
```

`toBeInViewport` and the `.intro` locator rely on the overlay's fixed layout. The `.intro-counter` is hidden below 640 px, so the phone test does not read it.

- [ ] **Step 3: Run the tests and see them fail**

Run: `bunx playwright test -c playwright.local.config.ts e2e/intro.spec.ts --project chromium`
Expected: FAIL. Every test times out waiting for `.intro`, because nothing mounts it yet.

- [ ] **Step 4: Write** `src/components/intro/intro-host.tsx`:

```tsx
import { useEffect, useState } from 'react';
import type { AccountApi } from '../../account-api';
import { introShouldPlay, markSeen } from '../../lib/intro';
import { Notice } from '../page-chrome';
import { useTour } from '../tour/tour-provider';
import type { IntroExit, IntroOverlay as Overlay } from './intro-overlay';

const REPLAY = 'intro-replay';

/** Opens the intro again, from the top bar. */
export const replayIntro = () => dispatchEvent(new Event(REPLAY));

const message = (failure: unknown) => failure instanceof Error ? failure.message : String(failure);

/** Always loaded and small: decides whether the intro opens, loads its chunk, and hands off when it closes. */
export function IntroHost({ api }: { api: AccountApi }) {
  const { start } = useTour();
  const [open, setOpen] = useState(() => introShouldPlay(localStorage, navigator.webdriver));
  const [Component, setComponent] = useState<typeof Overlay>();
  const [failure, setFailure] = useState('');

  useEffect(() => {
    const replay = () => setOpen(true);
    addEventListener(REPLAY, replay);
    return () => removeEventListener(REPLAY, replay);
  }, []);

  useEffect(() => {
    if (!open || Component) return;
    let live = true;
    // The intro is its own chunk. If it cannot load (offline), the intro simply stays closed.
    import('./intro-overlay')
      .then(module => { if (live) setComponent(() => module.IntroOverlay); })
      .catch(() => { if (live) setOpen(false); });
    return () => { live = false; };
  }, [open, Component]);

  const close = (exit?: IntroExit) => {
    markSeen(localStorage);
    setOpen(false);
    if (exit?.hash) location.hash = exit.hash;
    if (exit?.tour) {
      setFailure('');
      location.hash = '#/accounts';
      void start(exit.tour).catch(cause => setFailure('The tour could not start: ' + message(cause)));
    }
  };

  return <>
    {open && Component && <Component api={api} onClose={close} />}
    {failure && <div className="intro-failure">
      <Notice text={failure} error />
      <button type="button" className="source-link" onClick={() => setFailure('')}>Dismiss</button>
    </div>}
  </>;
}
```

- [ ] **Step 5: Mount the host and add the top bar Intro button** in `src/main.tsx`.

Add this import after the `TourList` import:

```tsx
import { IntroHost, replayIntro } from './components/intro/intro-host';
```

Replace the `topbar-links` opening and the Tour link:

```tsx
        <div className="topbar-links">
          <a className="source-link" href="#/accounts" onClick={() => {
```

with:

```tsx
        <div className="topbar-links">
          <button type="button" className="source-link" onClick={replayIntro}>Intro</button>
          <a className="source-link" href="#/accounts" onClick={() => {
```

Replace:

```tsx
    <TourOverlay />
```

with:

```tsx
    <TourOverlay />
    <IntroHost api={browserAccountApi} />
```

- [ ] **Step 6: Add the always-loaded styles.** In `src/styles.css`, directly after the line that starts `.topbar-links {`, add:

```css
.topbar-links button.source-link { padding: 0; border: 0; background: none; cursor: pointer; font: inherit; font-size: 13px; font-weight: 630; }
.intro-failure { position: fixed; z-index: 62; top: 12px; left: 50%; transform: translateX(-50%); width: min(560px, calc(100vw - 24px)); display: grid; gap: 6px; justify-items: end; padding: 10px; border-radius: 10px; background: var(--surface); box-shadow: 0 6px 24px #0e2a3b33; }
```

- [ ] **Step 7: Run the intro tests in Chromium**

Run: `bunx playwright test -c playwright.local.config.ts e2e/intro.spec.ts --project chromium`
Expected: PASS, 9 tests.

- [ ] **Step 8: Run the intro tests in Firefox**

Run: `bunx playwright test -c playwright.local.config.ts e2e/intro.spec.ts --project firefox`
Expected: 8 passed and 1 skipped (the sound test).

- [ ] **Step 9: Run the whole suite in Chromium,** to show that `navigator.webdriver` keeps the intro out of every other spec.

Run: `bunx playwright test -c playwright.local.config.ts --project chromium`
Expected: every test passes, except the tests that were already skipped before this change.

- [ ] **Step 10: Run the unit tests and the build**

Run: `bun test src && bun run build`
Expected: both pass. The build output lists a separate `assets/intro-overlay-*.js` chunk and a separate `assets/intro-overlay-*.css`.

- [ ] **Step 11: Commit**

```bash
git add src/components/intro/intro-host.tsx src/main.tsx src/styles.css e2e/intro.spec.ts
git commit -m "Play the intro on a first visit, replay it from the top bar, and hand off to the tours

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Measure, document, review and release

**Files:**
- Modify: `PLAN.md` (the "GitHub Pages releases" table and its status line)
- Modify: `INFORMATION-ARCHITECTURE.md` (the "Dates, states, and navigation behavior" list)

**Interfaces:**
- Consumes: everything above. Produces: the release.

- [ ] **Step 1: Measure the chunk sizes.** Measure the intro chunk on this branch, then measure the main bundle against the branch's merge base in a throwaway worktree:

```bash
bun run build
for f in dist/assets/intro-overlay-*.js dist/assets/intro-overlay-*.css; do printf '%s %s bytes, %s gzipped\n' "$f" "$(wc -c < "$f")" "$(gzip -c "$f" | wc -c)"; done
ls -l dist/assets/index-*.js
git worktree add ../intro-baseline "$(git merge-base origin/main HEAD)"
(cd ../intro-baseline && bun install --frozen-lockfile >/dev/null && bun run build >/dev/null && ls -l dist/assets/index-*.js)
git worktree remove --force ../intro-baseline
```

Expected:
- The intro JS chunk is at most 25,600 bytes.
- The main `index-*.js` on this branch is at most 1,536 bytes larger than the baseline's, plus Vite's preload helper (about 1,345 bytes).

Write down the chunk JS size, chunk CSS size, gzipped size and main-bundle growth for Step 3. If either budget is exceeded, stop and report it before going on.

- [ ] **Step 2: Note the intro in the information architecture.** In `INFORMATION-ARCHITECTURE.md`, after the bullet that starts `- **Guided tour.**`, add:

```markdown
- **Intro.** A first-time visitor sees a six-scene overlay that sells the engine in business terms: a hook, then one page each for backdating, forecasting, account rules and products as data, then the tours. It plays while the workspace seeds and ends by starting a tour or letting the visitor explore. The top bar's **Intro** button replays it. Sound is off until the visitor turns it on. [Design](docs/superpowers/specs/2026-12-16-marketing-intro-design.md).
```

- [ ] **Step 3: Add the release row** to the `PLAN.md` "GitHub Pages releases" table, after the *Live instalment accounts* row. Fill the bracketed values with the Step 1 measurements, and with the commit and the date after Step 7:

```markdown
| Marketing intro | A first-time visitor sees a six-scene intro: the engine's value, one business page per tour concept, and the tours, with the technology as an "under the hood" note. Skip, Esc, Back, Next, Pause and a sound toggle work; it replays from the top bar; it starts a tour directly. **Shipped** [date]: an overlay chunk of [N] bytes ([G] gzipped) plus [C] bytes of CSS, loaded only when the intro opens; the main bundle grew [H] bytes. Music is "Easy Lemon" Kevin MacLeod (incompetech.com), CC BY 4.0, a 60 s excerpt fetched only when sound is turned on. Checked: `bun test src`, the Rust suite, `e2e/intro.spec.ts` in Chromium and Firefox locally and WebKit in CI, and the full suite in Chromium. Pages check ([date], deploy of [sha]): [what was checked]. [Design](docs/superpowers/specs/2026-12-16-marketing-intro-design.md). |
```

Also change the status line above the table, from `Status as of 2026-12-16: every release in the table, through *Live instalment accounts on transaction-rules 0.4.0*, is shipped.` to `Status as of [date]: every release in the table, through *Marketing intro*, is shipped.`

- [ ] **Step 4: Run every gate**

```bash
cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4
bun test src
bun run build
bunx playwright test -c playwright.local.config.ts --project chromium
bunx playwright test -c playwright.local.config.ts --project firefox
```

Expected: everything passes, apart from tests that were already skipped before this change.

- [ ] **Step 5: Commit the documentation**

```bash
git add PLAN.md INFORMATION-ARCHITECTURE.md
git commit -m "Record the marketing intro in the plan and the information architecture

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 6: Run WebKit in CI.** Push the branch (not main), then start the workflow:

```bash
git push -u origin HEAD
gh workflow run browsers.yml --ref "$(git branch --show-current)"
gh run list --workflow browsers.yml --branch "$(git branch --show-current)" --limit 1
```

Expected: the `webkit` and `firefox` jobs both pass. Read the result with `gh run view <id>` once it has finished, rather than polling.

- [ ] **Step 7: Review before main**
  1. Run an Opus whole-branch review of `origin/main..HEAD` against the spec and this plan's Global constraints.
  2. Run Codex from its own worktree copy:

     ```bash
     git worktree add ../intro-codex "$(git branch --show-current)"
     (cd ../intro-codex && codex exec review --base origin/main)
     ```

  3. Fix what holds up, rerun Step 4's gates, and run Codex once more at most. Two passes is the limit.
  4. Remove the worktree with `git worktree remove ../intro-codex`.

- [ ] **Step 8: Release.** Once every gate passes and the reviews are addressed, push to main:

```bash
git fetch origin && git rebase origin/main
bun test src && bun run build
git push origin HEAD:main
gh run list --workflow pages.yml --limit 1
```

When the Pages workflow has finished, check the deployed site, https://freesidenomad.github.io/transaction-rules-demo/, in a fresh browser profile. That is, check it in the browser pane after clearing site data, or in a private window:
- the intro plays;
- all six scenes read as in the spec;
- Sound on plays music;
- **Start · 6 steps** opens the savings tour;
- a reload shows no intro;
- **Intro** in the top bar replays it.

Record what was checked in the PLAN.md row (Step 3's Pages check), then commit and push that one-line change to main:

```bash
git add PLAN.md
git commit -m "Record the Pages check of the marketing intro

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push origin HEAD:main
```
