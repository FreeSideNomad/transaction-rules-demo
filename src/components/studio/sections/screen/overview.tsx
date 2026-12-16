import { Plus, Trash2 } from 'lucide-react';
import { labelOf, labelWithin } from '../../../../lib/presentation';
import { setOverview } from '../../../../lib/presentation-edit';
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
  const series = overview.chart?.series ?? [];
  const setSeries = (next: typeof series) => apply(p => setOverview(p, { chart: next.length ? { series: next } : undefined }));
  const patchSeries = (index: number, change: Partial<(typeof series)[number]>) => setSeries(series.map((item, at) => at === index ? { ...item, ...change } : item));
  const dSummary = useDiagnostics('/overview/summary_position');
  return <SectionCard title="Overview" tour="screen-overview" summary="The positions the account screen features, its summary and its chart.">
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
      <div className="studio-field"><span className="studio-field-label">Chart</span>
        {series.length === 0 && <p className="studio-muted">No chart.</p>}
        {series.map((item, index) => <div key={index} className="studio-chart-series">
          <select aria-label={`Position for series ${index + 1}`} value={item.position} disabled={readOnly}
            onChange={event => patchSeries(index, { position: event.target.value })}>
            {(options.some(option => option.value === item.position) ? options : [...options, { value: item.position, label: item.position }])
              .map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
          <TextCell label={`Label for series ${index + 1}`} value={item.label ?? ''} readOnly={readOnly} pointer={`/overview/chart/series/${index}/label`}
            onCommit={value => patchSeries(index, { label: value || undefined })} />
          {!readOnly && <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove series ${index + 1}`}
            onClick={() => setSeries(series.filter((_, at) => at !== index))}><Trash2 /></Button>}
          <DiagnosticText pointer={`/overview/chart/series/${index}`} deep />
        </div>)}
        {!readOnly && <div><Button type="button" variant="outline" size="sm" disabled={positions.length === 0}
          onClick={() => setSeries([...series, { position: positions[0] }])}><Plus />Add series</Button></div>}
      </div>
    </div>
  </SectionCard>;
}
