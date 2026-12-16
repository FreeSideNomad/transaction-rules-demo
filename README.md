# Transaction Rules

Browser-only application built with React, TypeScript, shadcn/ui, Tailwind, Zustand, Bun, and Vite. The worker calls the pinned `transaction-rules 0.4.0` engine through WASM. See [the implementation plan](PLAN.md) and [information architecture](INFORMATION-ARCHITECTURE.md).

[Open the GitHub Pages app](https://freesidenomad.github.io/transaction-rules-demo/).

## Local toolchain

The engine compiles SQLite from C source, and Apple clang cannot target wasm32. On macOS, install LLVM and the Rust target once.

```sh
brew install llvm
rustup target add wasm32-unknown-unknown
```

You also need `wasm-bindgen-cli` 0.2.130 (`cargo install wasm-bindgen-cli --version 0.2.130 --locked`), which provides the `wasm-bindgen` build tool and the wasm test runner. The WebAssembly storage contract test needs a chromedriver that matches your Chrome, or a browser you open yourself (see [Test](#test)).

`.cargo/config.toml` points the wasm32 C compiler and archiver at Homebrew's LLVM in `/opt/homebrew`. Environment variables override it. CI sets `CC_wasm32_unknown_unknown=clang` and `AR_wasm32_unknown_unknown=llvm-ar`. Set the same two variables if your LLVM is installed elsewhere. Run Cargo from the repository root or below so that it finds this file.

## Run locally

Install Bun, Rust with the `wasm32-unknown-unknown` target, and `wasm-bindgen-cli` 0.2.130. Then run these commands from the project directory.

```sh
bun install --frozen-lockfile
bun run build:engine
bun run dev
```

`bun run build` checks TypeScript and outputs a static site in `dist/`. Build the engine first so the static site includes its WASM assets.

## Test

```sh
cargo test --locked --manifest-path engine/Cargo.toml   # native engine, service, router and OpenAPI conformance
bunx playwright install chromium webkit firefox          # once
bunx playwright test                                     # browser end-to-end (Chromium, WebKit and Firefox)
```

The end-to-end suite builds the app under the Pages base path into `dist-e2e/`, serves it with `vite preview` on port 4317, and drives both demos: a backdated deposit and a day end on savings, a saved mortgage scenario and a rate override, reloads, and the second-tab lock. Before each test it restores the seed data with `window.__resetWorkspace()`, which the app defines only when served from `localhost` or `127.0.0.1`. CI runs Chromium before the deploy, and Firefox and WebKit in a separate job that does not gate it. WebKit runs in a persistent context, because its private contexts have no OPFS.

The repository contract test also runs against OPFS in a browser: `CHROMEDRIVER=/path/to/chromedriver cargo test --locked --manifest-path engine/Cargo.toml --target wasm32-unknown-unknown --lib repository_contract`. Without chromedriver, set `NO_HEADLESS=1` and open the printed address in a browser.

## Offline

The app keeps working offline after it loads: the engine, the database and every page run in the browser, and `e2e/offline.spec.ts` checks that nothing is fetched once the workspace is ready. Reloading the page needs the network, because the app has no service worker.

## Current implementation

- **Accounts** opens a named live savings account from the bundled published revision. Preview the opening deposit before saving, then find and reopen the saved account from the directory.
- **Tiered Savings** previews same-day and backdated deposits and withdrawals, plus dated margin changes, through the Rust engine. Day end previews postings through a selected target business date, which becomes the next open day when confirmed. Posting details show the source, position changes, and previous versus recalculated amounts for replay adjustments. Applying saves the snapshot, ledger, and operation details together.
- **Savings Terms** shows the effective interest margin and its value history, the rules resolved on a selected date, and links from committed margin changes to the engine's replay adjustments.
- **Fixed Mortgage** is a live account opened on 2026-01-15 and advanced to the business date 2026-12-31. Its 2026 instalments are posted and frozen. Its **Schedule** section lets you fix or unfix future instalments and re-solve the rest, and **Run forecast** projects a copy from the business date. **Fixed Mortgage · forecast** is its forecast twin: it compares a 360-payment baseline with a scenario. Fix or unfix multiple instalments, enter zero for a payment holiday, choose the solve date, and optionally adjust the final payment to pay off exactly. Save the scenario to reopen the forecast later.
- **Product Studio** validates and publishes Account Type revisions from drafts edited in structured sections, with no JSON needed, as immutable local revisions. Drafts autosave in the browser. Open an account from a published revision and use the shared screens for its configured positions, transaction types, day ends, forecasts, and instalment solves. Studio also has a calendar catalog with revision pages, a month grid for editing holidays in Schedules & calendars, and compares two revisions, or a draft with a revision, on the same opening inputs.

## API boundary

`api/openapi.yaml` is the REST contract. `src/account-api.ts` aliases its generated types (`src/api/schema.d.ts`) for the shared account screens, and `src/account-browser-api.ts` calls the API with `openapi-fetch`. Its transport, `src/worker-fetch.ts`, posts each request to a dedicated worker (`src/backend-worker.ts`) instead of the network. The worker takes a Web Lock on the workspace, loads the WASM module, and calls Rust: an `axum` router, the account service, and SQLite stored in the Origin Private File System. Requests are handled one at a time. A second tab shows that the workspace is open elsewhere and asks you to close the other tab and reload; it never takes over by itself. Closing or leaving a page terminates its worker, which releases the lock. Worker requests do not appear in the Network tab, so the dev server shows a request log of the last 200.

The database is seeded from `engine/fixtures` on first start. Data saved in IndexedDB by earlier releases is no longer read. A preview never changes the account; applying it commits the candidate against the expected revision. Zustand owns navigation state. A future server can run the same router over HTTP, and the client then uses `fetch`.

## Deployment

GitHub Actions runs the native tests, the OPFS repository contract test in headless Chrome, and the Chromium end-to-end suite, then builds the static app with the Pages base path and deploys it on pushes to `main`. A failing test stops the release. A deployment can also be triggered manually from the Actions tab.

Third-party notices for the bundled mortgage fixture, shadcn/ui components and the intro music ("Easy Lemon" Kevin MacLeod (incompetech.com), CC BY 4.0) are in `LICENSES/`.
