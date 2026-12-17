import type { AccountChart } from '../account-api';
import { configuredAccountPath } from '../components/account-paths';
import { formatMoney } from './account-money';

const number = (value: string | undefined) => Number(value ?? 0);

export function compactTick(value: number): string {
  const size = Math.abs(value);
  const trim = (n: number) => String(Math.round(n * 100) / 100);
  if (size >= 1_000_000) return trim(value / 1_000_000) + 'm';
  if (size >= 1_000) return trim(value / 1_000) + 'k';
  return trim(value);
}

export interface AreaStack { id: string; areaIndex: number; lower: number[]; upper: number[] }

/** Each area's band at every point: it stacks on the signed total of earlier areas on its side of
 * zero, upwards for an area above and downwards for one below. A negative area runs the other way. */
export function areaStacks(chart: AccountChart): AreaStack[] {
  const areas = chart.series.filter(series => series.kind === 'area');
  const totals = { up: chart.points.map(() => 0), down: chart.points.map(() => 0) };
  return areas.map((series, areaIndex) => {
    const running = series.below ? totals.down : totals.up;
    const sign = series.below ? -1 : 1;
    const lower = running.map(base => sign * base + 0);
    chart.points.forEach((point, i) => { running[i] += number(point.values[series.id]); });
    const upper = running.map(total => sign * total + 0);
    return { id: series.id, areaIndex, lower, upper };
  });
}

/** The value range a side of the chart must show: every boundary of the stacked areas, lines and the limit. */
export function extent(chart: AccountChart, side: 'left' | 'right'): [number, number] {
  const onSide = (kind: string) => chart.scales === 'shared' || (side === 'left') === (kind === 'area');
  let low = 0, high = 0;
  const include = (value: number) => { low = Math.min(low, value); high = Math.max(high, value); };
  if (onSide('area')) for (const stack of areaStacks(chart)) stack.upper.forEach(include);
  for (const series of chart.series) {
    if (series.kind === 'area' || !onSide(series.kind)) continue;
    for (const point of chart.points) include(number(point.values[series.id]));
  }
  return [low, high];
}

/** Round axis ticks (1, 2, 2.5 or 5 times a power of ten) that cover a range in about four steps. */
export function niceTicks([low, high]: [number, number]): number[] {
  const span = high - low || Math.abs(high) || 1;
  const raw = span / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * magnitude).find(value => value >= raw)!;
  const start = Math.floor(low / step + 1e-9) * step, end = Math.ceil(high / step - 1e-9) * step;
  const ticks = [];
  for (let value = start; value <= end + step / 2; value += step) ticks.push(Math.round(value / step) * step);
  return ticks.length > 1 ? ticks : [start, start + step];
}

export function nearestIndex(xs: number[], x: number): number {
  let best = 0;
  xs.forEach((value, index) => { if (Math.abs(value - x) < Math.abs(xs[best] - x)) best = index; });
  return best;
}

/** The last posted point; the opening point (0) when every later point is projected, as for a forecast. */
export function businessIndex(chart: AccountChart): number {
  for (let index = chart.points.length - 1; index >= 0; index--) if (!chart.points[index].projected) return index;
  return 0;
}

const nextDay = (date: string) => {
  const day = new Date(date + 'T00:00:00Z');
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
};

export function periodStart(chart: AccountChart, index: number): string {
  return index === 0 ? chart.points[0].date : nextDay(chart.points[index - 1].date);
}

/** A chart needs a span to draw: one point (a forecast with no end date, say) is left out. */
export function drawable(chart: AccountChart): boolean {
  return chart.points.length >= 2;
}

/** Where a point leads: a live account's ledger for a posted period, or its schedule for a
 * projected one. A forecast account has neither, so its points only show their values. */
export function clickTarget(accountId: string, chart: AccountChart, index: number,
  account: { live: boolean; hasSchedule: boolean }): string | undefined {
  const point = chart.points[index];
  if (!point || !account.live) return undefined;
  const from = periodStart(chart, index);
  if (!point.projected) return `${configuredAccountPath(accountId)}?from=${from}&to=${point.date}`;
  return account.hasSchedule ? `${configuredAccountPath(accountId)}/schedule?at=${from}` : undefined;
}

export function chartSummary(chart: AccountChart, currency: string): string {
  if (!chart.points.length) return 'No chart points.';
  const today = chart.points[businessIndex(chart)];
  const named = chart.series.filter(series => series.kind !== 'limit')
    .map(series => `${series.label} ${formatMoney(today.values[series.id] ?? '0', currency)}`).join(', ');
  const last = chart.points[chart.points.length - 1];
  return `${named} to ${today.date}.` + (last.projected ? ` Projected to ${last.date}.` : '');
}
