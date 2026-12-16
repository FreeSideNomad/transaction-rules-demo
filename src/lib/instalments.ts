import type { components } from '../api/schema';
import { normalizeDecimal } from './account-money';

export type Instalment = components['schemas']['Instalment'];
/** Anything with a mode and maybe a schedule: an account view, a list summary or a preview snapshot. */
export type Scheduled = { mode: 'live' | 'forecast'; instalments?: Instalment[] };

/** The schedule of an account with an instalment rule, posted rows included; empty otherwise. */
export const instalmentsOf = (snapshot: Scheduled): Instalment[] => snapshot.instalments ?? [];

export const hasSchedule = (snapshot: Scheduled) => instalmentsOf(snapshot).length > 0;

/** Rows that can still be fixed or re-solved: unposted ones. A forecast account has none posted. */
export const openInstalments = (snapshot: Scheduled) => instalmentsOf(snapshot).filter(row => !row.posted);

/** The instalment an overview leads with: the next unposted, non-zero one. A paid-off loan has none. */
export const nextInstalment = (snapshot: Scheduled) =>
  openInstalments(snapshot).find(row => normalizeDecimal(row.amount) !== '0');
