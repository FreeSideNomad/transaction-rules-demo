import { expect, test } from 'bun:test';
import { runTestResets } from '../../lib/test-reset';
import { registerDriver, setDriverWait, settled, studioDrivers } from './tour-drivers';

test('a driver call waits for its handler and resolves with its result', async () => {
  const call = studioDrivers.validate();
  setTimeout(() => registerDriver('validate', async () => 'valid'), 10);
  expect(await call).toBe('valid');
});
test('unregistering removes the handler', async () => {
  const off = registerDriver('openAccount', async () => {}); off();
  await expect(Promise.race([studioDrivers.openAccount(), new Promise(r => setTimeout(() => r('timeout'), 50))])).resolves.toBe('timeout');
});
test('a stale unregister does not remove a newer handler', async () => {
  const first = registerDriver('openSection', async () => {});
  const off = registerDriver('openSection', async () => { throw new Error('second'); });
  first();
  await expect(studioDrivers.openSection('rates')).rejects.toThrow('second');
  off();
});
test('settled resolves once the check passes', async () => {
  let ready = false; setTimeout(() => { ready = true; }, 20);
  await settled(() => ready, 1000);
});
test('settled rejects when the check never passes', async () => {
  await expect(settled(() => false, 40)).rejects.toThrow();
});
test('a driver with no handler rejects naming itself once the wait is over', async () => {
  setDriverWait(40);
  try { await expect(studioDrivers.toggleHoliday('a', '2027-01-01')).rejects.toThrow('toggleHoliday'); }
  finally { setDriverWait(10_000); }
});

// A driver call still waiting when a test ends must not run a handler a later test registers: it navigated a later
// revision page to Open account mid-test (CI runs 50045245287 and 50049322500).
test('a driver call left waiting by a reset never runs a handler registered after it', async () => {
  let ran = false;
  const left = studioDrivers.openAccount();
  runTestResets();
  registerDriver('openAccount', async () => { ran = true; });
  await expect(left).rejects.toThrow('openAccount');
  expect(ran).toBe(false);
});
