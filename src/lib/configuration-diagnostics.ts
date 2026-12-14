import type { Configuration } from './configuration-doc';

const decode = (s: string) => s.replace(/~1/g, '/').replace(/~0/g, '~');
const HEADS = { transaction_types: 'Transactions', scheduled_transactions: 'Scheduled', triggered_transactions: 'Triggered' } as const;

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
  return ['Configuration', ...(root === 'configuration' ? seg.slice(1) : seg)].join(' › ');
}
