import type { Adjustment, Configuration, Instalment, Op, ScheduleType, Timing } from './configuration-doc';

export type NameLabel = (kind: 'position' | 'property' | 'date' | 'transaction', name: string) => string;

const code = (expression: string | null | undefined) => `\`${expression ?? ''}\``;

const ADJUSTMENT_WORDS: Record<Exclude<Adjustment, 'NoAdjustment'>, string> = {
  NextWorkingDay: 'moved to the next working day',
  PreviousWorkingDay: 'moved to the previous working day',
  ClosestWorkingDay: 'moved to the closest working day',
  NextWorkingDayThisMonthOrPrevious: 'moved to the next working day in the month, else the previous one',
};

export function describeSchedule(schedule: ScheduleType): string {
  const interval = code(schedule.interval_expression);
  const cadence =
    schedule.frequency === 'Daily' ? `every ${interval} day(s)`
    : schedule.frequency === 'Monthly' ? `every ${interval} month(s)`
    : `at month end every ${interval} month(s)`;
  const end =
    schedule.end_type === 'EndDate' ? `until ${code(schedule.end_date_expression)}`
    : schedule.end_type === 'EndRepeats' ? `for ${code(schedule.number_of_repeats_expression)} occurrences`
    : 'with no end';
  const adjustment = schedule.business_day_adjustment ?? 'NoAdjustment';
  let adjusted = 'no business-day adjustment';
  if (adjustment !== 'NoAdjustment') {
    const names = schedule.calendar_names ?? [];
    adjusted = `${ADJUSTMENT_WORDS[adjustment]} using ${names.length > 0 ? names.join(', ') : "the account's calendars"}`;
  }
  return `${schedule.name}: ${cadence} from ${code(schedule.start_date_expression)} ${end}; ${adjusted}.`;
}

export function describeRules(rules: [Op, string][], label: NameLabel): string {
  return rules
    .map(([op, position]) => (op === 'Set' ? `Set ${label('position', position)}` : `${op} ${label('position', position)}`))
    .join(', ');
}

const TIMING_WORDS: Record<Timing, string> = { StartOfDay: 'start of day', EndOfDay: 'end of day' };

export function describeInstalment(instalment: Instalment, label: NameLabel): string {
  return `Solves the ${code(label('transaction', instalment.transaction_type))} amount on schedule ${instalment.schedule} (${TIMING_WORDS[instalment.timing]}) so that ${label('position', instalment.solve_for_zero_position)} reaches zero on ${label('date', instalment.solve_for_date)}.`;
}

export function describeSettings(configuration: Configuration): string[] {
  const lines: string[] = [];
  if (configuration.version !== undefined) {
    const compatible = configuration.compatible_versions ?? [];
    lines.push(
      compatible.length > 0
        ? `Version ${configuration.version}; compatible with ${compatible.join(', ')}.`
        : `Version ${configuration.version}.`,
    );
  }
  if (configuration.max_back_value_days !== undefined) {
    lines.push(`Postings may be back-valued up to ${configuration.max_back_value_days} days.`);
  }
  for (const [position, value] of Object.entries(configuration.replay_minimums ?? {})) {
    lines.push(`Replay keeps ${position} at least ${value}.`);
  }
  const names = (configuration.calendars ?? [])
    .map((entry) => (entry && typeof entry === 'object' ? (entry as { name?: unknown }).name : undefined))
    .filter((name): name is string => typeof name === 'string' && name !== '');
  if (names.length > 0) lines.push(`Calendars: ${names.join(', ')}`);
  return lines;
}
