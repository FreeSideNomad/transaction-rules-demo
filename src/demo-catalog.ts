import savings from '../engine/fixtures/tiered-savings.seed.json';
import savingsForecast from '../engine/fixtures/tiered-savings-forecast.seed.json';
import mortgage from '../engine/fixtures/mortgage.seed.json';
import mortgageForecast from '../engine/fixtures/mortgage-forecast.seed.json';
import calendarMortgage from '../engine/fixtures/calendar-mortgage.seed.json';
import creditCard from '../engine/fixtures/credit-card.seed.json';
import creditCardTwin from '../engine/fixtures/credit-card-twin.seed.json';
import everydayChecking from '../engine/fixtures/catalog/01-everyday-checking.seed.json';
import certificateOfDeposit from '../engine/fixtures/catalog/03-certificate-of-deposit.seed.json';
import balloonMortgage from '../engine/fixtures/catalog/08-balloon-mortgage.seed.json';
import goalSaver from '../engine/fixtures/catalog/04-goal-saver.seed.json';
import interestOnlyMortgage from '../engine/fixtures/catalog/07-interest-only-mortgage.seed.json';

import trackerMortgage from '../engine/fixtures/catalog/06-tracker-mortgage.seed.json';

import personalLoan from '../engine/fixtures/catalog/09-personal-loan.seed.json';

import equipmentLease from '../engine/fixtures/catalog/10-equipment-lease.seed.json';

import deferredInterestFinancing from '../engine/fixtures/catalog/11-deferred-interest-financing.seed.json';

import deferredInterestFinancingCarried from '../engine/fixtures/catalog/11-deferred-interest-financing-carried.seed.json';

import studentLoan from '../engine/fixtures/catalog/12-student-loan.seed.json';

import overdraft from '../engine/fixtures/catalog/13-overdraft.seed.json';

import revolvingCreditFacility from '../engine/fixtures/catalog/15-revolving-credit-facility.seed.json';

import invoiceFactoring from '../engine/fixtures/catalog/16-invoice-factoring.seed.json';

import escrow from '../engine/fixtures/catalog/17-escrow.seed.json';

import treasuryBond from '../engine/fixtures/catalog/18-treasury-bond.seed.json';

import brokerageMargin from '../engine/fixtures/catalog/19-brokerage-margin.seed.json';

import treasurySweep from '../engine/fixtures/catalog/20-treasury-sweep.seed.json';

/** The ids of the demo accounts the backend seeds, which have short links. */
export const demoAccountIds: string[] = [
  savings.id,
  savingsForecast.id,
  mortgage.id,
  mortgageForecast.id,
  calendarMortgage.id,
  creditCard.id,
  creditCardTwin.id,
  everydayChecking.id,
  certificateOfDeposit.id,
  balloonMortgage.id,
  goalSaver.id,
  interestOnlyMortgage.id,
  trackerMortgage.id,
  personalLoan.id,
  equipmentLease.id,
  deferredInterestFinancing.id,
  deferredInterestFinancingCarried.id,
  studentLoan.id,
  overdraft.id,
  revolvingCreditFacility.id,
  invoiceFactoring.id,
  escrow.id,
  treasuryBond.id,
  brokerageMargin.id,
  treasurySweep.id,
];
