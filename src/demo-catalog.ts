import type { AccountAction, AccountOpening } from './account-api';
import savings from '../engine/fixtures/tiered-savings-v2.json';
import savingsSeed from '../engine/fixtures/tiered-savings.seed.json';
import mortgage from '../engine/fixtures/mortgage.json';
import mortgageSeed from '../engine/fixtures/mortgage.seed.json';
import calendarMortgage from '../engine/fixtures/calendar-mortgage.json';
import calendarMortgageSeed from '../engine/fixtures/calendar-mortgage.seed.json';

interface DemoSeed {
  id: string;
  label: string;
  product_revision: string;
  inputs: AccountOpening;
  actions: Exclude<AccountAction, { kind: 'override' }>[];
}

export const bundledAccounts = [
  { configuration: savings, seed: savingsSeed as DemoSeed },
  { configuration: mortgage, seed: mortgageSeed as DemoSeed },
  { configuration: calendarMortgage, seed: calendarMortgageSeed as DemoSeed },
];
