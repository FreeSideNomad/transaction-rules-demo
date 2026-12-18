import { expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await resetWorkspace(page);
});

// Its own journey (c): it makes bank_fixture revision 2 through the API, which would renumber the revisions the calendar publish journey checks.
test('a newer calendar revision is bound in the type\'s one edit draft on request, and binding an older one again asks before dropping the draft\'s edits', async ({ page }) => {
  // Merges the Calendars page's "Edit in a draft" journey and the ?bind= journey: both bind revisions of bank_fixture in Calendar mortgage's edit draft.
  // A second revision of the calendar that Calendar mortgage binds, made as someone else would.
  const created = await page.evaluate(async () => {
    const base = ((await window.__getApi!('calendar-revisions')).body as any[]).find(c => c.lineage === 'bank_fixture');
    const made = await window.__postApi!('calendar-revisions', { calendar: base.calendar, base_revision: base.revision });
    return { status: made.status, id: (made.body as any).revision as string };
  });
  expect(created.status).toBe(201);
  await page.goto('#/studio/calendars');
  await page.getByRole('link', { name: 'Bank fixture' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bank fixture · revision 2');

  // Declining the question opens the edit draft with revision 1 still bound.
  const asked: string[] = [];
  page.once('dialog', dialog => { asked.push(dialog.message()); void dialog.dismiss(); });
  await page.getByRole('button', { name: 'Edit in a draft of Calendar mortgage' }).click();
  await expect(page).toHaveURL(/drafts\/([0-9a-f]+)\/schedules/);
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain('revision 2');
  const first = page.url();
  const card = page.locator('[data-tour="calendar:bank_fixture"]');
  await expect(card).toContainText('Bound: revision 1');

  // The same draft opens again, and accepting the question binds revision 2.
  await page.goBack();
  page.once('dialog', dialog => { asked.push(dialog.message()); void dialog.accept(); });
  await page.getByRole('button', { name: 'Edit in a draft of Calendar mortgage' }).click();
  await expect(page).toHaveURL(first);
  await expect(card).toContainText('Bound: revision 2');
  expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('studio.drafts.v1')!)).length)).toBe(1);
  const revisionOne = await card.getByLabel('Revision of bank_fixture').locator('option', { hasText: 'Revision 1' }).getAttribute('value');

  // Edit a holiday, then ask to bind revision 1 again: declining keeps the edit, accepting drops it.
  await card.locator('[data-tour="calendar:bank_fixture:edit"]').click();
  await page.getByRole('dialog', { name: 'Holidays of bank_fixture' }).locator('[data-tour^="calendar:bank_fixture:day:"]').first().click();
  await expect(card).toContainText('edited in this draft');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('studio.drafts.v1')?.includes('calendar_edits":{"bank_fixture"'))).toBe(true);
  page.once('dialog', dialog => { asked.push(dialog.message()); void dialog.dismiss(); });
  await page.goto(`#/studio/account-types/calendar-mortgage-v1/edit?bind=${revisionOne}`);
  await page.getByRole('link', { name: /Schedules/ }).click();
  await expect(card).toContainText('Bound: revision 2');
  await expect(card).toContainText('edited in this draft');
  expect(asked).toHaveLength(3);
  page.once('dialog', dialog => { asked.push(dialog.message()); void dialog.accept(); });
  await page.goto(`#/studio/account-types/calendar-mortgage-v1/edit?bind=${revisionOne}`);
  await page.getByRole('link', { name: /Schedules/ }).click();
  await expect(card).toContainText('Bound: revision 1');
  await expect(card).not.toContainText('edited in this draft');
  expect(asked).toHaveLength(4);

  // ?bind= on a type with no draft makes its edit draft and binds the revision.
  await page.goto('#/studio/calendars');
  await page.evaluate(() => localStorage.removeItem('studio.drafts.v1'));
  await page.reload();
  expect(await page.evaluate(() => localStorage.getItem('studio.drafts.v1'))).toBeNull();
  await page.goto(`#/studio/account-types/calendar-mortgage-v1/edit?bind=${created.id}`);
  await expect(page).toHaveURL(/drafts\/[0-9a-f]+$/);
  await page.getByRole('link', { name: /Schedules/ }).click();
  await expect(card).toContainText('Bound: revision 2');
  expect(asked).toHaveLength(4);
});
