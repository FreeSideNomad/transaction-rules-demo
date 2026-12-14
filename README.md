# Transaction Rules

Browser-only application built with React, TypeScript, shadcn/ui, Tailwind, Zustand, Bun, and Vite. The worker calls the pinned `transaction-rules 0.3.1` engine through WASM. See [the implementation plan](PLAN.md) and [information architecture](INFORMATION-ARCHITECTURE.md).

[Open the GitHub Pages app](https://freesidenomad.github.io/transaction-rules-demo/).

## Local toolchain

The engine compiles SQLite from C source, and Apple clang cannot target wasm32. On macOS, install LLVM and the Rust target once.

```sh
brew install llvm
rustup target add wasm32-unknown-unknown
```

You also need `wasm-bindgen-cli` 0.2.130 (`cargo install wasm-bindgen-cli --version 0.2.130 --locked`), which provides the `wasm-bindgen` build tool and the wasm test runner. The WebAssembly storage contract tests will also need chromedriver (`brew install chromedriver`).

`.cargo/config.toml` points the wasm32 C compiler and archiver at Homebrew's LLVM in `/opt/homebrew`. Environment variables override it. CI sets `CC_wasm32_unknown_unknown=clang` and `AR_wasm32_unknown_unknown=llvm-ar`. Set the same two variables if your LLVM is installed elsewhere. Run Cargo from the repository root or below so that it finds this file.

## Run locally

Install Bun, Rust with the `wasm32-unknown-unknown` target, and `wasm-bindgen-cli` 0.2.130. Then run these commands from the project directory.

```sh
bun install --frozen-lockfile
bun run build:engine
bun run dev
```

`bun run build` checks TypeScript and outputs a static site in `dist/`. Build the engine first so the static site includes its WASM assets. `cargo test --locked --manifest-path engine/Cargo.toml` runs native regression cases.

## Current implementation

- **Accounts** opens a named live savings account from the bundled published revision. Preview the opening deposit before saving, then find and reopen the saved account from the directory.
- **Tiered Savings** previews same-day and backdated deposits and withdrawals, plus dated margin changes, through the Rust engine. Day end previews postings through a selected target business date, which becomes the next open day when confirmed. Posting details show the source, position changes, and previous versus recalculated amounts for replay adjustments. Applying saves the snapshot, ledger, and operation details together in IndexedDB.
- **Savings Terms** shows the effective interest margin and its value history, the rules resolved on a selected date, and links from committed margin changes to the engine's replay adjustments.
- **Fixed Mortgage** compares a 360-payment baseline with a scenario. Fix or unfix multiple instalments, enter zero for a payment holiday, choose the solve date, and optionally adjust the final payment to pay off exactly. Save the scenario to reopen the forecast from IndexedDB.
- **Product Studio** validates and publishes editable Account Type JSON as immutable local revisions. Open an account from a published revision and use the shared screens for its configured positions, transaction types, day ends, forecasts, and instalment solves. Studio also provides a month grid for a sample calendar. Structured editors and catalog management are planned.

## API boundary

`src/account-api.ts` defines the transport-independent contract used by the shared account screens. Describe and publish an Account Type revision, open and restore an account, and preview and apply an action through the same interface for every configuration. `src/account-browser-api.ts` implements that contract using IndexedDB and the typed worker transport in `src/engine-api.ts`. The worker loads the generated WASM module and forwards each request to the Rust adapter. Requests carry civil dates and decimals as strings. Account snapshots and replay history travel as opaque JSON strings so JavaScript preserves Rust’s 64-bit engine identifiers exactly. Financial positions and posting results come from Rust. Savings and mortgage use the same REST client, service worker, and account screens as published Account Types. Their product definitions and fresh seed inputs live in `engine/fixtures`.

The adapter accepts account snapshots and history as input and returns a candidate snapshot and ledger. A preview never writes storage. `src/persistence.ts` commits the accepted result against its expected revision. Zustand owns navigation state. A future HTTP transport can implement the same application-facing contract.

## Deployment

GitHub Actions runs the native and WebAssembly tests, builds the static app with the Pages base path, and deploys it on pushes to `main`. A deployment can also be triggered manually from the Actions tab.

Third-party notices for the bundled mortgage fixture and shadcn/ui components are in `LICENSES/`.
