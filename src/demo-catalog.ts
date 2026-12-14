import savings from '../engine/fixtures/tiered-savings.seed.json';
import mortgage from '../engine/fixtures/mortgage.seed.json';
import calendarMortgage from '../engine/fixtures/calendar-mortgage.seed.json';

/** The ids of the demo accounts the backend seeds, which have short links. */
export const demoAccountIds: string[] = [savings.id, mortgage.id, calendarMortgage.id];
