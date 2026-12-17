import type { Configuration, Instalment, Op, Rule, ScheduleType } from './configuration-doc';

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

export type NameListKey = 'positions' | 'properties' | 'dates';

const NAME_PREFIX: Record<NameListKey, string> = { positions: 'position', properties: 'property', dates: 'date' };

function unused(prefix: string, names: string[]): string {
  const used = new Set(names);
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

export function addName(c: Configuration, key: NameListKey): Configuration {
  return { ...c, [key]: [...c[key], unused(NAME_PREFIX[key], c[key])] };
}

export function removeName(c: Configuration, key: NameListKey, index: number): Configuration {
  return { ...c, [key]: c[key].filter((_, i) => i !== index) };
}

export function addRate(c: Configuration): Configuration {
  return { ...c, rates: [...c.rates, { name: unused('rate', c.rates.map(r => r.name)), tiers: {} }] };
}

export function removeRate(c: Configuration, index: number): Configuration {
  return { ...c, rates: c.rates.filter((_, i) => i !== index) };
}

export function addSchedule(c: Configuration): Configuration {
  const schedule: ScheduleType = {
    name: unused('schedule', c.schedule_types.map(s => s.name)), frequency: 'Monthly', end_type: 'NoEnd',
    interval_expression: '1', start_date_expression: 'account.start_date',
  };
  return { ...c, schedule_types: [...c.schedule_types, schedule] };
}

export function removeSchedule(c: Configuration, index: number): Configuration {
  return { ...c, schedule_types: c.schedule_types.filter((_, i) => i !== index) };
}

export function updateSchedule(c: Configuration, index: number, patch: Partial<ScheduleType>): Configuration {
  const schedule_types = c.schedule_types.map((item, i) => {
    if (i !== index) return item;
    const next: Record<string, unknown> = { ...item };
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) delete next[k]; else next[k] = v;
    }
    if (patch.end_type !== undefined && patch.end_type !== item.end_type) {
      if (patch.end_type !== 'EndDate') delete next.end_date_expression;
      else if (patch.end_date_expression === undefined) next.end_date_expression = 'account.start_date';
      if (patch.end_type !== 'EndRepeats') delete next.number_of_repeats_expression;
      else if (patch.number_of_repeats_expression === undefined) next.number_of_repeats_expression = '1';
    }
    return next as unknown as ScheduleType;
  });
  return { ...c, schedule_types };
}

/** The instalment a type starts with when it is turned on: paid at the end of the day on its first schedule, by its first
 *  transaction type, solving its first position to zero by its first date. */
export function defaultInstalment(c: Configuration): Instalment {
  return { timing: 'EndOfDay', schedule: c.schedule_types[0]?.name ?? '', transaction_type: c.transaction_types[0]?.name ?? '',
    solve_for_zero_position: c.positions[0] ?? '', solve_for_date: c.dates[0] ?? '' };
}

export function setInstalment(c: Configuration, instalment: Instalment | null): Configuration {
  return { ...c, instalment };
}

export function setConstraints(c: Configuration, rules: Rule[]): Configuration {
  const { constraints: _dropped, ...rest } = c;
  return (rules.length ? { ...rest, constraints: rules } : rest) as Configuration;
}

export function setReplayMinimum(c: Configuration, position: string, value: string | undefined): Configuration {
  const map: Record<string, string> = { ...(c.replay_minimums ?? {}) };
  if (value === undefined) delete map[position]; else map[position] = value;
  const { replay_minimums: _dropped, ...rest } = c;
  return (Object.keys(map).length ? { ...rest, replay_minimums: map } : rest) as Configuration;
}

export function setSettings(
  c: Configuration,
  patch: { version?: number | null; compatible_versions?: number[] | null; max_back_value_days?: number | null },
): Configuration {
  const next: Record<string, unknown> = { ...c };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (v === null) delete next[k]; else next[k] = v;
  }
  return next as Configuration;
}

/** The calendars a schedule can use: the bound calendars, those in the configuration and those the schedule already names. */
export function calendarChoices(c: Configuration, bound: string[], schedule: ScheduleType): string[] {
  const inside = (c.calendars ?? []).flatMap(item => item && typeof item === 'object' && typeof (item as { name?: unknown }).name === 'string'
    ? [(item as { name: string }).name] : []);
  return [...new Set([...bound, ...inside, ...(schedule.calendar_names ?? [])])];
}

/** Ticks or unticks a calendar, keeping the order of the list; the last unticked box removes the member. */
export function toggleCalendar(c: Configuration, index: number, name: string, on: boolean): Configuration {
  const chosen = c.schedule_types[index].calendar_names ?? [];
  const next = on ? (chosen.includes(name) ? chosen : [...chosen, name]) : chosen.filter(n => n !== name);
  return updateSchedule(c, index, { calendar_names: next.length ? next : undefined });
}
