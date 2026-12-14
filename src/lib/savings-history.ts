import type { Posting, SavingsPosition } from '../engine-api';

export const positionLabels = { balance: 'Balance', accrued: 'Accrued interest' } satisfies Record<SavingsPosition, string>;
export const availablePositions: SavingsPosition[] = ['balance', 'accrued'];

export function positionAmount(value: string) {
  const [whole, fraction = ''] = value.split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + fraction.replace(/0+$/, '').padEnd(2, '0');
}

export function postingName(row: Posting) {
  return row.type.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase());
}

export function postingOrigin(row: Posting) {
  if (row.adjustment) return 'Adjustment';
  if (row.parent !== null) return 'Triggered';
  return row.systemGenerated ? 'Scheduled' : 'External';
}

export interface HistoryFilters {
  from: string;
  through: string;
  type: string;
  origin: string;
}

export const noHistoryFilters: HistoryFilters = { from: '', through: '', type: '', origin: '' };

export function tracedPostingHistory(ledger: Posting[], positions: SavingsPosition[], onlyAdjustments: boolean, filters: HistoryFilters): Posting[] {
  const traced: SavingsPosition[] = positions.length ? positions : ['balance'];
  const changes = ledger.filter((row, index) => {
    const previous = ledger[index - 1]?.positions;
    return (!onlyAdjustments || row.adjustment) &&
      (!filters.from || row.valueDate >= filters.from) &&
      (!filters.through || row.valueDate <= filters.through) &&
      (!filters.type || row.type === filters.type) &&
      (!filters.origin || postingOrigin(row) === filters.origin) && traced.some(position =>
      positionAmount(row.positions[position]) !== positionAmount(previous?.[position] ?? '0'),
    );
  });
  // Keep undated legacy postings last and preserve posting order for exact ties.
  return changes.sort((a, b) =>
    Number(a.actionDate === null) - Number(b.actionDate === null) ||
    (a.actionDate ?? '').localeCompare(b.actionDate ?? '') || a.valueDate.localeCompare(b.valueDate),
  );
}
