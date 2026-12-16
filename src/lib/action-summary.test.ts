import { describe, expect, test } from 'bun:test';
import {
  dateSummary, dayEndsSummary, daysBetween, forecastSummary, postSummary, propertySummary, solveSummary,
} from './action-summary';

describe('daysBetween', () => {
  test('counts the days after the first date up to and including the second', () => {
    expect(daysBetween('2027-01-31', '2027-02-01')).toBe(1);
    expect(daysBetween('2027-01-01', '2027-01-31')).toBe(30);
  });
  test('crosses month and leap-year boundaries', () => {
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
    expect(daysBetween('2027-02-28', '2027-03-01')).toBe(1);
    expect(daysBetween('2027-12-31', '2028-01-01')).toBe(1);
  });
  test('is zero for a date that is not filled in yet', () => {
    expect(daysBetween('2027-02-10', '')).toBe(0);
  });
  test('is zero when the second date is not after the first', () => {
    expect(daysBetween('2027-02-10', '2027-02-10')).toBe(0);
    expect(daysBetween('2027-02-10', '2027-02-01')).toBe(0);
  });
});

describe('dayEndsSummary', () => {
  // The engine rolls each open day from the business date up to, not including, the target.
  test('runs the days from the business date up to the day before the target', () => {
    expect(dayEndsSummary('2027-02-10', '2027-02-12')).toBe('Runs day ends from 2027-02-10 to 2027-02-11 (2 days)');
  });
  test('says 1 day in the singular', () => {
    expect(dayEndsSummary('2027-02-10', '2027-02-11')).toBe('Runs day ends from 2027-02-10 to 2027-02-10 (1 day)');
  });
  test('crosses a month end', () => {
    expect(dayEndsSummary('2027-01-30', '2027-02-02')).toBe('Runs day ends from 2027-01-30 to 2027-02-01 (3 days)');
  });
  test('asks for a target date while it is empty', () => {
    expect(dayEndsSummary('2027-02-10', '')).toBe('Choose a target date.');
  });
  test('says the business date is already reached when the target is not after it', () => {
    expect(dayEndsSummary('2027-02-10', '2027-02-10')).toBe('The business date is already 2027-02-10.');
    expect(dayEndsSummary('2027-02-10', '2027-02-01')).toBe('The business date is already 2027-02-10.');
  });
});

describe('the other summaries', () => {
  test('post', () => {
    expect(postSummary('Payment', '$100.00', '2027-02-10')).toBe('Posts Payment of $100.00 on 2027-02-10.');
    expect(postSummary('Payment', '', '2027-02-10')).toBe('Posts Payment on 2027-02-10.');
  });
  test('property', () => {
    expect(propertySummary('Credit limit', '$5,000.00', '2027-02-10')).toBe('Sets Credit limit to $5,000.00 from 2027-02-10.');
  });
  test('date', () => {
    expect(dateSummary('Maturity date', '2030-01-01', '2027-02-10')).toBe('Moves Maturity date to 2030-01-01 from 2027-02-10.');
  });
  test('forecast', () => {
    expect(forecastSummary('2030-01-01')).toBe('Projects the account through 2030-01-01.');
    expect(forecastSummary('2030-01-01', '2027-02-10'))
      .toBe('Projects from business date 2027-02-10 through 2030-01-01. The account is not changed.');
  });
  test('solve', () => {
    expect(solveSummary('2027-02-10', 0)).toBe('Solves instalments from 2027-02-10.');
    expect(solveSummary('2027-02-10', 2)).toBe('Solves instalments from 2027-02-10, keeping 2 fixed.');
    expect(solveSummary('2027-02-10', 2, true))
      .toBe('Solves instalments from 2027-02-10, keeping 2 fixed. Posted instalments stay as they are.');
  });
});
