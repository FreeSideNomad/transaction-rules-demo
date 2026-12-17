import { describe, expect, test } from 'bun:test';
import type { AccountResource, TourStep } from '../account-api';
import { appliedOutcome, buildState, buildStepMove, canGoBack, completesOnApply, fillText, onDraft, isPreviewOnly, meetsExpectation, screenPath, readProgress, stepPath, writeProgress, TOUR_KEY, onRevision, showsPath } from './tour';

const step: TourStep = {
  id: 'post', screen: 'history', anchor: 'action:deposit', text: 'Deposit {amount} on {value_date}.',
  control: 'deposit', values: { amount: '1000', value_date: '2026-12-18' },
  action: { kind: 'post', transaction_type: 'deposit', amount: '1000', value_date: '2026-12-18' },
  expect: { positions: { balance: '21034.5' }, new_postings: { deposit: 1, adjustment: 2 } },
};

const row = (type: string, adjustment = false) => ({
  sequence: '1', parent: null, type, valueDate: '2026-12-18', amount: '1', adjustment,
  systemGenerated: false, fullPrecision: false,
});
const account = (balance: string, postings: ReturnType<typeof row>[]) => ({
  id: 'a', label: 'A', revision: 1,
  snapshot: { mode: 'live', positions: [{ name: 'balance', amount: balance, fullPrecision: false }], postings },
}) as unknown as AccountResource;

describe('fillText', () => {
  test('fills placeholders from the values', () => expect(fillText(step)).toBe('Deposit 1000 on 2026-12-18.'));
  test('leaves unknown placeholders', () => expect(fillText({ ...step, text: '{nope}' })).toBe('{nope}'));
});

describe('meetsExpectation', () => {
  const before = account('20034.5', [row('daily_interest')]);
  test('holds when positions and new rows match', () => {
    const after = account('21034.50', [row('daily_interest'), row('deposit'), row('daily_interest', true), row('daily_interest', true)]);
    expect(meetsExpectation(step, before, after)).toBe(true);
  });
  test('fails on a different amount', () => {
    const after = account('20534.5', [row('daily_interest'), row('deposit'), row('daily_interest', true), row('daily_interest', true)]);
    expect(meetsExpectation(step, before, after)).toBe(false);
  });
  test('fails on a different row count', () => {
    const after = account('21034.5', [row('daily_interest'), row('deposit')]);
    expect(meetsExpectation(step, before, after)).toBe(false);
  });
  test('a step without expect always holds', () =>
    expect(meetsExpectation({ ...step, expect: undefined }, before, before)).toBe(true));
});

describe('progress', () => {
  const storage = () => {
    const map = new Map<string, string>();
    return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k) } as unknown as Storage;
  };
  test('round-trips', () => {
    const s = storage();
    writeProgress(s, { tourId: 't', accountId: 'a', step: 2 });
    expect(readProgress(s)).toEqual({ tourId: 't', accountId: 'a', step: 2 });
  });
  test('clears', () => {
    const s = storage();
    writeProgress(s, { tourId: 't', accountId: 'a', step: 2 });
    writeProgress(s, undefined);
    expect(readProgress(s)).toBeUndefined();
  });
  test('ignores malformed data', () => {
    const s = storage();
    s.setItem(TOUR_KEY, '{"tourId":1}');
    expect(readProgress(s)).toBeUndefined();
    s.setItem(TOUR_KEY, 'not json');
    expect(readProgress(s)).toBeUndefined();
  });
});

describe('schedule and preview steps', () => {
  const base = account('1', []);
  test('screenPath routes the schedule and a compare account', () => {
    expect(screenPath('a1', { ...step, screen: 'schedule' })).toBe('#/accounts/detail/a1/schedule');
    expect(screenPath('a1', { ...step, screen: 'compare', with: 'calendar-mortgage' }))
      .toBe('#/accounts/detail/a1/compare?with=calendar-mortgage');
    expect(screenPath('a1', { ...step, screen: 'history' })).toBe('#/accounts/detail/a1');
  });

  test('instalment expectations compare amounts by date', () => {
    const withRows = (amount: string) => ({ ...base, snapshot: { ...base.snapshot,
      instalments: [{ date: '2027-03-15', amount, fixed: true, adjusted: false, posted: false }] } }) as unknown as AccountResource;
    const expecting = { ...step, expect: { instalments: { '2027-03-15': '6000' } } };
    expect(meetsExpectation(expecting, base, withRows('6000.00'))).toBe(true);
    expect(meetsExpectation(expecting, base, withRows('5999'))).toBe(false);
    expect(meetsExpectation(expecting, base, base)).toBe(false);
  });

  test('a forecast step is preview-only', () => {
    expect(isPreviewOnly({ ...step, action: { kind: 'forecast', to: '2027-12-31' } })).toBe(true);
    expect(isPreviewOnly(step)).toBe(false);
  });
});

describe('completesOnApply', () => {
  test('an action step completes when applied', () => expect(completesOnApply(step)).toBe(true));
  test('a step without an action does not', () => expect(completesOnApply({ ...step, action: undefined })).toBe(false));
  test('a preview-only step does not: an unrelated write must not advance it', () =>
    expect(completesOnApply({ ...step, action: { kind: 'forecast', to: '2027-12-31' }, expect: undefined })).toBe(false));
  test('a step that expects a refusal does not: an applied action is not the refusal it waits for', () =>
    expect(completesOnApply({ ...step, expect: { refused: 'covered' } } as TourStep)).toBe(false));
});

describe('studio progress and routing', () => {
  const storage = () => {
    const map = new Map<string, string>();
    return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k) } as unknown as Storage;
  };
  test('progress keeps a studio run and still reads an account run', () => {
    const s = storage();
    s.setItem(TOUR_KEY, JSON.stringify({ tourId: 'build-simple-savings', step: 2, draftId: 'abc', lineage: 'simple_savings_tour_1' }));
    expect(readProgress(s)).toEqual({ tourId: 'build-simple-savings', step: 2, draftId: 'abc', lineage: 'simple_savings_tour_1' });
    s.setItem(TOUR_KEY, JSON.stringify({ tourId: 't', step: 0, accountId: 'a1' }));
    expect(readProgress(s)).toEqual({ tourId: 't', step: 0, accountId: 'a1' });
    s.setItem(TOUR_KEY, JSON.stringify({ tourId: 't', step: 0 }));
    expect(readProgress(s)).toBeUndefined();
  });

  test('a studio step routes to its draft section or the published revision', () => {
    const at = (screen: string) => ({ id: 's', screen, anchor: 'a', text: '' }) as never;
    const progress = { tourId: 't', step: 0, draftId: 'd1', revision: 'r1' };
    expect(stepPath(at('studio:rates'), progress)).toBe('#/studio/drafts/d1/rates');
    expect(stepPath(at('studio:overview'), progress)).toBe('#/studio/drafts/d1');
    expect(stepPath(at('studio:publish'), progress)).toBe('#/studio/drafts/d1');
    expect(stepPath(at('studio:revision'), progress)).toBe('#/studio/account-types/r1');
    expect(stepPath(at('history'), { ...progress, accountId: 'a1' })).toBe('#/accounts/detail/a1');
    expect(stepPath(at('history'), progress)).toBeUndefined();
  });

  test('publish and open do not complete on an account apply', () => {
    expect(completesOnApply({ id: 's', screen: 'studio:publish', anchor: 'a', text: '', action: { kind: 'publish' } } as never)).toBe(false);
  });
});

describe('studio run guards', () => {
  test('onDraft matches the draft and its sections, not another draft', () => {
    expect(onDraft('#/studio/drafts/abc', 'abc')).toBe(true);
    expect(onDraft('#/studio/drafts/abc/rules', 'abc')).toBe(true);
    expect(onDraft('#/studio/drafts/abcd/rules', 'abc')).toBe(false);
    expect(onDraft('#/studio/drafts/other', 'abc')).toBe(false);
    expect(onDraft('#/studio/drafts/abc', undefined)).toBe(false);
  });
  test('showsPath takes the path, its sections and its query, never a longer id', () => {
    expect(showsPath('#/accounts/detail/a1', '#/accounts/detail/a1')).toBe(true);
    expect(showsPath('#/accounts/detail/a1/schedule', '#/accounts/detail/a1')).toBe(true);
    expect(showsPath('#/accounts/detail/a1/compare?with=b', '#/accounts/detail/a1')).toBe(true);
    expect(showsPath('#/accounts/detail/a12', '#/accounts/detail/a1')).toBe(false);
    expect(showsPath('#/accounts/detail/b', '#/accounts/detail/a1')).toBe(false);
  });
  test('onRevision is the run revision view and its opening form only', () => {
    expect(onRevision('#/studio/account-types/r1?published=1', 'r1')).toBe(true);
    expect(onRevision('#/accounts/new/r1', 'r1')).toBe(true);
    expect(onRevision('#/accounts/new/r2', 'r1')).toBe(false);
    expect(onRevision('#/studio/account-types/r2', 'r1')).toBe(false);
    expect(onRevision('#/accounts/detail/x', 'r1')).toBe(false);
  });
  test('Back stops at the step after publish once the run has published', () => {
    const steps = [{ action: undefined }, { action: { kind: 'publish' } }, { action: { kind: 'open' } }, { action: undefined }] as unknown as TourStep[];
    expect(canGoBack(steps, 0, false)).toBe(false);
    expect(canGoBack(steps, 2, false)).toBe(true);
    expect(canGoBack(steps, 2, true)).toBe(false);
    expect(canGoBack(steps, 3, true)).toBe(true);
    expect(canGoBack(steps, 1, true)).toBe(false);
    // Once the account is open, Back stops after the open step.
    expect(canGoBack(steps, 3, true, true)).toBe(false);
  });
});

describe('what an applied action does to the step', () => {
  const before = account('20034.5', [row('daily_interest')]);
  const matching = account('21034.5', [row('daily_interest'), row('deposit'), row('daily_interest', true), row('daily_interest', true)]);
  test('the values the tour asks for move the step on; different values bring up the mismatch notice', () => {
    expect(appliedOutcome(step, before, matching)).toBe('advance');
    // The visitor deposited 5 instead of 1000.
    expect(appliedOutcome(step, before, account('20039.5', [row('daily_interest'), row('deposit')]))).toBe('mismatch');
  });
  test('an unrelated write on a forecast step leaves the step there with no notice', () => {
    const forecast = { ...step, action: { kind: 'forecast', to: '2027-12-31' }, expect: undefined } as TourStep;
    expect(appliedOutcome(forecast, before, account('1', []))).toBe('ignore');
  });
  test('an action the engine accepted on a step that expects a refusal brings up the mismatch notice', () => {
    expect(appliedOutcome({ ...step, expect: { refused: 'covered' } } as TourStep, before, matching)).toBe('mismatch');
  });
});

describe('a build step moving on by itself', () => {
  const held = [{ held: true }, { held: true }], short = [{ held: true }, { held: false }];
  // Plays the checklist states a step goes through and says whether the step moved on at the last of them.
  const walk = (states: ReturnType<typeof buildState>[]) =>
    states.reduce((at, state) => buildStepMove(at.seenWaiting, state), { seenWaiting: false, advance: false }).advance;
  test('a step with a piece missing waits, and moves on once the piece is held', () => {
    expect(buildState(short, false, undefined)).toEqual({ complete: false, waiting: true });
    expect(walk([buildState(short, false, undefined)])).toBe(false);
    expect(walk([buildState(short, false, undefined), buildState(held, false, undefined)])).toBe(true);
  });
  test('a checkpoint with every piece held waits for a valid draft', () => {
    // The term loan's instalment step: its pieces are played, but an earlier rule's amount is broken.
    const invalid = buildState(held, true, false), checking = buildState(held, true, undefined), valid = buildState(held, true, true);
    expect(invalid).toEqual({ complete: false, waiting: true });
    expect(checking).toEqual({ complete: false, waiting: false });
    expect(walk([invalid])).toBe(false);
    expect(walk([invalid, checking])).toBe(false);
    // Mending the amount makes the draft valid, and the step moves on.
    expect(walk([invalid, checking, valid])).toBe(true);
  });
  test('Back to a finished step stays there: a complete step moves on only after it was seen waiting', () => {
    expect(walk([buildState(held, false, undefined)])).toBe(false);
    expect(walk([buildState(held, true, true), buildState(held, true, true)])).toBe(false);
  });
  test('a step whose checklist has not loaded neither waits nor moves on', () => {
    expect(buildState(undefined, true, undefined)).toEqual({ complete: false, waiting: false });
    expect(buildState([], false, undefined)).toEqual({ complete: false, waiting: false });
  });
});
