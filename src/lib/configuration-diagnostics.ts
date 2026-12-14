import type { Configuration } from './configuration-doc';

const decode = (s: string) => s.replace(/~1/g, '/').replace(/~0/g, '~');
const HEADS = { transaction_types: 'Transactions', scheduled_transactions: 'Scheduled', triggered_transactions: 'Triggered' } as const;

const KINDS = { positions: 'position', properties: 'property', dates: 'date' } as const;
const SCHEDULE_MEMBERS: Record<string, string> = {
  start_date_expression: 'start date', end_date_expression: 'end date',
  interval_expression: 'interval', number_of_repeats_expression: 'repeats',
};

/** A readable place for a configuration diagnostic's JSON pointer. */
export function locateConfiguration(pointer: string, c: Configuration | undefined): string {
  const seg = pointer.split('/').slice(1).map(decode);
  const [root, key, index, member, sub] = seg;
  if (root === 'configuration' && key && key in HEADS && index !== undefined && /^\d+$/.test(index)) {
    const list = key as keyof typeof HEADS;
    const name = c?.[list]?.[Number(index)]?.name || `#${Number(index) + 1}`;
    const out = [HEADS[list], name];
    if (list === 'transaction_types' && member === 'rules' && sub !== undefined) out.push(`rule ${Number(sub) + 1}`);
    else if (list === 'transaction_types' && member === 'validations' && sub !== undefined) out.push(`validation ${Number(sub) + 1}`);
    else if (member === 'amount_expression') out.push('amount');
    else if (member !== undefined) out.push(member);
    return out.join(' › ');
  }
  if (root === 'configuration' && key !== undefined) {
    if (key === 'positions' || key === 'properties' || key === 'dates') {
      if (index !== undefined && /^\d+$/.test(index)) {
        return `Names › ${KINDS[key]} ${c?.[key]?.[Number(index)] || `#${Number(index) + 1}`}`;
      }
    } else if (key === 'rates' && index !== undefined && /^\d+$/.test(index)) {
      return ['Names', `rate ${c?.rates?.[Number(index)]?.name || `#${Number(index) + 1}`}`, ...(member ? [member] : [])].join(' › ');
    } else if (key === 'replay_minimums' && index !== undefined) {
      return `Names › replay minimum ${index}`;
    } else if (key === 'schedule_types' && index !== undefined && /^\d+$/.test(index)) {
      const name = c?.schedule_types?.[Number(index)]?.name || `#${Number(index) + 1}`;
      return ['Schedules', name, ...(member ? [SCHEDULE_MEMBERS[member] ?? member] : [])].join(' › ');
    } else if (key === 'constraints' && index !== undefined && /^\d+$/.test(index)) {
      const name = c?.constraints?.[Number(index)]?.name || `#${Number(index) + 1}`;
      return ['Constraints', name, ...(member ? [member] : [])].join(' › ');
    }
  }
  if (root === 'configuration' && key === 'instalment') {
    return ['Instalment', ...(index ? [index.replace(/_/g, ' ')] : [])].join(' › ');
  }
  return ['Configuration', ...(root === 'configuration' ? seg.slice(1) : seg)].join(' › ');
}
