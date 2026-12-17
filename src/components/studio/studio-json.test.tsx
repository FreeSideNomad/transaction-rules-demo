import { expect, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderStudio } from '../../test/render';
import { fill } from '../../test/fill';
import { studioApi } from '../../test/studio-api';

const configRegion = () => screen.findByRole('region', { name: 'Configuration JSON' });

test('JSON is read-only until advanced editing is switched on, and bad text cannot be applied', async () => {
  const user = userEvent.setup({ delay: null });
  renderStudio('#/studio/account-types/tiered-savings-v2/edit', studioApi());
  await user.click(await screen.findByRole('link', { name: /^JSON/ }));
  const config = within(await configRegion());
  await screen.findByRole('button', { name: 'Publish…' });
  // The bar redraws as the check settles, so the button is looked up each time.
  const publish = () => screen.getByRole('button', { name: 'Publish…' });
  expect(config.queryByRole('textbox')).not.toBeInTheDocument();
  expect(await configRegion()).toHaveTextContent('"tiered_savings"');
  // The baseline: the draft is valid and Publish is ready before any JSON is typed.
  await user.click(screen.getByRole('button', { name: 'Validate' }));
  await screen.findByText('Valid');
  expect(publish()).toBeEnabled();
  await user.click(config.getByRole('button', { name: 'Edit JSON (advanced)' }));
  fill(config.getByRole('textbox', { name: 'Configuration JSON text' }), '{ not json');
  expect(config.getByRole('button', { name: 'Apply' })).toBeDisabled();
  expect(config.getByRole('alert')).toBeVisible();
  // Unapplied text holds Publish back.
  expect(publish()).toBeDisabled();
  expect(publish()).toHaveAttribute('title', expect.stringMatching(/Finish the entries marked as problems/));
  await user.click(config.getByRole('button', { name: 'Revert' }));
  expect(config.queryByRole('textbox')).not.toBeInTheDocument();
  expect(publish()).toBeEnabled();
});

test('a presentation the sections could not show is refused', async () => {
  const user = userEvent.setup({ delay: null });
  renderStudio('#/studio/account-types/tiered-savings-v2/edit', studioApi());
  await user.click(await screen.findByRole('link', { name: /^JSON/ }));
  const presentation = within(await screen.findByRole('region', { name: 'Presentation JSON' }));
  await user.click(presentation.getByRole('button', { name: 'Edit JSON (advanced)' }));
  const text = presentation.getByRole('textbox', { name: 'Presentation JSON text' });
  fill(text, '{"presentation_version":1,"opening":{"fields":[null]}}');
  expect(presentation.getByRole('alert')).toHaveTextContent('opening.fields: entry 1 must be an object');
  expect(presentation.getByRole('button', { name: 'Apply' })).toBeDisabled();
  // Text the heading would render is checked too, so the editor stays usable.
  fill(text, '{"presentation_version":1,"account_type":{"label":{}}}');
  expect(presentation.getByRole('alert')).toHaveTextContent('account_type.label must be text');
  expect(presentation.getByRole('button', { name: 'Apply' })).toBeDisabled();
  expect(screen.getByRole('heading', { level: 1 })).toBeVisible();
});

test('the read-only revision view shows JSON without an Edit button', async () => {
  renderStudio('#/studio/account-types/tiered-savings-v2?section=json', studioApi());
  expect(await configRegion()).toHaveTextContent('"tiered_savings"');
  expect(await screen.findByRole('region', { name: 'Presentation JSON' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Edit JSON (advanced)' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument();
});

test('a revision shows its calendars in the configuration JSON', async () => {
  renderStudio('#/studio/account-types/calendar-mortgage-v1?section=json', studioApi());
  await waitFor(() => expect(screen.getByRole('region', { name: 'Configuration JSON' })).toHaveTextContent('"calendars"'));
});
