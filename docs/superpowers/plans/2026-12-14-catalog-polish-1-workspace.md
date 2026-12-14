# Catalog and polish 1: workspace seed top-up and reset — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Returning browsers receive newly bundled demo products, and the app has a Workspace page whose Reset restores the demo seed.

**Architecture:** `Service::ensure_seeded` seeds any bundle that is missing from an already-seeded workspace (spec D6). The React app gets a `#/workspace` page that calls the existing `POST /api/v1/workspace/reset` through `AccountApi.resetWorkspace()` (spec D7, reset part only).

**Tech Stack:** Rust (engine/, `cargo test --manifest-path engine/Cargo.toml`), React 19 + TypeScript, openapi-fetch, Playwright.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-12-14-catalog-and-polish-design.md`.
- A bundle is "missing" only if BOTH its `product_revision` and its seed account `id` are absent. Never modify an existing type or account.
- Engine pinned `transaction-rules = "=0.3.1"`; do not change Cargo dependencies.
- UI copy is sentence case; amounts come from the API as strings.
- Commit messages are imperative, plain English, and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

### Task 1: Seed missing bundles into a seeded workspace

**Files:**
- Modify: `engine/src/service.rs` (`ensure_seeded`, new `top_up`)
- Test: `engine/src/tests/service.rs`

**Interfaces:**
- Consumes: `Store::account_type(&str) -> RepoResult<Option<AccountTypeRecord>>`, `Store::account(&str) -> RepoResult<Option<AccountRecord>>`, `Store::mark_seeded()`, `seed::BUNDLES`, `Bundle::seed()`.
- Produces: `ensure_seeded` behaviour only (no new public API).

- [ ] **Step 1: Write the failing tests** (append to `engine/src/tests/service.rs`; reuse its `empty()` helper and `SEEDS` constant)

```rust
#[test]
fn a_seeded_workspace_receives_bundles_it_is_missing() {
    let service = empty();
    // An older release seeded this workspace before any of today's bundles existed.
    block_on(service.store_for_tests().mark_seeded()).unwrap();
    block_on(service.ensure_seeded()).unwrap();
    for (account, revision) in SEEDS {
        assert!(block_on(service.store_for_tests().account(account)).unwrap().is_some(), "{account}");
        assert!(block_on(service.store_for_tests().account_type(revision)).unwrap().is_some(), "{revision}");
    }
    // Running it again adds nothing.
    block_on(service.ensure_seeded()).unwrap();
    assert_eq!(block_on(service.store_for_tests().accounts()).unwrap().len(), SEEDS.len());
}

#[test]
fn the_top_up_leaves_a_bundle_alone_when_its_revision_exists() {
    let service = seeded();
    let account_count = block_on(service.store_for_tests().accounts()).unwrap().len();
    // Same revisions, no new accounts: nothing is re-seeded.
    block_on(service.ensure_seeded()).unwrap();
    assert_eq!(block_on(service.store_for_tests().accounts()).unwrap().len(), account_count);
}
```

If `Service` has no accessor for its store, add to `impl Service` in `engine/src/service.rs`:

```rust
    #[cfg(test)]
    pub(crate) fn store_for_tests(&self) -> &dyn Store {
        &*self.store
    }
```

(If an equivalent accessor already exists, use it and drop this one.)

- [ ] **Step 2: Run to verify the first test fails**

Run: `cargo test --manifest-path engine/Cargo.toml a_seeded_workspace_receives`
Expected: FAIL — account `tiered-savings` missing.

- [ ] **Step 3: Implement** in `engine/src/service.rs`:

```rust
    pub async fn ensure_seeded(&self) -> ApiResult<()> {
        if self.store.is_seeded().await? {
            self.store.backfill_lineage().await?;
            self.store
                .backfill_calendar_bindings(&|body| normalised(body).ok())
                .await?;
            self.backfill().await?;
            return self.top_up().await;
        }
        self.reset().await?;
        for bundle in &seed::BUNDLES {
            self.seed(bundle).await?;
        }
        Ok(self.store.mark_seeded().await?)
    }

    /// Seeds the bundles an older release did not have. A bundle counts as
    /// missing only when neither its revision nor its account exists.
    async fn top_up(&self) -> ApiResult<()> {
        for bundle in &seed::BUNDLES {
            let seed = bundle.seed()?;
            if self.store.account_type(&seed.product_revision).await?.is_none()
                && self.store.account(&seed.id).await?.is_none()
            {
                self.seed(bundle).await?;
            }
        }
        Ok(())
    }
```

Check `backfill()` tolerates a revision that does not exist yet (it runs before `top_up`); if `backfill_presentation` errors on a missing revision, move `self.backfill().await?` after `top_up`.

- [ ] **Step 4: Run the whole native suite**

Run: `cargo test --locked --manifest-path engine/Cargo.toml`
Expected: all pass.

- [ ] **Step 5: Commit** — `git commit -am "Seed bundles a returning workspace is missing"` (with the Co-Authored-By trailer).

### Task 2: Workspace page with Reset

**Files:**
- Modify: `src/account-api.ts` (add `resetWorkspace(): Promise<void>` to `AccountApi`)
- Modify: `src/account-browser-api.ts` (implement it)
- Create: `src/components/workspace-page.tsx`
- Modify: `src/main.tsx` (route `workspace`, sidebar link "Workspace" under "Account workspace", icon `DatabaseBackup` or `HardDrive` from lucide-react)
- Modify: `src/styles.css` only if needed
- Test: `e2e/workspace.spec.ts`
- Also update any other `AccountApi` implementations or test doubles that TypeScript flags (`bun run build` reveals them).

**Interfaces:**
- Produces: `AccountApi.resetWorkspace(): Promise<void>`; component `WorkspacePage({ api }: { api: AccountApi })`; route path `#/workspace` (`pages.workspace = { path: 'workspace', label: 'Workspace' }`). Plan 7 (export/import) adds sections to this same page.

- [ ] **Step 1: Write the failing e2e test** `e2e/workspace.spec.ts`:

```ts
import { expect, panel, resetWorkspace, savingsLink, test } from './fixtures';

test('resetting the workspace restores the demo accounts', async ({ page }) => {
  await resetWorkspace(page);
  // Change something: open an extra account is heavy, so rename-free check: post a deposit.
  await savingsLink(page).click();
  const before = await page.locator('main').innerText();
  await page.getByRole('button', { name: 'Deposit' }).first().click();
  await page.getByLabel('Amount').fill('5');
  await page.getByRole('button', { name: /preview/i }).click();
  await page.getByRole('button', { name: /apply|confirm/i }).click();
  await expect(page.locator('main')).not.toHaveText(before);

  await page.getByRole('link', { name: 'Workspace' }).click();
  await expect(page.getByRole('heading', { name: 'Workspace', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Reset to demo data' }).click();
  await page.getByRole('button', { name: 'Confirm reset' }).click();
  await expect(page.getByRole('status')).toContainText('Workspace reset');

  await page.getByRole('link', { name: 'All accounts' }).click();
  await savingsLink(page).click();
  await expect(page.locator('main')).toHaveText(before);
});

test('cancelling a reset keeps the workspace', async ({ page }) => {
  await resetWorkspace(page);
  await page.getByRole('link', { name: 'Workspace' }).click();
  await page.getByRole('button', { name: 'Reset to demo data' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Reset to demo data' })).toBeVisible();
});
```

Before relying on the deposit selectors, read `e2e/smoke.spec.ts` and copy its exact deposit-posting steps (button and label names) instead of the guesses above; `panel` may be unused — drop the import if so.

- [ ] **Step 2: Run to verify it fails**

Run: `bun run build:engine && bunx playwright test e2e/workspace.spec.ts --project chromium`
Expected: FAIL — no "Workspace" link.

- [ ] **Step 3: Implement.**

`src/account-api.ts` — add to `AccountApi`:

```ts
  /** Deletes all data and restores the bundled demo accounts. */
  resetWorkspace(): Promise<void>;
```

`src/account-browser-api.ts` — inside the returned object:

```ts
    resetWorkspace: async () => { await result(client.POST('/workspace/reset', {})); },
```

`src/components/workspace-page.tsx`:

```tsx
import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { AccountApi } from '../account-api';
import { Notice, PageTitle } from './page-chrome';
import { Button } from './ui/button';

export function WorkspacePage({ api }: { api: AccountApi }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  async function reset() {
    setBusy(true); setError(''); setMessage('');
    try {
      await api.resetWorkspace();
      setMessage('Workspace reset. The demo accounts and product revisions are restored.');
    } catch (failure) {
      setError(String(failure));
    } finally {
      setBusy(false); setConfirming(false);
    }
  }
  return <>
    <PageTitle title="Workspace" description="This browser keeps every account and product revision in its own database." />
    <Notice text={error} error />
    <section className="panel">
      <div className="panel-head"><h2>Reset to demo data</h2></div>
      <div className="panel-body workspace-actions">
        <p>Deletes every account, posting and published revision in this browser, then restores the bundled demo accounts.</p>
        {confirming
          ? <div className="button-row" role="group" aria-label="Confirm reset">
              <Button variant="destructive" disabled={busy} onClick={() => void reset()}>Confirm reset</Button>
              <Button variant="outline" disabled={busy} onClick={() => setConfirming(false)}>Cancel</Button>
            </div>
          : <Button variant="outline" onClick={() => setConfirming(true)}><RotateCcw size={16} aria-hidden="true" /> Reset to demo data</Button>}
        <p role="status">{message}</p>
      </div>
    </section>
  </>;
}
```

Check `Button` supports `variant="destructive"` / `"outline"` in `src/components/ui/button.tsx`; use what exists. Check `PageTitle`'s prop names in `page-chrome.tsx`. Add minimal CSS only if `.workspace-actions`/`.button-row` look wrong (`display: grid; gap: 12px; justify-items: start` matches `.workspace-blocked .panel-body`).

`src/main.tsx`: add `workspace: { path: 'workspace', label: 'Workspace' }` to `pages`; add `{ page: 'workspace', icon: HardDrive, label: 'Workspace' }` to the "Account workspace" nav group's links; render `{page === 'workspace' && <WorkspacePage api={browserAccountApi} />}` inside `WorkspaceGate`. Breadcrumb works through `pages[page].label`.

- [ ] **Step 4: Run tests**

Run: `bun test src && bun run build && bunx playwright test --project chromium`
Expected: all pass (existing specs still green).

- [ ] **Step 5: Commit** — `git add -A src e2e && git commit -m "Add a Workspace page that resets to the demo data"` (with trailer).
