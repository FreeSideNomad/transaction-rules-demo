import { useEffect, useState, type ReactNode } from 'react';
import { removeName, addName, setReplayMinimum, setSettings, type NameListKey } from '../../../lib/configuration-edit';
import { rename, usesOf, type NameKind } from '../../../lib/configuration-rename';
import { duplicateNameProblem } from '../../../lib/studio-drafts';
import { UNITS, emptyDocument, prune, type Label, type Presentation } from '../../../lib/presentation-doc';
import { setAccountType, setLabel, type LabelKind } from '../../../lib/presentation-edit';
import { DiagnosticBadge, EditableTable, InlineName, SectionCard, TextCell, type Column } from '../ui';
import type { SectionProps } from './types';

type Kind = Extract<NameKind, 'position' | 'property' | 'date'>;
const LISTS: Record<Kind, { list: NameListKey; labels: LabelKind; title: string; add: string }> = {
  position: { list: 'positions', labels: 'positions', title: 'Positions', add: 'Add position' },
  property: { list: 'properties', labels: 'properties', title: 'Properties', add: 'Add property' },
  date: { list: 'dates', labels: 'dates', title: 'Dates', add: 'Add date' },
};

const labelOf = (p: Presentation | undefined, kind: LabelKind, name: string): Label | undefined => p?.[kind]?.[name];
const dropLabel = (p: Presentation | undefined, kind: LabelKind, name: string): Presentation | undefined => {
  if (!p?.[kind]) return p;
  const { [name]: _gone, ...rest } = p[kind];
  return prune({ ...p, [kind]: rest });
};

/** A whole number, or nothing at all, typed into a text cell. */
const whole = (text: string) => /^\d+$/.test(text.trim()) ? Number(text.trim()) : undefined;

function Field({ title, problem, children }: { title: string; problem?: string; children: ReactNode }) {
  return <div className="studio-field"><span className="studio-field-label">{title}</span>{children}
    {problem && <small className="field-error" role="alert">{problem}</small>}</div>;
}

function Identity({ configuration: c, presentation: p, readOnly, edit, draft, api }: SectionProps) {
  const [problems, setProblems] = useState<Record<string, string | undefined>>({});
  const setProblem = (key: string, problem?: string) => setProblems(previous => ({ ...previous, [key]: problem }));
  const label = (patch: Partial<Label>) => edit((cc, pp) => ({ configuration: cc, presentation: setAccountType(pp ?? emptyDocument, patch) }));
  const number = (key: 'version' | 'max_back_value_days') => (text: string) => {
    const value = text.trim() === '' ? null : whole(text);
    if (value === undefined) return setProblem(key, 'Enter a whole number.');
    setProblem(key); edit(cc => ({ configuration: setSettings(cc, { [key]: value }) }));
  };
  const versions = (text: string) => {
    const parts = text.split(',').map(part => part.trim()).filter(Boolean);
    const list = parts.map(whole);
    if (list.some(item => item === undefined)) return setProblem('compatible', 'Enter whole numbers separated by commas.');
    setProblem('compatible');
    edit(cc => ({ configuration: setSettings(cc, { compatible_versions: parts.length ? list as number[] : null }) }));
  };
  const ro = readOnly;
  // A new or copied draft names a new lineage, so its name must not match one that exists.
  const [lineages, setLineages] = useState<string[]>();
  const naming = !!draft && draft.origin !== 'edit';
  useEffect(() => {
    if (!naming) return;
    let active = true;
    api.listTypes().then(list => { if (active) setLineages([...new Set(list.map(type => type.lineage))]); }, () => undefined);
    return () => { active = false; };
  }, [api, naming]);
  const nameProblem = naming && lineages ? duplicateNameProblem(c.name, lineages) : undefined;
  return <SectionCard title="Identity" summary="What this Account Type is called, and which versions it works with.">
    <div className="studio-fields">
      <Field title="Name" problem={nameProblem}>
        <TextCell label="Name" mono value={c.name} pointer="/configuration/name" readOnly={ro || draft?.origin === 'edit'}
          onCommit={name => edit(cc => ({ configuration: { ...cc, name } }))} />
      </Field>
      <Field title="Label"><TextCell label="Label" value={p?.account_type?.label ?? ''} readOnly={ro}
        pointer="/account_type/label" onCommit={value => label({ label: value || undefined })} /></Field>
      <Field title="Description"><TextCell label="Description" value={p?.account_type?.description ?? ''} readOnly={ro}
        pointer="/account_type/description" onCommit={value => label({ description: value || undefined })} /></Field>
      <Field title="Version" problem={problems.version}><TextCell label="Version" inputMode="numeric" value={c.version == null ? '' : String(c.version)}
        readOnly={ro} pointer="/configuration/version" onCommit={number('version')} /></Field>
      <Field title="Compatible versions" problem={problems.compatible}><TextCell label="Compatible versions"
        value={(c.compatible_versions ?? []).join(', ')} readOnly={ro} pointer="/configuration/compatible_versions" onCommit={versions} /></Field>
      <Field title="Max back-value days" problem={problems.max_back_value_days}><TextCell label="Max back-value days" inputMode="numeric"
        value={c.max_back_value_days == null ? '' : String(c.max_back_value_days)} readOnly={ro}
        pointer="/configuration/max_back_value_days" onCommit={number('max_back_value_days')} /></Field>
    </div>
  </SectionCard>;
}

function NamesTable({ kind, units, replayMinimum, props }: { kind: Kind; units: boolean; replayMinimum?: boolean; props: SectionProps }) {
  const { configuration: c, presentation: p, readOnly, edit } = props;
  const { list, labels, title, add } = LISTS[kind];
  const names = c[list];
  const patchLabel = (name: string, patch: Partial<Label>) =>
    edit((cc, pp) => ({ configuration: cc, presentation: setLabel(pp ?? emptyDocument, labels, name, patch) }));
  const onRename = (from: string) => (to: string) => {
    const attempt = rename(c, p, kind, from, to);
    if ('problem' in attempt) return attempt.problem;
    edit((cc, pp) => {
      const next = rename(cc, pp, kind, from, to);
      return 'problem' in next ? { configuration: cc, presentation: pp } : next;
    });
    return undefined;
  };
  const remove = (name: string, index: number) => edit((cc, pp) => {
    const configuration = kind === 'position' ? setReplayMinimum(removeName(cc, list, index), name, undefined) : removeName(cc, list, index);
    return { configuration, presentation: dropLabel(pp, labels, name) };
  });
  const columns: Column<string>[] = [
    { key: 'name', header: 'Name', width: '26%', cell: (name, index) => <>
      <InlineName label={name} value={name} readOnly={readOnly} onRename={onRename(name)} />
      <DiagnosticBadge pointer={`/configuration/${list}/${index}`} />
    </> },
    { key: 'label', header: 'Label', width: '30%', cell: name =>
      <TextCell label={'Label of ' + name} value={labelOf(p, labels, name)?.label ?? ''} readOnly={readOnly}
        pointer={`/${labels}/${name}/label`} onCommit={value => patchLabel(name, { label: value || undefined })} /> },
    ...(units ? [{ key: 'unit', header: 'Unit', width: '16%', cell: (name: string) => readOnly
      ? <span>{labelOf(p, labels, name)?.unit ?? ''}</span>
      : <select aria-label={'Unit of ' + name} value={labelOf(p, labels, name)?.unit ?? ''}
        onChange={event => patchLabel(name, { unit: (event.target.value || undefined) as Label['unit'] })}>
        <option value="">Default</option>{UNITS.map(unit => <option key={unit} value={unit}>{unit}</option>)}
      </select> }] : []),
    ...(replayMinimum ? [{ key: 'replay', header: 'Replay minimum', width: '18%', numeric: true, cell: (name: string) =>
      <TextCell label={'Replay minimum of ' + name} mono inputMode="decimal" value={c.replay_minimums?.[name] ?? ''} readOnly={readOnly}
        pointer={`/configuration/replay_minimums/${name}`} onCommit={value => edit(cc => ({ configuration: setReplayMinimum(cc, name, value.trim() || undefined) }))} /> }] : []),
  ];
  return <SectionCard title={title} summary={`${names.length} defined`}>
    <EditableTable label={title} columns={columns} rows={names} rowKey={name => name} rowTour={name => `${kind}:${name}`}
      readOnly={readOnly} addLabel={add} empty={`No ${title.toLowerCase()} yet.`}
      onAdd={() => edit(cc => ({ configuration: addName(cc, list) }))}
      rowMenu={(name, index) => {
        const uses = usesOf(c, kind, name);
        return [{ label: 'Delete', onSelect: () => remove(name, index), disabled: uses.length > 0,
          reason: uses.length ? 'Used by ' + uses.join(', ') : undefined }];
      }} />
  </SectionCard>;
}

export function OverviewSection(props: SectionProps) {
  return <>
    <Identity {...props} />
    <NamesTable kind="position" units replayMinimum props={props} />
    <NamesTable kind="property" units props={props} />
    <NamesTable kind="date" units={false} props={props} />
  </>;
}
