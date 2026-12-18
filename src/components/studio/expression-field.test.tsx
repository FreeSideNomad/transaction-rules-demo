import { expect, test } from 'bun:test';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AccountApi, Diagnostic } from '../../account-api';
import type { Configuration } from '../../lib/configuration-doc';
import tieredSavings from '../../test/fixtures/account-type-tiered-savings-v2.json';
import { DiagnosticsProvider } from './diagnostics-context';
import { ExpressionField, ExpressionSummary } from './expression-field';

const configuration = tieredSavings.configuration as unknown as Configuration;
const POINTER = '/configuration/schedule_types/0/interval_expression';
const MESSAGE = 'Syntax error: unexpected end of input.';

test('an expression the engine refuses shows the error once, not once from its own check and once from the draft', async () => {
  const user = userEvent.setup({ delay: null });
  const api = { validateExpression: async () => ({ valid: false, diagnostics: [{ message: MESSAGE }] }) } as unknown as AccountApi;
  const diagnostics = [{ path: POINTER, message: MESSAGE, severity: 'error' }] as unknown as Diagnostic[];
  const field = (list: Diagnostic[]) => <DiagnosticsProvider diagnostics={list}>
    <ExpressionField label="Every" value="1 +" place="schedule_interval" pointer={POINTER} configuration={configuration} api={api} onCommit={() => undefined} />
  </DiagnosticsProvider>;
  const view = render(field([]));
  await user.click(screen.getByRole('button', { name: 'Show as text' }));
  await user.type(screen.getByLabelText('Every'), ' {Enter}');
  // Its own check answers first.
  await waitFor(() => expect(screen.getAllByText(MESSAGE)).toHaveLength(1));
  // Then the draft's diagnostics arrive with the same problem at the same field.
  view.rerender(field(diagnostics));
  await waitFor(() => expect(screen.getByLabelText('Every').getAttribute('aria-invalid')).toBe('true'));
  expect(screen.getAllByText(MESSAGE)).toHaveLength(1);
  const described = screen.getByLabelText('Every').getAttribute('aria-describedby')!;
  expect(document.getElementById(described)).toHaveTextContent(MESSAGE);
});

test('a summary shows the formula as chips with no editing buttons', () => {
  render(<ExpressionSummary label="Every of daily" value="account.balance * 2" configuration={configuration} pointer={POINTER} />);
  const group = screen.getByRole('group', { name: 'Every of daily' });
  expect(group).toHaveTextContent('* 2');
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
});
