import { expect, setSystemTime, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderStudio } from '../../test/render';
import { studioApi } from '../../test/studio-api';

type Stored = { updated_at: string; last_validation?: unknown };
const stored = () => Object.values(JSON.parse(localStorage.getItem('studio.drafts.v1') ?? '{}')) as Stored[];

test('drafts are listed above the published types', async () => {
  renderStudio('#/studio/account-types/tiered-savings-v2/edit', studioApi());
  await waitFor(() => expect(window.location.hash).toMatch(/^#\/studio\/drafts\//));
  await screen.findByRole('region', { name: 'Draft actions' });
  window.location.hash = '#/studio/account-types';
  const drafts = await screen.findByRole('region', { name: 'Drafts in this browser' });
  expect(within(drafts).getByRole('link', { name: /Tiered savings/ })).toBeVisible();
  const row = await screen.findByRole('row', { name: /Tiered savings/ });
  expect(within(row).getByRole('link', { name: 'Continue draft' })).toBeVisible();
});

test('with no drafts the drafts region is absent', async () => {
  renderStudio('#/studio/account-types', studioApi());
  expect(await screen.findByRole('row', { name: /Tiered savings/ })).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Drafts in this browser' })).not.toBeInTheDocument();
});

test('New Account Type opens a blank draft', async () => {
  const user = userEvent.setup({ delay: null });
  renderStudio('#/studio/account-types', studioApi());
  await user.click(await screen.findByRole('link', { name: 'New Account Type' }));
  expect(await screen.findByRole('heading', { level: 1, name: 'New Account Type' })).toBeVisible();
  expect(window.location.hash).toMatch(/^#\/studio\/drafts\/[0-9a-f]+$/);
});

test('recording a validation is not an edit', async () => {
  const user = userEvent.setup({ delay: null });
  renderStudio('#/studio/account-types/tiered-savings-v2/edit', studioApi());
  await waitFor(() => expect(window.location.hash).toMatch(/^#\/studio\/drafts\//));
  const bar = within(await screen.findByRole('region', { name: 'Draft actions' }));
  await waitFor(() => expect(stored()).toHaveLength(1));
  await waitFor(() => expect(screen.getByRole('region', { name: 'Draft actions' })).toHaveTextContent('Saved'));
  const before = stored()[0].updated_at;
  // The clock must move on, or an edit would stamp the same time (setup.ts puts the real one back).
  setSystemTime(new Date(Date.now() + 60_000));
  await user.click(bar.getByRole('button', { name: 'Validate' }));
  await waitFor(() => expect(stored()[0].last_validation).toBeTruthy());
  expect(await screen.findByTestId('studio:draft-state')).toHaveTextContent('Valid');
  expect(screen.getByRole('region', { name: 'Draft actions' })).toHaveTextContent('Saved');
  expect(screen.getByRole('region', { name: 'Draft actions' })).not.toHaveTextContent('Saving');
  expect(stored()[0].updated_at).toBe(before);
  window.location.hash = '#/studio/account-types';
  await screen.findByRole('region', { name: 'Drafts in this browser' });
  expect(stored()[0].updated_at).toBe(before);
});
