import { Plus, Trash2 } from 'lucide-react';
import { chartsEnabled } from '../../../../lib/features';
import { labelOf, labelWithin } from '../../../../lib/presentation';
import { newChartLineId, setOverview, toggleLinePosition } from '../../../../lib/presentation-edit';
import { Button } from '../../../ui/button';
import { DiagnosticText, useDiagnostics } from '../../diagnostics-context';
import { SectionCard, TextCell } from '../../ui';
import { useApply } from '../opening/fields';
import type { SectionProps } from '../types';
import { OrderedList } from './ordered';

export function OverviewCard({ presentation, names, display, readOnly, edit }: SectionProps) {
  const apply = useApply(edit);
  const overview = presentation?.overview ?? {};
  const positions = names?.positions ?? [];
  const options = positions.map(value => ({ value, label: labelWithin(display?.positions ?? [], presentation?.positions, value) }));
  // Until the author orders them, the featured positions are the engine's default; the first edit writes them out.
  const featured = overview.featured_positions ?? display?.overview.featured_positions ?? positions;
  const chart = overview.chart;
  const lines = chart?.lines ?? [];
  const areaCount = chart?.areas?.length ?? 0;
  const setLines = (next: typeof lines) => apply(p => setOverview(p, {
    chart: next.length || areaCount ? { ...(chart ?? { scales: 'shared' as const }), lines: next.length ? next : undefined } : undefined,
  }));
  const patchLine = (index: number, change: Partial<(typeof lines)[number]>) => setLines(lines.map((item, at) => at === index ? { ...item, ...change } : item));
  const dSummary = useDiagnostics('/overview/summary_position');
  // The chart-line editor follows the charts feature toggle (src/lib/features.ts), off by default.
  const charts = chartsEnabled();
  return <SectionCard title="Overview" tour="screen-overview" summary={charts ? 'The positions the account screen features, its summary and its chart.' : 'The positions the account screen features and its summary.'}>
    <div className="studio-panel-fields">
      <div className="studio-field"><span className="studio-field-label">Featured positions</span>
        <OrderedList label="Featured positions" tour="studio:overview:featured" items={featured} options={options} readOnly={readOnly} empty="No positions are featured."
          onChange={items => apply(p => setOverview(p, { featured_positions: items }))} />
        <DiagnosticText pointer="/overview/featured_positions" deep /></div>
      <div className="studio-field"><span className="studio-field-label">Summary position</span>
        <select aria-label="Summary position" data-tour="studio:overview:summary-position" value={overview.summary_position ?? ''} disabled={readOnly} {...dSummary.props}
          onChange={event => apply(p => setOverview(p, { summary_position: event.target.value || undefined }))}>
          <option value="">{display ? `Default (${labelOf(display.positions, display.overview.summary_position)})` : 'Default'}</option>
          {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
        <DiagnosticText pointer="/overview/summary_position" /></div>
      {names?.instalments && <div className="studio-field"><span className="studio-field-label">Summary instalment label</span>
        <TextCell label="Summary instalment label" tour="studio:overview:summary-instalment-label" value={overview.summary_instalment?.label ?? ''} readOnly={readOnly}
          pointer="/overview/summary_instalment/label"
          onCommit={value => apply(p => setOverview(p, { summary_instalment: value ? { label: value } : undefined }))} />
        <small className="studio-muted">A live account shows its next unposted instalment under this label, a forecast account its first.</small>
        <DiagnosticText pointer="/overview/summary_instalment" deep /></div>}
      {/* Off, a stored chart keeps its diagnostics in view, so a problem it has is not hidden. */}
      {!charts && <DiagnosticText pointer="/overview/chart" deep />}
      {charts && <div className="studio-field"><span className="studio-field-label">Chart</span>
        {lines.length === 0 && areaCount === 0 && <p className="studio-muted">No chart.</p>}
        {areaCount > 0 && <p className="studio-muted">{areaCount === 1 ? '1 area' : `${areaCount} areas`} in the chart.</p>}
        {lines.map((item, index) => {
          // A line sums one or more positions; a stored line without them shows none checked.
          const chosen = item.positions ?? [];
          const choices = [...options, ...chosen.filter(name => !positions.includes(name)).map(name => ({ value: name, label: name }))];
          return <div key={index} className="studio-chart-line">
            <div className="studio-chart-series">
              <TextCell label={`Label for line ${index + 1}`} value={item.label} readOnly={readOnly} pointer={`/overview/chart/lines/${index}/label`}
                onCommit={value => patchLine(index, { label: value || item.id })} />
              {!readOnly && <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove line ${index + 1}`}
                onClick={() => setLines(lines.filter((_, at) => at !== index))}><Trash2 /></Button>}
            </div>
            <div className="studio-check-row" role="group" aria-label={`Positions in line ${index + 1}`}>
              <span id={`line-${index}-hint`} className="sr-only">A line sums at least one position.</span>
              {choices.map(option => {
                const on = chosen.includes(option.value);
                return <label key={option.value} className="studio-check"><input type="checkbox" checked={on}
                  disabled={readOnly || (on && chosen.length === 1)}
                  aria-describedby={on && chosen.length === 1 ? `line-${index}-hint` : undefined}
                  onChange={event => patchLine(index, { positions: toggleLinePosition(chosen, option.value, event.target.checked, positions) })} />{option.label}</label>;
              })}
            </div>
            <DiagnosticText pointer={`/overview/chart/lines/${index}`} deep />
          </div>;
        })}
        {!readOnly && <div><Button type="button" variant="outline" size="sm" disabled={positions.length === 0}
          onClick={() => { const id = newChartLineId(chart); setLines([...lines, { id, label: id, positions: [positions[0]] }]); }}><Plus />Add line</Button></div>}
        <DiagnosticText pointer="/overview/chart" />
      </div>}
    </div>
  </SectionCard>;
}
