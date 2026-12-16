import { describe, expect, test } from 'bun:test';
import { hasSchedule, nextInstalment, openInstalments, type Scheduled } from './instalments';

const row = (date: string, amount: string, posted: boolean) => ({ date, amount, fixed: false, adjusted: false, posted });
const live = (rows: ReturnType<typeof row>[] | undefined): Scheduled => ({ mode: 'live', ...(rows ? { instalments: rows } : {}) });
const forecast = (rows: ReturnType<typeof row>[]): Scheduled => ({ mode: 'forecast', instalments: rows });

describe('instalments', () => {
  test('a live account leads with its next unposted instalment', () => {
    const view = live([row('2026-12-15', '10', true), row('2027-01-15', '11', false)]);
    expect(nextInstalment(view)?.date).toBe('2027-01-15');
    expect(openInstalments(view).map(r => r.date)).toEqual(['2027-01-15']);
  });
  test('a paid-off live loan has no next instalment', () => {
    expect(nextInstalment(live([row('2026-06-15', '10', true)]))).toBeUndefined();
  });
  test('trailing zero slots of a paid-off loan never lead, but can still be fixed', () => {
    // Deferred-interest financing keeps 0.00 slots to maturity once the promotion is paid off.
    const view = live([row('2026-06-02', '200', true), row('2026-12-02', '0.00', true), row('2027-01-04', '0.00', false)]);
    expect(nextInstalment(view)).toBeUndefined();
    expect(openInstalments(view).map(r => r.date)).toEqual(['2027-01-04']);
  });
  test('a forecast account leads with its first instalment', () => {
    expect(nextInstalment(forecast([row('2026-02-15', '9', false)]))?.amount).toBe('9');
  });
  test('only accounts with a schedule have one', () => {
    expect(hasSchedule(live(undefined))).toBe(false);
    expect(hasSchedule(live([row('2027-01-15', '11', false)]))).toBe(true);
  });
});
