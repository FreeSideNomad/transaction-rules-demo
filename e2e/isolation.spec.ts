import { expect, resetWorkspace, test } from './fixtures';

// Guards the worker's shared, seeded context (see e2e/fixtures.ts): what one test writes must be gone
// when the next starts, and the restored workspace must equal a freshly seeded one.
// Red run: `E2E_SKIP_RESTORE=1` hands out pages without restoring, and the second test fails.

type Calendar = { lineage: string; revision: string; calendar: unknown };
const calendars = () => window.__getApi!('calendar-revisions').then(response => response.body as unknown as Calendar[]);

test.describe('the shared seeded context', { tag: '@cross' }, () => {
  test.describe.configure({ mode: 'serial' });
  let seeded = 0;

  test('a test writes to the workspace and to local storage', async ({ page }) => {
    await resetWorkspace(page);
    seeded = (await page.evaluate(calendars)).length;
    const status = await page.evaluate(async () => {
      const base = (await window.__getApi!('calendar-revisions').then(r => r.body as unknown as Calendar[]))
        .find(c => c.lineage === 'bank_fixture')!;
      localStorage.setItem('isolation-guard', 'written');
      return (await window.__postApi!('calendar-revisions', { calendar: base.calendar, base_revision: base.revision })).status;
    });
    expect(status).toBe(201);
    expect(await page.evaluate(calendars)).toHaveLength(seeded + 1);
  });

  test('the next test starts on the seeded workspace with empty local storage', async ({ page }) => {
    await resetWorkspace(page);
    expect(await page.evaluate(calendars)).toHaveLength(seeded);
    expect(await page.evaluate(() => localStorage.getItem('isolation-guard'))).toBeNull();
  });
});

test('the restored workspace equals a freshly seeded one', async ({ page, browser, browserName, baseURL }) => {
  test.skip(browserName === 'webkit', 'WebKit has no ephemeral context with OPFS to seed afresh');
  // Calendar revisions get random ids when seeded, so each id is replaced by the order it first appears in.
  const exported = (target: typeof page) => target.evaluate(async () =>
    (await window.__getApi!('workspace/export')).body as unknown as Record<string, unknown>,
  ).then(({ exported_at: _, ...rest }) => {
    const ids = new Map<string, string>();
    return JSON.parse(JSON.stringify(rest).replace(/\b[0-9a-f]{32}\b/g, id => ids.get(id) ?? ids.set(id, 'id-' + ids.size).get(id)!));
  });
  await resetWorkspace(page);
  const restored = await exported(page);

  const context = await browser.newContext({ baseURL });
  const fresh = await context.newPage();
  await resetWorkspace(fresh);
  const seeded = await exported(fresh);
  await context.close();

  expect(restored).toEqual(seeded);
});
