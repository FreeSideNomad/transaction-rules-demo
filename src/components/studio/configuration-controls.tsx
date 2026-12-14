import type { Timing } from '../../lib/configuration-doc';

export const TIMINGS: { value: Timing; label: string }[] = [{ value: 'StartOfDay', label: 'Start of day' }, { value: 'EndOfDay', label: 'End of day' }];

/** A select that keeps a value that is no longer among the options, so nothing is silently rewritten. */
export function Choice({ label, value, options, onChange, disabled, props }: {
  label: string; value: string; options: { value: string; label?: string }[]; onChange: (value: string) => void; disabled: boolean; props?: object;
}) {
  const all = options.some(option => option.value === value) ? options : [{ value }, ...options];
  return <select aria-label={label} value={value} disabled={disabled} {...props} onChange={event => onChange(event.target.value)}>
    {all.map(option => <option key={option.value} value={option.value}>{option.label ?? option.value}</option>)}
  </select>;
}
