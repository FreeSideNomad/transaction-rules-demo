import { expect, test } from 'bun:test';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderStudio } from '../../test/render';
import { pending } from '../../test/fake-api';
import { fill } from '../../test/fill';
import { studioApi } from '../../test/studio-api';

test('a new draft named like a published type cannot be published', async () => {
  const user = userEvent.setup({ delay: null });
  // A new draft is not a seeded configuration: its validation (800 ms after the last change) never answers here.
  renderStudio('#/studio/account-types/new', studioApi({ 'POST /account-type-validations': () => pending() }));
  const name = await screen.findByLabelText('Name', { exact: true });
  expect(window.location.hash).toMatch(/^#\/studio\/drafts\/[0-9a-f]+$/);
  await user.click(name);
  fill(name, 'tiered_savings');
  await user.tab();
  expect(await screen.findByText('An Account Type called tiered_savings already exists.')).toBeVisible();
  // Publish waits for the name, not only for the validation that never answers here.
  expect(screen.getByTestId('studio:publish')).toBeDisabled();
  expect(screen.getByTestId('studio:publish').getAttribute('title')).toBe('Finish the entries marked as problems before publishing.');
  expect(screen.getByTestId('studio:nav:overview')).toHaveTextContent('problem');
  await user.click(name);
  fill(name, 'a_brand_new_one');
  await user.tab();
  expect(screen.queryByText(/already exists/)).not.toBeInTheDocument();
  expect(screen.getByTestId('studio:publish').getAttribute('title')).toBe('Checking the draft…');
});
