import { useEffect, useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { Diagnostic, PublishedAccountType } from '../../../account-api';
import { addRate, removeRate } from '../../../lib/configuration-edit';
import { rename, usesOf } from '../../../lib/configuration-rename';
import { fromRateTables, isRealDate, rateProblems, toRateTables, type RateTable, type RateVersion, type TierRow } from '../../../lib/rate-tables';
import { ratePreview } from '../../../lib/rate-preview';
import { Button } from '../../ui/button';
import { EditableTable, InlineName, SectionCard, TextCell, type Column } from '../ui';
import type { SectionProps } from './types';

/** Tier rows with each From following the previous To, so the grid can never have a gap. */
const chained = (tiers: TierRow[]): TierRow[] => tiers.map((row, i) => i === 0 ? row : { ...row, from: tiers[i - 1].to });
const latestVersion = (table: RateTable): RateVersion | undefined =>
  table.versions.filter(v => isRealDate(v.date)).reduce<RateVersion | undefined>((best, v) => !best || v.date > best.date ? v : best, undefined);
const today = () => new Date().toISOString().slice(0, 10);

function Preview({ table, base }: { table: RateTable; base?: { table?: RateTable; number: number } }) {
  const [balance, setBalance] = useState('1000');
  const [date, setDate] = useState(today);
  const found = ratePreview(table, balance, date);
  const earlier = base?.table ? ratePreview(base.table, balance, date) : undefined;
  return <aside className="studio-rate-preview" aria-label={'Preview of ' + table.name} data-tour={`rate:${table.name}:preview`}>
    <h3>Preview</h3>
    <label>Balance<input inputMode="decimal" value={balance} onChange={event => setBalance(event.target.value)} /></label>
    <label>On date<input inputMode="numeric" value={date} onChange={event => setDate(event.target.value)} /></label>
    <p role="status">
      {found ? <>Tier {found.tier} applies: {found.percent}% a year <small>(effective from {found.date})</small></>
        : 'No tier applies to that balance on that date.'}
    </p>
    {base && <p>Revision {base.number} on that date: {earlier ? earlier.percent + '%' : 'no rate'}</p>}
  </aside>;
}

type CardProps = {
  table: RateTable; index: number; props: SectionProps; base?: { table?: RateTable; number: number };
  problems: ReturnType<typeof rateProblems>; onTable(next: RateTable): void; onRename(to: string): string | undefined; onDelete(): void;
};

function RateCard({ table, index, props, base, problems, onTable, onRename, onDelete }: CardProps) {
  const { readOnly, configuration } = props;
  const [selected, setSelected] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [newDate, setNewDate] = useState('');
  const [dateProblem, setDateProblem] = useState<string>();
  const version = table.versions.find(v => v.date === selected) ?? latestVersion(table) ?? table.versions[table.versions.length - 1];
  const where = (row: number, key: string) => `/configuration/rates/${index}/tiers/${version?.date}/${row}/${key}`;
  const setTiers = (change: (tiers: TierRow[]) => TierRow[]) => onTable({
    ...table, versions: table.versions.map(v => v === version ? { ...v, tiers: change(v.tiers) } : v),
  });
  const patch = (row: number, key: keyof TierRow, value: string) => setTiers(tiers => chained(tiers.map((t, i) => i === row ? { ...t, [key]: value } : t)));

  const cancelAdd = () => { setAdding(false); setNewDate(''); setDateProblem(undefined); };
  const addDate = () => {
    const date = newDate.trim();
    if (!isRealDate(date)) return setDateProblem('Use a date like 2027-01-01.');
    if (table.versions.some(v => v.date === date)) return setDateProblem('That effective date already exists.');
    // The nearest earlier date is the natural starting point; with none earlier, the first date.
    const dated = table.versions.filter(v => isRealDate(v.date));
    const earlier = dated.filter(v => v.date < date).reduce<RateVersion | undefined>((best, v) => !best || v.date > best.date ? v : best, undefined);
    const from = earlier ?? dated.reduce<RateVersion | undefined>((best, v) => !best || v.date < best.date ? v : best, undefined);
    const tiers = from ? from.tiers.map(row => ({ ...row })) : [{ from: '0', to: '', percent: '' }];
    onTable({ ...table, versions: [...table.versions, { date, tiers }].sort((a, b) => a.date.localeCompare(b.date)) });
    setSelected(date); setAdding(false); setNewDate(''); setDateProblem(undefined);
  };
  const removeDate = () => {
    if (!version || table.versions.length < 2) return;
    if (!confirm(`Remove the effective date ${version.date} from ${table.name}?`)) return;
    onTable({ ...table, versions: table.versions.filter(v => v !== version) });
    setSelected(undefined);
  };

  const tour = (n: number, key: string) => `rate:${table.name}:tier:${n}:${key}`;
  const columns: Column<TierRow>[] = [
    { key: 'from', header: 'From', width: '30%', numeric: true, cell: (row, i) =>
      <TextCell label={`From of tier ${i + 1}`} mono inputMode="decimal" value={row.from} tour={tour(i + 1, 'from')}
        readOnly={readOnly || i > 0} pointer={where(i, 'from')} onCommit={value => patch(i, 'from', value.trim())} /> },
    { key: 'to', header: 'To', width: '30%', numeric: true, cell: (row, i) =>
      <TextCell label={`To of tier ${i + 1}`} mono inputMode="decimal" value={row.to} tour={tour(i + 1, 'to')}
        readOnly={readOnly} pointer={where(i, 'to')} onCommit={value => patch(i, 'to', value.trim())} /> },
    { key: 'rate', header: 'Rate % a year', width: '30%', numeric: true, cell: (row, i) =>
      <TextCell label={`Rate % a year of tier ${i + 1}`} mono inputMode="decimal" value={row.percent} tour={tour(i + 1, 'rate')}
        readOnly={readOnly} pointer={where(i, 'rate')} onCommit={value => patch(i, 'percent', value.trim())} /> },
  ];
  const uses = usesOf(configuration, 'rate', table.name);
  const removeTier = (row: number) => setTiers(tiers => {
    const kept = tiers.filter((_, i) => i !== row);
    // The first row keeps the lower bound the table started at.
    if (row === 0 && kept.length) kept[0] = { ...kept[0], from: tiers[0].from };
    return chained(kept);
  });

  const actions = readOnly ? undefined : <>
    <Button type="button" variant="outline" size="sm" disabled={uses.length > 0} title={uses.length ? 'Used by ' + uses.join(', ') : undefined}
      aria-label={'Delete ' + table.name} onClick={onDelete}>Delete</Button>
    {uses.length > 0 && <small className="studio-muted">Used by {uses.join(', ')}</small>}
  </>;
  return <SectionCard title={table.name} tour={`rate:${table.name}`} actions={actions}
    summary={<InlineName label={table.name} value={table.name} readOnly={readOnly} onRename={onRename} />}>
    <div className="studio-rate-body">
      <div className="studio-rate-main">
        <div role="tablist" aria-label={'Effective dates of ' + table.name} className="studio-rate-tabs">
          {table.versions.map(v => <button key={v.date} type="button" role="tab" aria-selected={v === version}
            data-tour={`rate:${table.name}:date:${v.date}`} onClick={() => setSelected(v.date)}>From {v.date}</button>)}
          {!readOnly && (adding
            ? <span className="studio-rate-add-date">
              <input aria-label="Effective from" inputMode="numeric" placeholder="2027-01-01" value={newDate} autoFocus
                aria-invalid={dateProblem ? true : undefined}
                onChange={event => { setNewDate(event.target.value); setDateProblem(undefined); }}
                onKeyDown={event => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); addDate(); }
                  if (event.key === 'Escape') cancelAdd();
                }}
                onBlur={cancelAdd} />
              {dateProblem && <small className="field-error" role="alert">{dateProblem}</small>}
            </span>
            : <Button type="button" variant="outline" size="sm" onClick={() => setAdding(true)}><Plus />Add effective date</Button>)}
        </div>
        {version
          ? <>
            <EditableTable label={`Tiers of ${table.name} from ${version.date}`} columns={columns} rows={version.tiers}
              rowKey={(_, i) => String(i)} readOnly={readOnly} empty="No tiers yet."
              rowMenu={(_, i) => [{ label: 'Remove tier', onSelect: () => removeTier(i), disabled: version.tiers.length < 2,
                reason: version.tiers.length < 2 ? 'A table needs a tier' : undefined }]} />
            {!readOnly && <div className="studio-table-add studio-rate-actions">
              <Button type="button" variant="outline" data-tour={`rate:${table.name}:add-tier`}
                onClick={() => setTiers(tiers => [...tiers, { from: tiers.length ? tiers[tiers.length - 1].to : '0', to: '', percent: '' }])}><Plus />Add tier</Button>
              <Button type="button" variant="ghost" size="sm" onClick={removeDate} disabled={table.versions.length < 2}
                title={table.versions.length < 2 ? 'A table needs at least one effective date' : undefined}><X />Remove effective date</Button>
            </div>}
          </>
          : <div className="studio-empty">No effective dates yet. Add one to define tiers.</div>}
        {problems.length > 0 && <div role="alert" className="notice error"><ul>
          {problems.map((problem, i) => <li key={i}>
            {[problem.date || 'No date', problem.row !== undefined ? 'tier ' + (problem.row + 1) : undefined].filter(Boolean).join(', ')}: {problem.message}
          </li>)}
        </ul></div>}
      </div>
      <Preview table={table} base={base} />
    </div>
  </SectionCard>;
}

export function RatesSection(props: SectionProps) {
  const { configuration, readOnly, edit, api, draft, report } = props;
  const derived = useMemo(() => toRateTables(configuration.rates), [configuration.rates]);
  // Tables with problems stay as typed, so half-entered values are not lost; they reach the configuration once they are sound.
  const [typed, setTyped] = useState<Record<string, RateTable>>({});
  const shown = derived.map(table => typed[table.name] ?? table);
  const signature = JSON.stringify(shown);
  const typedNames = Object.keys(typed).join('|');
  const problems = useMemo(() => (JSON.parse(signature) as RateTable[]).map(table => rateProblems([table])), [signature]);
  // Only tables with uncommitted rows are reported: the engine has not seen them. A stored table is the engine's to count.
  const reported = useMemo<Diagnostic[]>(() => (JSON.parse(signature) as RateTable[]).flatMap((table, index) =>
    typedNames.split('|').includes(table.name) ? problems[index].map(problem => ({
      path: `/configuration/rates/${index}/tiers/${problem.date ?? ''}${problem.row !== undefined ? '/' + problem.row : ''}${problem.field ? '/' + problem.field : ''}`,
      code: 'rate_invalid',
      message: [problem.date, problem.row !== undefined ? 'tier ' + (problem.row + 1) : undefined, problem.message].filter(Boolean).join(', '),
    })) : []), [signature, typedNames, problems]);

  const [base, setBase] = useState<PublishedAccountType>();
  const baseRevision = draft?.origin === 'edit' ? draft.base_revision : undefined;
  useEffect(() => {
    if (!baseRevision) return setBase(undefined);
    let active = true;
    api.getType(baseRevision).then(found => { if (active) setBase(found); }, () => { if (active) setBase(undefined); });
    return () => { active = false; };
  }, [api, baseRevision]);
  const baseTables = useMemo(() => base ? toRateTables(base.configuration.rates) : [], [base]);

  // The workspace counts these in the Rates nav item even before the engine has looked at the draft.
  useEffect(() => report?.('rates', reported), [reported, report]);
  useEffect(() => () => report?.('rates', []), [report]);

  const setTable = (index: number, next: RateTable) => {
    const name = derived[index].name;
    if (rateProblems([next]).length) return setTyped(current => ({ ...current, [name]: next }));
    setTyped(current => { const { [name]: _gone, ...rest } = current; return rest; });
    edit(c => ({ configuration: { ...c, rates: c.rates.map((rate, i) => i === index ? fromRateTables([next])[0] as typeof rate : rate) } }));
  };
  const renameTable = (index: number) => (to: string) => {
    const from = derived[index].name;
    const attempt = rename(configuration, props.presentation, 'rate', from, to);
    if ('problem' in attempt) return attempt.problem;
    setTyped(current => {
      if (!(from in current)) return current;
      const { [from]: moved, ...rest } = current;
      return { ...rest, [to]: { ...moved, name: to } };
    });
    edit((c, p) => { const next = rename(c, p, 'rate', from, to); return 'problem' in next ? { configuration: c, presentation: p } : next; });
    return undefined;
  };
  const deleteTable = (index: number) => {
    const name = derived[index].name;
    setTyped(current => { const { [name]: _gone, ...rest } = current; return rest; });
    edit(c => ({ configuration: removeRate(c, index) }));
  };

  return <>
    {shown.map((table, index) => <RateCard key={derived[index].name} table={table} index={index} props={props} problems={problems[index]}
      base={draft?.origin === 'edit' && base ? { table: baseTables.find(t => t.name === table.name), number: base.number } : undefined}
      onTable={next => setTable(index, next)} onRename={renameTable(index)} onDelete={() => deleteTable(index)} />)}
    {!readOnly && <SectionCard title="Add rate table" summary="A rate table is a named set of tiers by effective date. Rules read it, for example to price interest by balance.">
      <div className="studio-empty"><Button type="button" variant="outline" onClick={() => edit(c => ({ configuration: addRate(c) }))}><Plus />Add rate table</Button></div>
    </SectionCard>}
    {readOnly && shown.length === 0 && <SectionCard title="Rates" empty="This Account Type has no rate tables." />}
  </>;
}
