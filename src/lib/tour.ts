import type { AccountResource, TourStep } from '../account-api';
import { configuredAccountPath } from '../components/account-paths';

export const TOUR_KEY = 'tour';
export type TourProgress = { tourId: string; accountId: string; step: number };

export const screenPath = (accountId: string, step: TourStep) =>
  configuredAccountPath(accountId) + (step.screen === 'history' ? '' : '/' + step.screen)
  + (step.with ? '?with=' + encodeURIComponent(step.with) : '');

export const isPreviewOnly = (step: TourStep) => step.action?.kind === 'forecast';

/** A step finishes when its action is applied to the account. A preview-only step never does: it runs on a copy, so a write is someone else's. */
export const completesOnApply = (step: TourStep) => step.action !== undefined && !isPreviewOnly(step);

export function fillText(step: TourStep): string {
  const values = step.values ?? {};
  return step.text.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);
}

const normal = (text: string) => {
  const [whole, fraction = ''] = text.split('.');
  const trimmed = fraction.replace(/0+$/, '');
  return trimmed ? whole + '.' + trimmed : whole;
};

export function meetsExpectation(step: TourStep, before: AccountResource, after: AccountResource): boolean {
  const expect = step.expect;
  if (!expect) return true;
  const positions = after.snapshot.positions;
  for (const [name, value] of Object.entries(expect.positions ?? {})) {
    const found = positions.find(position => position.name === name);
    if (!found || normal(found.amount) !== normal(value)) return false;
  }
  const rowsOf = (account: AccountResource) => account.snapshot.mode === 'live' ? account.snapshot.postings : [];
  const added = rowsOf(after).slice(rowsOf(before).length);
  for (const [name, count] of Object.entries(expect.new_postings ?? {})) {
    const actual = added.filter(row => name === 'adjustment' ? row.adjustment : row.type === name).length;
    if (actual !== count) return false;
  }
  const scheduled = 'instalments' in after.snapshot ? after.snapshot.instalments ?? [] : [];
  for (const [date, amount] of Object.entries(expect.instalments ?? {})) {
    const row = scheduled.find(candidate => candidate.date === date);
    if (!row || normal(row.amount) !== normal(amount)) return false;
  }
  return true;
}

export function readProgress(storage: Storage): TourProgress | undefined {
  try {
    const value = JSON.parse(storage.getItem(TOUR_KEY) ?? 'null') as Partial<TourProgress> | null;
    if (value && typeof value.tourId === 'string' && typeof value.accountId === 'string' && typeof value.step === 'number') {
      return { tourId: value.tourId, accountId: value.accountId, step: value.step };
    }
  } catch { /* malformed: treat as none */ }
  return undefined;
}

export function writeProgress(storage: Storage, progress: TourProgress | undefined) {
  if (progress) storage.setItem(TOUR_KEY, JSON.stringify(progress));
  else storage.removeItem(TOUR_KEY);
}
