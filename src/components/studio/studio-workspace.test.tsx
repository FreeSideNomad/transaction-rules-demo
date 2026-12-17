import { expect, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderStudio } from '../../test/render';
import { studioApi } from '../../test/studio-api';

test('a position that rules use cannot be deleted, and the menu says why', async () => {
  const user = userEvent.setup({ delay: null });
  renderStudio('#/studio/account-types/tiered-savings-v2/edit', studioApi());
  // The Properties table also has a row 1, so the menu is looked up inside Positions.
  const positions = await screen.findByRole('table', { name: 'Positions' });
  await user.click(within(positions).getByRole('button', { name: 'More for row 1' }));
  const remove = await screen.findByRole('menuitem', { name: /Delete/ });
  // Radix marks a disabled item aria-disabled, which is what Playwright's toBeDisabled reads too.
  expect(remove).toHaveAttribute('aria-disabled', 'true');
  expect(remove).toHaveTextContent('Used by');
});
