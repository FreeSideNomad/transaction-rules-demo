import type { Configuration, Op, Rule } from './configuration-doc';

export type ListKey = 'transaction_types' | 'scheduled_transactions' | 'triggered_transactions';

const PREFIX: Record<ListKey, string> = {
  transaction_types: 'transaction', scheduled_transactions: 'scheduled', triggered_transactions: 'triggered',
};

function blank(c: Configuration, key: ListKey, name: string): Configuration[ListKey][number] {
  const first = c.transaction_types[0]?.name ?? '';
  if (key === 'transaction_types') return { name, rules: [], maximum_precision: false };
  if (key === 'scheduled_transactions') {
    return { name, schedule: c.schedule_types[0]?.name ?? '', timing: 'EndOfDay', transaction_type: first, amount_expression: '0' };
  }
  return { name, trigger: first, generated: first, amount_expression: 'transaction.amount' };
}

export function addItem(c: Configuration, key: ListKey): Configuration {
  const used = new Set(c[key].map(i => i.name));
  let n = 1;
  while (used.has(`${PREFIX[key]}${n}`)) n++;
  return { ...c, [key]: [...c[key], blank(c, key, `${PREFIX[key]}${n}`)] };
}

export function removeItem(c: Configuration, key: ListKey, index: number): Configuration {
  return { ...c, [key]: c[key].filter((_, i) => i !== index) };
}

export function updateItem<K extends ListKey>(c: Configuration, key: K, index: number, patch: Partial<Configuration[K][number]>): Configuration {
  const list = (c[key] as unknown as Record<string, unknown>[]).map((item, i) => {
    if (i !== index) return item;
    const next: Record<string, unknown> = { ...item };
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) delete next[k]; else next[k] = v;
    }
    return next;
  });
  return { ...c, [key]: list };
}

export function setRules(c: Configuration, index: number, rules: [Op, string][]): Configuration {
  return updateItem(c, 'transaction_types', index, { rules });
}

export function setValidations(c: Configuration, index: number, rules: Rule[]): Configuration {
  return updateItem(c, 'transaction_types', index, { validations: rules.length ? rules : undefined });
}
