import { expect, resetWorkspace, test } from './fixtures';
import type { Page } from '@playwright/test';

const STEPS = 15;
/** "5 of 15" but not "15 of 15". */
const of = (step: number) => new RegExp(`(^|\\D)${step} of ${STEPS}`);

async function startTour(page: Page) {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Build a savings account' }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  await expect(card).toContainText(of(1));
  return card;
}

test('Simple Savings plays end to end with Next only', async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const card = await startTour(page);
  await expect(page).toHaveURL(/#\/studio\/drafts\//);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Simple Savings (tour 1)');
  for (let step = 1; step < STEPS; step++) {
    await expect(card).toContainText(of(step));
    await card.getByRole('button', { name: 'Next' }).click();
    await expect(card).toContainText(of(step + 1), { timeout: 60_000 });
  }
  // Month end has run: the interest was paid into the balance, and a fraction of a cent waits for next month.
  await expect(page).toHaveURL(/#\/accounts\/detail\//);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My savings');
  const balance = page.locator('[data-tour="position:balance"]').first();
  await expect(balance).toContainText('15,033.97');
  await expect(page.locator('[data-tour="position:accrued_interest"]').first()).toContainText(/0\.0026/);
  // Finish plays the withdrawal; the engine refuses it with the constraint, and that ends the tour.
  await card.getByRole('button', { name: 'Finish' }).click();
  await expect(card).toHaveCount(0, { timeout: 60_000 });
  // The refused withdrawal left the account as it was.
  await expect(balance).toContainText('15,033.97');
  await page.goto('#/studio/account-types');
  await expect(page.getByText('Simple Savings (tour 1)')).toBeVisible();
});

test('a build step typed by hand ticks and moves on', async ({ page }) => {
  const card = await startTour(page);
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText(of(2));
  const description = page.locator('[data-tour="studio:identity:description"]');
  await description.fill('A simple savings account that pays tiered interest at each month end.');
  // The field commits when it loses focus, as a visitor's Tab or click elsewhere does.
  await description.press('Tab');
  await expect(card).toContainText(of(3));
});

test('after publishing: Back stays shut, a reload mid-publish resumes, and only the refusal ends the tour', async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const card = await startTour(page);
  for (let step = 1; step < 13; step++) {
    await card.getByRole('button', { name: 'Next' }).click();
    await expect(card).toContainText(of(step + 1), { timeout: 60_000 });
  }
  // The open step: publishing removed the draft, so Back cannot return to it.
  await expect(page).toHaveURL(/#\/studio\/account-types\//);
  await expect(card.getByRole('button', { name: 'Back' })).toBeDisabled();
  // A reload after publishing but before the tour saw the revision: once on the revision view, once still on the draft's URL.
  const rewind = (hash?: string) => page.evaluate(hash => {
    const progress = JSON.parse(localStorage.getItem('tour')!);
    if (hash === 'draft') location.hash = '#/studio/drafts/' + encodeURIComponent(progress.draftId);
    delete progress.revision;
    localStorage.setItem('tour', JSON.stringify({ ...progress, step: 11 }));
  }, hash);
  const revisionUrl = page.url();
  await rewind();
  await page.reload();
  await expect(card).toContainText(of(13));
  await expect(page).toHaveURL(revisionUrl);
  await rewind('draft');
  await page.reload();
  await expect(card).toContainText(of(13));
  await expect(page).toHaveURL(revisionUrl.replace(/\?.*$/, ''));
  for (let step = 13; step < STEPS; step++) {
    await card.getByRole('button', { name: 'Next' }).click();
    await expect(card).toContainText(of(step + 1), { timeout: 60_000 });
  }
  // The Studio named the action action_<k>, so find it by its label. The dialog opens prefilled.
  const withdraw = page.getByRole('button', { name: 'Withdraw', exact: true });
  const dialog = page.locator('[data-tour="dialog"]');
  // A withdrawal the engine accepts is not the refusal the step shows: the step stays, and says the account differs.
  await withdraw.click();
  await dialog.locator('[name="amount"]').fill('1');
  await dialog.locator('[data-tour="dialog:apply"]').click();
  await expect(dialog).toHaveCount(0);
  await expect(card).toContainText('The account now differs from the tour.');
  await expect(card).toContainText(of(15));
  // The prefilled withdrawal: Preview is refused.
  await withdraw.click();
  await expect(dialog.locator('[name="amount"]')).toHaveValue('20000');
  await dialog.locator('[data-tour="dialog:preview"]').click();
  await expect(dialog.locator('[data-tour="dialog:error"]')).toContainText('Insufficient funds');
  // The refusal was the last step's goal, so the tour is over.
  await expect(card).toHaveCount(0);
});

test('Next puts featured positions back in order', async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const card = await startTour(page);
  for (let step = 1; step < 11; step++) {
    await card.getByRole('button', { name: 'Next' }).click();
    await expect(card).toContainText(of(step + 1), { timeout: 60_000 });
  }
  // The right positions in the wrong order.
  const featured = page.getByRole('group', { name: 'Featured positions' });
  await featured.getByRole('button', { name: /^Move Balance down/ }).click();
  await expect(featured.getByRole('listitem').first()).toContainText('Accrued interest');
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText(of(12), { timeout: 60_000 });
});

test('Next goes back to the tour draft before it plays, and never edits another page', async ({ page }) => {
  const card = await startTour(page);
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText(of(2));
  const draft = page.url();
  await page.goto('#/studio/account-types');
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText("Next went back to this tour's draft");
  await expect(page).toHaveURL(draft);
  await expect(card).toContainText(of(2));
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText(of(3), { timeout: 60_000 });
});

/** Plays steps by Next until the card shows `step`. */
async function playTo(card: import('@playwright/test').Locator, from: number, step: number) {
  for (let at = from; at < step; at++) {
    await card.getByRole('button', { name: 'Next' }).click();
    await expect(card).toContainText(of(at + 1), { timeout: 60_000 });
  }
}

test('a checkpoint waits while a rate typed in the Studio is not a number', async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const card = await startTour(page);
  await playTo(card, 1, 7);
  // The accrual checkpoint. A rate typed but not a number stays in the Rates section, unsaved: the saved draft still
  // has the last good rate, but Studio will not publish.
  await page.locator('[data-tour="studio:nav:rates"]').click();
  const rate = page.locator('[data-tour="rate:interest:tier:1:rate"]').locator('input').or(page.locator('input[data-tour="rate:interest:tier:1:rate"]')).first();
  await rate.fill('abc');
  await rate.press('Enter');
  await card.getByRole('button', { name: 'Next' }).click();
  // The play has added both pieces before the page is touched again: the check alone was already showing.
  await expect(card).toContainText('2 of 3 done', { timeout: 60_000 });
  await expect(card).toContainText('Draft is not valid yet', { timeout: 60_000 });
  await expect(card).toContainText(of(7));
  // Mending the rate lets the checkpoint pass.
  await page.locator('[data-tour="studio:nav:rates"]').click();
  await rate.fill('2.5');
  await rate.press('Enter');
  await expect(card).toContainText(of(8), { timeout: 60_000 });
});

test('the publish step holds through a slow publish, resumes after a commit the page missed, and an opening that differs waits', async ({ page }) => {
  test.setTimeout(400_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const card = await startTour(page);
  await playTo(card, 1, 12);
  const drafts = await page.evaluate(() => localStorage.getItem('studio.drafts.v1')!);
  const draftUrl = page.url();
  // A publish slower than the tour's 30 s wait: the request still runs, so Exit and Escape stay shut until it ends.
  await page.evaluate(() => {
    const w = window as unknown as { __studioPublishHold?: Promise<void>; __releasePublish?: () => void };
    w.__studioPublishHold = new Promise<void>(resolve => { w.__releasePublish = resolve; });
  });
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText('did not finish within 30 s', { timeout: 45_000 });
  await expect(card.getByRole('button', { name: 'Exit' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(card).toContainText(of(12));
  // Enter on the card is the Next button: it waits too, and the failure stays.
  await card.focus();
  await card.press('Enter');
  await page.waitForTimeout(1000);
  await expect(card).toContainText('did not finish within 30 s');
  await page.evaluate(() => {
    const w = window as unknown as { __studioPublishHold?: Promise<void>; __releasePublish?: () => void };
    delete w.__studioPublishHold;
    w.__releasePublish!();
  });
  await expect(card).toContainText(of(13), { timeout: 60_000 });
  await expect(card.getByRole('button', { name: 'Exit' })).toBeEnabled();
  // A reload after the engine committed the publish, before the page removed the draft: the draft is back, the
  // progress is on Publish, and the page shows the draft. The tour finds the revision and moves on.
  await page.evaluate(([drafts, draftUrl]) => {
    localStorage.setItem('studio.drafts.v1', drafts);
    const progress = JSON.parse(localStorage.getItem('tour')!);
    delete progress.revision;
    localStorage.setItem('tour', JSON.stringify({ ...progress, step: 11 }));
    location.href = draftUrl;
  }, [drafts, draftUrl]);
  await page.reload();
  await expect(card).toContainText(of(13), { timeout: 30_000 });
  await expect(page).toHaveURL(/#\/studio\/account-types\//);
  const draftId = await page.evaluate(() => JSON.parse(localStorage.getItem('tour')!).draftId as string);
  await expect.poll(() => page.evaluate(id => localStorage.getItem('studio.drafts.v1')?.includes(id) ?? false, draftId)).toBe(false);
  // Opened by hand with another deposit: the notice shows on the open step, and Continue anyway goes to the next one.
  await page.locator('[data-tour="studio:open-account"]').click();
  await page.locator('[name="label"]').fill('My savings');
  await page.locator('[name="opened_on"]').fill('2026-12-01');
  const mode = page.locator('select[name="mode"]');
  if (await mode.count()) await mode.selectOption('live');
  await page.locator('[name="value:initial_deposit"]').fill('1000');
  await page.locator('[data-tour="opening:review"]').click();
  await page.locator('[data-tour="opening:confirm"]').click();
  await page.locator('[data-tour="dialog:apply"]').click();
  await expect(page).toHaveURL(/#\/accounts\/detail\//);
  await expect(card).toContainText('The account now differs from the tour.');
  await expect(card).toContainText(of(13));
  // Next does not open a second account, not even by Enter on the card, and a reload keeps the notice.
  await expect(card.getByRole('button', { name: 'Next' })).toBeDisabled();
  await card.focus();
  await card.press('Enter');
  await page.waitForTimeout(1000);
  await expect(card).not.toContainText('Next went back');
  await expect(page).toHaveURL(/#\/accounts\/detail\//);
  await page.reload();
  await expect(card).toContainText('The account now differs from the tour.');
  await expect(card).toContainText(of(13));
  await card.getByRole('button', { name: 'Continue anyway' }).click();
  await expect(card).toContainText(of(14));
});

test('a published product that is gone offers a reset', async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const card = await startTour(page);
  await playTo(card, 1, 13);
  expect(await page.evaluate(() => window.__resetWorkspace!())).toBe(204);
  await page.reload();
  await expect(card).toContainText("This tour's published product is gone.");
  await expect(card.getByRole('button', { name: 'Next' })).toBeDisabled();
  // Enter on the card is the Next button: it plays nothing either, so Reset stays open.
  await card.focus();
  await card.press('Enter');
  await page.waitForTimeout(1000);
  await expect(card.getByRole('button', { name: 'Reset scenario' })).toBeEnabled({ timeout: 1000 });
});

test('typing by hand keeps focus in the next field when the step moves on', async ({ page }) => {
  const card = await startTour(page);
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText(of(2));
  const description = page.locator('[data-tour="studio:identity:description"]');
  await description.fill('A simple savings account that pays tiered interest at each month end.');
  // Tab commits the description and moves on to Version; the step ticks and moves on without taking focus from there.
  await description.press('Tab');
  await expect(card).toContainText(of(3));
  await page.waitForTimeout(500);
  await expect(page.getByRole('textbox', { name: 'Version', exact: true })).toBeFocused();
});

test('an action row begun by hand is finished by Next, not added again', async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const card = await startTour(page);
  await playTo(card, 1, 11);
  await page.locator('[data-tour="studio:nav:screen"]').click();
  // The tour card can cover the button at this width: the keyboard reaches it either way.
  const add = page.locator('[data-tour="screen-actions:add"]');
  await add.focus();
  await add.press('Enter');
  const kinds = page.locator('[data-tour^="screen-action:action_"][data-tour$=":kind"]');
  await expect(kinds).toHaveCount(1);
  // The visitor began the deposit: a post action labelled Deposit, its transaction type not chosen yet.
  await kinds.selectOption('post');
  const label = page.locator('input[data-tour^="screen-action:action_"][data-tour$=":label"]');
  await label.fill('Deposit');
  await label.press('Tab');
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText(of(12), { timeout: 60_000 });
  // Deposit, Withdraw and Run day ends: the row begun by hand became the deposit.
  await page.locator('[data-tour="studio:nav:screen"]').click();
  await expect(kinds).toHaveCount(3);
});

test('the open step stops when the page goes to another product\'s opening form', async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const card = await startTour(page);
  await playTo(card, 1, 13);
  // The open step types at a visitor's pace; meanwhile the visitor goes to another product's opening form.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(page).toHaveURL(/#\/accounts\/new\//);
  await page.evaluate(() => { location.hash = '#/accounts/new/tiered-savings-v2'; });
  await expect(card).toContainText('the page moved elsewhere', { timeout: 30_000 });
  await expect(card).toContainText(of(13));
  await expect(page).toHaveURL(/#\/accounts\/new\/tiered-savings-v2/);
});

test('a checkpoint keeps waiting away from the Studio while a typed rate is not a number', async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const card = await startTour(page);
  await playTo(card, 1, 7);
  await page.locator('[data-tour="studio:nav:rates"]').click();
  const rate = page.locator('[data-tour="rate:interest:tier:1:rate"]').locator('input').or(page.locator('input[data-tour="rate:interest:tier:1:rate"]')).first();
  await rate.fill('abc');
  await rate.press('Enter');
  await card.getByRole('button', { name: 'Next' }).click();
  // The play has added both pieces before the page is touched again: the check alone was already showing.
  await expect(card).toContainText('2 of 3 done', { timeout: 60_000 });
  await expect(card).toContainText('Draft is not valid yet', { timeout: 60_000 });
  // Away from the Studio no workspace reports the typed rate: the draft itself keeps it, unapplied.
  await page.goto('#/accounts');
  await page.waitForTimeout(3000);
  await expect(card).toContainText('Draft is not valid yet');
  await expect(card).toContainText(of(7));
});

test('a reload with a draft changed since its publish stays on Publish and keeps the draft', async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const card = await startTour(page);
  await playTo(card, 1, 12);
  const drafts = await page.evaluate(() => localStorage.getItem('studio.drafts.v1')!);
  const draftUrl = page.url();
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText(of(13), { timeout: 60_000 });
  // The draft comes back from before the publish, with a setting the published revision does not hold.
  await page.evaluate(([drafts, draftUrl]) => {
    const stored = JSON.parse(drafts) as Record<string, { configuration: Record<string, unknown> }>;
    for (const draft of Object.values(stored)) draft.configuration.max_back_value_days = 77;
    localStorage.setItem('studio.drafts.v1', JSON.stringify(stored));
    const progress = JSON.parse(localStorage.getItem('tour')!);
    delete progress.revision;
    localStorage.setItem('tour', JSON.stringify({ ...progress, step: 11 }));
    location.href = draftUrl;
  }, [drafts, draftUrl]);
  await page.reload();
  await expect(card).toContainText(of(12));
  await page.waitForTimeout(3000);
  await expect(card).toContainText(of(12));
  const draftId = await page.evaluate(() => JSON.parse(localStorage.getItem('tour')!).draftId as string);
  expect(await page.evaluate(id => localStorage.getItem('studio.drafts.v1')?.includes(id) ?? false, draftId)).toBe(true);
});

test('a checkpoint waits while the Studio refuses the draft\'s name', async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const card = await startTour(page);
  await playTo(card, 1, 7);
  // A name a published Account Type already has: the saved draft describes, but Studio will not publish it.
  await page.locator('[data-tour="studio:nav:overview"]').click();
  const name = page.getByRole('textbox', { name: 'Name', exact: true });
  await name.fill('tiered_savings');
  await name.press('Tab');
  await card.getByRole('button', { name: 'Next' }).click();
  // The play has added both pieces before the page is touched again: the check alone was already showing.
  await expect(card).toContainText('2 of 3 done', { timeout: 60_000 });
  await expect(card).toContainText('Draft is not valid yet', { timeout: 60_000 });
  await page.waitForTimeout(3000);
  await expect(card).toContainText(of(7));
});
