import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent, PointerEvent } from 'react';
import type { AccountChart as Chart } from '../account-api';
import { areaStacks, businessIndex, chartSummary, clickTarget, compactTick, drawable, extent, nearestIndex, niceTicks } from '../lib/chart';
import { formatMoney } from '../lib/account-money';

// The plot is drawn in CSS pixels at its frame's width, so text keeps its size on a narrow screen.
const WIDE = 720, NARROW = 480, LEFT = 48, TOP = 16;
const AREA_COLOURS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)'];
const LINE_COLOURS = ['var(--chart-line)', 'var(--chart-line-2)', 'var(--chart-line-3)'];
const HATCH_ANGLES = [45, -45, 90, 0];
const r1 = (n: number) => Math.round(n * 10) / 10;
const num = (value: string | undefined) => Number(value ?? 0);

/** A marker whose shape belongs to one line: circle, square, triangle. Hollow when projected. */
function LineMarker({ n, x, y, colour, projected, size = 3.5 }: {
  n: number; x: number; y: number; colour: string; projected: boolean; size?: number;
}) {
  const props = { fill: projected ? 'var(--surface)' : colour, stroke: colour, strokeWidth: 1.5 };
  switch (n % 3) {
    case 0: return <circle cx={x} cy={y} r={size} {...props} />;
    case 1: return <rect x={x - size} y={y - size} width={size * 2} height={size * 2} {...props} />;
    default: return <polygon points={`${x},${y - size - 1} ${x + size + 1},${y + size} ${x - size - 1},${y + size}`} {...props} />;
  }
}

/** Marks laid over a posted fill so series differ by pattern as well as colour. */
function Marks({ n, size = 8 }: { n: number; size?: number }) {
  const mark = { stroke: 'var(--chart-mark)', strokeWidth: 1.2 };
  switch (n % 4) {
    case 1: return <circle cx={size / 2} cy={size / 2} r={1.3} fill="var(--chart-mark)" />;
    case 2: return <path d={`M${size / 2} 0V${size}`} {...mark} />;
    case 3: return <path d={`M0 0L${size} ${size}M${size} 0L0 ${size}`} {...mark} />;
    default: return null;
  }
}

function Defs({ prefix, count }: { prefix: string; count: number }) {
  return (
    <defs>
      {Array.from({ length: count }, (_, i) => {
        const colour = AREA_COLOURS[i % AREA_COLOURS.length];
        return [
          <pattern key={`f${i}`} id={`${prefix}-fill-${i}`} width="8" height="8" patternUnits="userSpaceOnUse">
            <rect width="8" height="8" fill={colour} /><Marks n={i} />
          </pattern>,
          <pattern key={`h${i}`} id={`${prefix}-hatch-${i}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform={`rotate(${HATCH_ANGLES[i % HATCH_ANGLES.length]})`}>
            <rect width="6" height="6" fill={colour} opacity="0.12" />
            <path d="M0 0V6" stroke={colour} strokeWidth="2" />
          </pattern>,
        ];
      })}
    </defs>
  );
}

function dateLabel(date: string, granularity: string) {
  if (granularity === 'year') return date.slice(0, 4);
  const month = new Date(date + 'T00:00:00Z').toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  return `${month} ${date.slice(2, 4)}`;
}

export function AccountChart({ id, chart, currency, live, hasSchedule, onNavigate }: {
  /** Called on each jump, including one to the page's own address, where the hash does not change. */
  onNavigate?: () => void;
  id: string; chart: Chart; currency: string;
  /** Only a live account's points lead to its ledger or schedule. */
  live: boolean; hasSchedule: boolean;
}) {
  const prefix = useId().replace(/:/g, '');
  const [active, setActive] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const count = chart.points.length;
  const [W, setWidth] = useState(WIDE);
  const separate = chart.scales === 'separate';
  const H = W < NARROW ? 220 : 260, BOTTOM = H - 44, RIGHT = W - (separate ? 48 : 20);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const measure = () => { if (frame.clientWidth) setWidth(Math.max(280, Math.round(frame.clientWidth))); };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [count > 1]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the tooltip inside the frame: beside the point when it fits, flipped or pinned otherwise.
  useLayoutEffect(() => {
    const frame = frameRef.current, tip = tipRef.current, svg = svgRef.current;
    if (!frame || !tip || !svg || active === null) return;
    const ctm = svg.getScreenCTM?.();
    const xUser = chart.points.length > 1 ? LEFT + (RIGHT - LEFT) * active / (chart.points.length - 1) : (LEFT + RIGHT) / 2;
    const box = frame.getBoundingClientRect();
    const px = ctm ? xUser * ctm.a + ctm.e - box.left : (xUser / W) * box.width;
    const width = tip.offsetWidth;
    let left = px + 10 + width <= box.width ? px + 10 : px - 10 - width;
    left = Math.max(0, Math.min(left, box.width - width));
    tip.style.left = `${left}px`;
  }, [active, chart, W, RIGHT]);
  if (!drawable(chart)) return null;

  const today = businessIndex(chart);
  const hasProjection = chart.points.some(point => point.projected);
  const xs = chart.points.map((_, i) => LEFT + (RIGHT - LEFT) * i / (count - 1));
  const leftTicks = niceTicks(extent(chart, 'left')), rightTicks = separate ? niceTicks(extent(chart, 'right')) : leftTicks;
  const range = (ticks: number[]): [number, number] => [ticks[0], ticks[ticks.length - 1]];
  const left = range(leftTicks), right = range(rightTicks);
  const y = (value: number, side: 'left' | 'right') => {
    const [low, high] = side === 'left' ? left : right;
    return BOTTOM - (BOTTOM - TOP) * (value - low) / (high - low || 1);
  };
  const sideOf = (kind: string): 'left' | 'right' => separate && kind !== 'area' ? 'right' : 'left';

  // Stack areas on the running total of earlier areas on the same side, as the axis range does.
  const areas = chart.series.map((series, index) => ({ series, index })).filter(({ series }) => series.kind === 'area');
  const stacks = areaStacks(chart).map((stack, areaIndex) => ({ ...stack, ...areas[areaIndex] }));
  const polygon = (stack: typeof stacks[number], from: number, to: number) => {
    const top = [], bottom = [];
    for (let i = from; i <= to; i++) {
      top.push(`${r1(xs[i])},${r1(y(stack.upper[i], 'left'))}`);
      bottom.unshift(`${r1(xs[i])},${r1(y(stack.lower[i], 'left'))}`);
    }
    return [...top, ...bottom].join(' ');
  };
  const line = (seriesId: string, side: 'left' | 'right', from: number, to: number) => {
    const points = [];
    for (let i = from; i <= to; i++) points.push(`${r1(xs[i])},${r1(y(num(chart.points[i].values[seriesId]), side))}`);
    return points.join(' ');
  };

  const step = Math.max(1, Math.ceil(count / Math.max(3, Math.floor((RIGHT - LEFT) / 90))));
  const labelled = chart.points.map((_, i) => i).filter(i => i % step === 0 || i === count - 1)
    .filter(i => i === count - 1 || count - 1 - i >= step / 2 || step === 1);

  /** Nearest point index for a client position, mapped through the SVG's own transform (handles letterboxing). */
  const indexAt = (svg: SVGSVGElement, clientX: number, clientY: number): number | null => {
    const ctm = svg.getScreenCTM?.();
    let x: number;
    if (ctm && ctm.a) {
      const inverse = ctm.inverse();
      x = inverse.a * clientX + inverse.c * clientY + inverse.e;
    } else {
      const box = svg.getBoundingClientRect();
      if (!box.width) return null;
      x = (clientX - box.left) * W / box.width;
    }
    return nearestIndex(xs, x);
  };
  const move = (event: PointerEvent<SVGSVGElement>) => {
    const index = indexAt(event.currentTarget, event.clientX, event.clientY);
    if (index !== null) setActive(index);
  };
  const leave = (event: PointerEvent<SVGSVGElement>) => {
    if (event.pointerType !== 'touch') setActive(null);
  };
  const click = (event: MouseEvent<SVGSVGElement>) => {
    go(indexAt(event.currentTarget, event.clientX, event.clientY) ?? active);
  };
  const go = (index: number | null) => {
    if (index === null) return;
    const target = clickTarget(id, chart, index, { live, hasSchedule });
    if (target) { window.location.hash = target; onNavigate?.(); }
  };
  const key = (event: KeyboardEvent<SVGSVGElement>) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const delta = event.key === 'ArrowLeft' ? -1 : 1;
      setActive(Math.min(count - 1, Math.max(0, (active ?? today) + delta)));
    } else if (event.key === 'Enter') go(active ?? today);
    else if (event.key === 'Escape') setActive(null);
  };

  const point = active === null ? null : chart.points[active];
  const lineSeries = chart.series.map((series, index) => ({ series, index })).filter(({ series }) => series.kind === 'line');
  const markStride = Math.max(1, Math.ceil(count / 24));
  const limit = chart.series.find(series => series.kind === 'limit');
  const navigable = active !== null && clickTarget(id, chart, active, { live, hasSchedule }) !== undefined;

  return (
    <div className="account-chart-card" data-testid="account-chart">
      <div className="account-chart-frame" ref={frameRef}>
        <svg ref={svgRef} className={navigable ? 'account-chart chart-navigable' : 'account-chart'} viewBox={`0 0 ${W} ${H}`} role="group" aria-roledescription="chart" tabIndex={0}
          aria-label={chartSummary(chart, currency)}
          onPointerDown={move} onPointerMove={move} onPointerLeave={leave} onBlur={() => setActive(null)}
          onKeyDown={key} onClick={click}>
          <Defs prefix={prefix} count={Math.max(1, areas.length)} />
          {leftTicks.map(value => (
            <g key={`l${value}`}>
              <line x1={LEFT} x2={RIGHT} y1={y(value, 'left')} y2={y(value, 'left')} className="chart-grid" />
              <text x={LEFT - 6} y={y(value, 'left') + 4} textAnchor="end" className="chart-tick">{compactTick(value)}</text>
            </g>
          ))}
          {separate && rightTicks.map(value => (
            <text key={`r${value}`} x={RIGHT + 6} y={y(value, 'right') + 4} className="chart-tick chart-tick-right">{compactTick(value)}</text>
          ))}
          <line x1={LEFT} x2={RIGHT} y1={y(0, 'left')} y2={y(0, 'left')} className="chart-zero" />
          {separate && right[0] < 0 && right[1] > 0 && (
            <line x1={LEFT} x2={RIGHT} y1={y(0, 'right')} y2={y(0, 'right')} className="chart-zero" />
          )}
          {stacks.map(stack => (
            <g key={stack.series.id} data-series={stack.series.id}>
              {today > 0 && <polygon points={polygon(stack, 0, today)} fill={`url(#${prefix}-fill-${stack.areaIndex})`} stroke={AREA_COLOURS[stack.areaIndex % 4]} strokeWidth="1" />}
              {today < count - 1 && <polygon points={polygon(stack, today, count - 1)} fill={`url(#${prefix}-hatch-${stack.areaIndex})`} stroke={AREA_COLOURS[stack.areaIndex % 4]} strokeWidth="1" strokeDasharray="4 3" />}
            </g>
          ))}
          {lineSeries.map(({ series }, n) => {
            const side = sideOf('line'), colour = LINE_COLOURS[n % LINE_COLOURS.length];
            return (
              <g key={series.id} data-series={series.id} fill="none" stroke={colour} strokeWidth="2">
                {today > 0 && <polyline points={line(series.id, side, 0, today)} />}
                {today < count - 1 && <polyline points={line(series.id, side, today, count - 1)} strokeDasharray="5 3" />}
                {chart.points.map((pt, i) => i % markStride === 0 || i === count - 1 ? (
                  <LineMarker key={i} n={n} x={xs[i]} y={y(num(pt.values[series.id]), side)} colour={colour} projected={i > today} />
                ) : null)}
              </g>
            );
          })}
          {limit && (
            <polyline data-series={limit.id} points={line(limit.id, sideOf('limit'), 0, count - 1)}
              fill="none" stroke="var(--muted-foreground)" strokeWidth="1.5" strokeDasharray="2 3" />
          )}
          {hasProjection && live && (
            <g className="chart-today">
              <line x1={xs[today]} x2={xs[today]} y1={TOP} y2={BOTTOM} strokeDasharray="4 3" />
              {/* Beside the line, away from the axis labels at either edge. */}
              {xs[today] > RIGHT - 44
                ? <text x={xs[today] - 4} y={TOP - 4} textAnchor="end">Today</text>
                : <text x={xs[today] + 4} y={TOP - 4} textAnchor="start">Today</text>}
            </g>
          )}
          {labelled.map(i => (
            <text key={i} x={xs[i]} y={BOTTOM + 18} textAnchor={i === 0 ? 'start' : i === count - 1 ? 'end' : 'middle'} className="chart-tick">
              {dateLabel(chart.points[i].date, chart.granularity)}
            </text>
          ))}
          {active !== null && (
            <line data-point-index={active} x1={xs[active]} x2={xs[active]} y1={TOP} y2={BOTTOM} className="chart-crosshair" />
          )}
        </svg>
        {/* One persistent live region: it is announced reliably, unlike a node mounted per move. */}
        <div className="sr-only" role="status" aria-live="polite" data-testid="chart-live">
          {point ? `${point.date}, ${point.projected ? 'Projected' : 'Posted'}. ${chart.series.map(series => `${series.label} ${formatMoney(point.values[series.id] ?? '0', currency)}`).join('; ')}` : ''}
        </div>
        {point && active !== null && (
          <div className="chart-tooltip" aria-hidden="true" ref={tipRef}>
            <strong>{point.date}</strong>
            <span>{point.projected ? 'Projected' : 'Posted'}</span>
            {chart.series.map(series => (
              <div key={series.id}><span>{series.label}</span><span className="money">{formatMoney(point.values[series.id] ?? '0', currency)}</span></div>
            ))}
          </div>
        )}
      </div>
      <ul className="chart-legend">
        {chart.series.map(series => {
          const area = stacks.find(stack => stack.series.id === series.id);
          const lineIndex = lineSeries.findIndex(({ series: other }) => other.id === series.id);
          return (
            <li key={series.id}>
              <svg width="22" height="12" aria-hidden="true">
                {area ? <>
                  <rect width="22" height="12" fill={`url(#${prefix}-fill-${area.areaIndex})`} stroke={AREA_COLOURS[area.areaIndex % 4]} />
                </> : series.kind === 'limit'
                  ? <line x1="0" x2="22" y1="6" y2="6" stroke="var(--muted-foreground)" strokeWidth="1.5" strokeDasharray="2 3" />
                  : <>
                    <line x1="0" x2="22" y1="6" y2="6" stroke={LINE_COLOURS[Math.max(0, lineIndex) % LINE_COLOURS.length]} strokeWidth="2" />
                    <LineMarker n={Math.max(0, lineIndex)} x={11} y={6} colour={LINE_COLOURS[Math.max(0, lineIndex) % LINE_COLOURS.length]} projected={false} size={3} />
                  </>}
              </svg>
              {series.label}
            </li>
          );
        })}
        {hasProjection && <li><svg width="22" height="12" aria-hidden="true"><rect width="22" height="12" fill={`url(#${prefix}-hatch-0)`} stroke="var(--muted-foreground)" strokeDasharray="4 3" /></svg>Projected</li>}
      </ul>
      <button type="button" className="chart-table-toggle" aria-pressed={table} onClick={() => setTable(value => !value)}>Show as table</button>
      {table && (
        <div className="table-scroll">
          <table className="chart-table">
            <thead><tr><th>Date</th>{chart.series.map(series => <th key={series.id}>{series.label}</th>)}<th>Status</th></tr></thead>
            <tbody>
              {chart.points.map(row => (
                <tr key={row.date}>
                  <td>{row.date}</td>
                  {chart.series.map(series => <td key={series.id} className="money">{formatMoney(row.values[series.id] ?? '0', currency)}</td>)}
                  <td>{row.projected ? 'Projected' : 'Posted'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
