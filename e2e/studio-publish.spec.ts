import { expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await resetWorkspace(page);
});

const readType = (page: import('@playwright/test').Page, revision: string) =>
  page.evaluate(async revision => ((await window.__getApi!('account-type-revisions/' + revision)).body as any).configuration, revision);

test('publishing an edit lands on the new revision and removes the draft', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  const label = page.getByRole('table', { name: 'Positions' }).getByLabel('Label of balance');
  await label.fill('Main balance'); await label.press('Enter');
  await page.locator('[data-tour="studio:publish"]').click();
  const dialog = page.getByRole('dialog', { name: /Publish revision 2 of Tiered savings/ });
  await expect(dialog.getByLabel('Note')).not.toHaveValue('');
  await dialog.locator('[data-tour="studio:publish-confirm"]').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tiered savings');
  await expect(page.getByText('Revision 2', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/published=1/);
  await expect(page.getByRole('status').filter({ hasText: 'Published' })).toBeVisible();
  await expect(page.locator('[data-tour="studio:open-account"]')).toBeVisible();
  await page.goto('#/studio/account-types');
  await expect(page.getByRole('region', { name: 'Drafts in this browser' })).toHaveCount(0);
});

test('the revision view keeps working with both published and section in the address', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2?section=rates&published=1');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tiered savings');
  await expect(page.getByRole('status').filter({ hasText: 'Published' })).toBeVisible();
  await expect(page.locator('[data-tour="studio:nav:rates"]')).toHaveAttribute('aria-current', 'page');
});

test('a stale base keeps the draft and offers rebasing', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  await expect(page.getByText('Draft of revision 1')).toBeVisible();
  const configuration = await readType(page, 'fixed-mortgage-v1');
  const other = await page.evaluate(body => window.__postApi!('account-type-revisions', body), { configuration, base_revision: 'fixed-mortgage-v1' });
  expect(other.status).toBe(201);
  await page.locator('[data-tour="studio:publish"]').click();
  await page.locator('[data-tour="studio:publish-confirm"]').click();
  await expect(page.getByRole('dialog')).toContainText('Revision 2 is now the latest');
  await page.getByRole('button', { name: 'Rebase draft on revision 2' }).click();
  await expect(page.getByText('Draft of revision 2')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a draft whose base was removed can be kept as a new Account Type', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await expect(page).toHaveURL(/drafts\//);
  await page.evaluate(() => {
    const drafts = JSON.parse(localStorage.getItem('studio.drafts.v1')!);
    for (const draft of Object.values<any>(drafts)) draft.base_revision = 'gone-revision';
    localStorage.setItem('studio.drafts.v1', JSON.stringify(drafts));
  });
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('The revision this draft started from no longer exists');
  await expect(page.locator('[data-tour="studio:publish"]')).toBeDisabled();
  await page.getByRole('button', { name: 'Keep as a new Account Type' }).click();
  const dialog = page.getByRole('dialog', { name: /Name the new Account Type/ });
  // The old name is a published lineage, so it is refused.
  await dialog.getByLabel('Name').fill('tiered_savings');
  await dialog.getByRole('button', { name: 'Keep' }).click();
  await expect(dialog.getByRole('alert')).toContainText('already exists');
  await dialog.getByLabel('Name').fill('kept_saver');
  await dialog.getByRole('button', { name: 'Keep' }).click();
  await expect(page.getByText('New Account Type', { exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('Publish waits while the draft has problems and says why', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  const publish = page.locator('[data-tour="studio:publish"]');
  await expect(publish).toBeEnabled();
  await page.getByRole('link', { name: /Transactions & rules/ }).click();
  await page.locator('[data-tour="rule:interest"]').click();
  const amount = page.locator('[data-tour="rule:interest:amount"]');
  await amount.getByRole('button', { name: 'Show as text' }).click();
  await amount.getByRole('textbox').fill('account.nothing * 2');
  await amount.getByRole('textbox').press('Enter');
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(publish).toBeDisabled();
  await expect(publish).toHaveAttribute('title', /Fix the problems/);
  // A disabled button takes no focus: the reason is in the page too, and names the button.
  await expect(page.locator('.studio-publish-reason')).toHaveText(/Fix the problems/);
  await expect(publish).toHaveAccessibleDescription(/Fix the problems/);
});

test('a calendar changed elsewhere stops publishing and can be reloaded from its latest revision', async ({ page }) => {
  await page.goto('#/studio/account-types/calendar-mortgage-v1/edit');
  await expect(page).toHaveURL(/drafts\/[0-9a-f]+$/);
  await page.getByRole('link', { name: /Schedules/ }).click();
  const name = (await page.locator('[data-tour^="calendar:"]').first().getAttribute('data-tour'))!.split(':')[1];
  await page.locator(`[data-tour="calendar:${name}:edit"]`).click();
  const day = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 15);
  while (day.getDay() === 0 || day.getDay() === 6) day.setDate(day.getDate() + 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
  await page.getByLabel('Month').selectOption(date.slice(0, 7));
  await page.locator(`[data-tour="calendar:${name}:day:${date}"]`).click();
  await expect(page.locator(`[data-tour="calendar:${name}"]`)).toContainText('edited in this draft');
  // Someone else publishes the same calendar first.
  const calendars = await page.evaluate(async () => (await window.__getApi!('calendar-revisions')).body as any[]);
  const base = calendars.find(c => c.lineage === name);
  const other = await page.evaluate(body => window.__postApi!('calendar-revisions', body), { calendar: base.calendar, base_revision: base.revision });
  expect(other.status).toBe(201);
  await page.locator('[data-tour="studio:publish"]').click();
  await page.locator('[data-tour="studio:publish-confirm"]').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(`${name} changed since you started`);
  page.once('dialog', confirm => void confirm.accept());
  await dialog.getByRole('button', { name: `Reload ${name} from its latest revision` }).click();
  await expect(dialog.getByRole('button', { name: `Reload ${name} from its latest revision` })).toHaveCount(0);
  await expect(page.locator('[data-tour="studio:publish-confirm"]')).toBeVisible();
  await page.locator('[data-tour="studio:publish-confirm"]').click();
  await expect(page.getByRole('status').filter({ hasText: 'Published' })).toBeVisible();
});

test('Keep refuses a name that only another draft uses', async ({ page }) => {
  await page.goto('#/studio/account-types/new');
  await expect(page).toHaveURL(/drafts\//);
  await page.evaluate(() => {
    const drafts = JSON.parse(localStorage.getItem('studio.drafts.v1')!);
    for (const draft of Object.values<any>(drafts)) draft.configuration.name = 'only_in_a_draft';
    localStorage.setItem('studio.drafts.v1', JSON.stringify(drafts));
  });
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await expect(page.getByText('Draft of revision 1')).toBeVisible();
  await page.evaluate(() => {
    const drafts = JSON.parse(localStorage.getItem('studio.drafts.v1')!);
    for (const draft of Object.values<any>(drafts)) if (draft.origin === 'edit') draft.base_revision = 'gone-revision';
    localStorage.setItem('studio.drafts.v1', JSON.stringify(drafts));
  });
  await page.reload();
  await page.getByRole('button', { name: 'Keep as a new Account Type' }).click();
  const dialog = page.getByRole('dialog', { name: /Name the new Account Type/ });
  await dialog.getByLabel('Name').fill('only_in_a_draft');
  await dialog.getByRole('button', { name: 'Keep' }).click();
  await expect(dialog.getByRole('alert')).toContainText('already exists');
});

test('a new draft named like a published type cannot be published', async ({ page }) => {
  await page.goto('#/studio/account-types/new');
  await expect(page).toHaveURL(/drafts\//);
  const name = page.getByLabel('Name', { exact: true });
  await name.fill('tiered_savings');
  await name.blur();
  await expect(page.getByText('An Account Type called tiered_savings already exists.')).toBeVisible();
  await expect(page.locator('[data-tour="studio:publish"]')).toBeDisabled();
  await expect(page.locator('[data-tour="studio:nav:overview"]')).toContainText('problem');
  await name.fill('a_brand_new_one');
  await name.blur();
  await expect(page.getByText('already exists')).toHaveCount(0);
});

/** Makes the next publish wait until `release()` runs in the page, so a test can act while it is in flight. */
const holdPublish = (page: import('@playwright/test').Page) => page.evaluate(() => {
  window.__studioPublishHold = new Promise<void>(resolve => { (window as any).__releasePublish = resolve; });
});
const releasePublish = (page: import('@playwright/test').Page) => page.evaluate(() => (window as any).__releasePublish());
const storedDraft = (page: import('@playwright/test').Page) => page.evaluate(() => localStorage.getItem('studio.drafts.v1'));

test('a draft being published is locked, also when reopened, and the page moves on when it finishes', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await expect(page).toHaveURL(/drafts\/[0-9a-f]+$/);
  const draftHash = new URL(page.url()).hash;
  const label = page.getByRole('table', { name: 'Positions' }).getByLabel('Label of balance');
  await label.fill('Locked balance'); await label.press('Enter');
  await holdPublish(page);
  await page.locator('[data-tour="studio:publish"]').click();
  await page.getByRole('dialog').locator('[data-tour="studio:publish-confirm"]').click();
  // Leave while the publish runs, then reopen the same draft.
  await page.evaluate(() => { location.hash = '#/studio/account-types'; });
  await expect(page.getByRole('heading', { name: 'Account types' }).first()).toBeVisible();
  await page.evaluate(hash => { location.hash = hash; }, draftHash);
  await expect(page.getByRole('status').filter({ hasText: 'Publishing…' })).toBeVisible();
  await expect(page.locator('[data-tour="studio:publish"]')).toBeDisabled();
  await expect(page.locator('[data-tour="studio:discard"]')).toBeDisabled();
  await expect(page.getByRole('table', { name: 'Positions' }).getByLabel('Label of balance')).toHaveCount(0);
  await releasePublish(page);
  // The outcome: the draft is removed and the reopened workspace is taken to the new revision.
  await expect(page).toHaveURL(/published=1/);
  await page.goto('#/studio/account-types');
  await expect(page.getByRole('region', { name: 'Drafts in this browser' })).toHaveCount(0);
});

test('nothing changes a draft being published, whatever asks: a tour driver is refused', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await page.getByRole('navigation', { name: 'Draft sections' }).getByRole('link', { name: /Rates/ }).click();
  await expect(page.locator('[data-tour="studio:draft-state"]')).toBeVisible();
  await holdPublish(page);
  await page.locator('[data-tour="studio:publish"]').click();
  await page.getByRole('dialog').locator('[data-tour="studio:publish-confirm"]').click();
  await expect(page.getByRole('status').filter({ hasText: 'Publishing…' })).toBeVisible();
  const before = await storedDraft(page);
  // A driver goes through the same setters as the controls; it is refused and the stored draft stays as it was.
  await page.evaluate(() => window.__studioDriverWait!(500));
  const driven = await page.evaluate(() => window.__studioDrivers!.setRateTier('interest', '2026-01-01', 1, 'rate', '9.99').then(() => 'done', () => 'refused'));
  expect(driven).toBe('refused');
  await page.waitForTimeout(800);
  expect(await storedDraft(page)).toBe(before);
  await releasePublish(page);
  await expect(page).toHaveURL(/published=1/);
});

test('a calendar cannot be bound into a draft that is being published', async ({ page }) => {
  const made = await page.evaluate(async () => {
    const base = ((await window.__getApi!('calendar-revisions')).body as any[]).find(c => c.lineage === 'bank_fixture');
    return (await window.__postApi!('calendar-revisions', { calendar: base.calendar, base_revision: base.revision })).status;
  });
  expect(made).toBe(201);
  await page.goto('#/studio/account-types/calendar-mortgage-v1/edit');
  await expect(page.locator('[data-tour="studio:draft-state"]')).toBeVisible();
  await expect(page.locator('[data-tour="studio:publish"]')).toBeEnabled();
  await holdPublish(page);
  await page.locator('[data-tour="studio:publish"]').click();
  await page.getByRole('dialog').locator('[data-tour="studio:publish-confirm"]').click();
  await expect(page.getByRole('status').filter({ hasText: 'Publishing…' })).toBeVisible();
  const before = await storedDraft(page);
  page.on('dialog', dialog => void dialog.accept());
  await page.evaluate(() => { location.hash = '#/studio/calendars'; });
  await page.getByRole('link', { name: 'Bank fixture' }).click();
  await page.getByRole('button', { name: 'Edit in a draft of Calendar mortgage' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'is being published' })).toBeVisible();
  expect(await storedDraft(page)).toBe(before);
  await releasePublish(page);
});

test('a failed publish shows the draft the outcome left, without the calendar edit that was published', async ({ page }) => {
  await page.goto('#/studio/account-types/calendar-mortgage-v1/edit');
  await page.getByRole('navigation', { name: 'Draft sections' }).getByRole('link', { name: /Schedules/ }).click();
  const card = page.locator('[data-tour^="calendar:"]').first();
  const calendar = (await card.getAttribute('data-tour'))!.split(':')[1];
  await page.locator(`[data-tour="calendar:${calendar}:edit"]`).click();
  await page.getByLabel('Month').selectOption({ index: 12 });
  await page.locator(`[data-tour^="calendar:${calendar}:day:"]`).nth(10).click();
  await expect(page.locator(`[data-tour="calendar:${calendar}"]`)).toContainText('edited in this draft');
  await expect(page.locator('[data-tour="studio:publish"]')).toBeEnabled();
  // Another revision is published first, so this publish publishes the calendar and then conflicts on the type.
  const configuration = await readType(page, 'calendar-mortgage-v1');
  expect((await page.evaluate(body => window.__postApi!('account-type-revisions', body), { configuration, base_revision: 'calendar-mortgage-v1' })).status).toBe(201);
  await holdPublish(page);
  await page.locator('[data-tour="studio:publish"]').click();
  await page.getByRole('dialog').locator('[data-tour="studio:publish-confirm"]').click();
  await releasePublish(page);
  await expect(page.getByRole('dialog')).toContainText('is now the latest');
  await page.keyboard.press('Escape');
  // The calendar revision exists and is bound; the workspace shows that, not the edit it started with.
  await expect(page.locator(`[data-tour="calendar:${calendar}"]`)).not.toContainText('edited in this draft');
});

test('a change that cannot be saved because the draft is gone is reported', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await expect(page.locator('[data-tour="studio:draft-state"]')).toBeVisible();
  // Another tab removes the draft.
  await page.evaluate(() => localStorage.setItem('studio.drafts.v1', '{}'));
  const label = page.getByRole('table', { name: 'Positions' }).getByLabel('Label of balance');
  await label.fill('Orphan'); await label.press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: 'published or removed in another tab' })).toBeVisible();
});
