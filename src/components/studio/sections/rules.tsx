import { useRef, useState, type ReactNode } from 'react';
import { DropdownMenu } from 'radix-ui';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { Op, Rule, Timing, TransactionType } from '../../../lib/configuration-doc';
import { addItem, removeItem, setRules, setValidations, updateItem, type ListKey } from '../../../lib/configuration-edit';
import { chipSegments } from '../../../lib/expression-chips';
import { rename, transactionTypeUses, type NameKind } from '../../../lib/configuration-rename';
import { emptyDocument, type Presentation } from '../../../lib/presentation-doc';
import { moveItem, setTransactionLabel } from '../../../lib/presentation-edit';
import { Button } from '../../ui/button';
import { useDiagnostics } from '../diagnostics-context';
import { ExpressionField } from '../expression-field';
import { DiagnosticBadge, EditableTable, InlineName, SectionCard, DetailsModal, TextCell, type Column } from '../ui';
import { settled, useDriver } from '../tour-drivers';
import type { SectionProps } from './types';

const OPS: Op[] = ['Credit', 'Debit', 'Set'];
const TIMINGS: [Timing, string][] = [['StartOfDay', 'start of day'], ['EndOfDay', 'end of day']];
type Panel = { kind: 'type' | 'scheduled' | 'triggered'; name: string };
type RuleKind = 'scheduled' | 'triggered';
const LIST: Record<RuleKind, ListKey> = { scheduled: 'scheduled_transactions', triggered: 'triggered_transactions' };

function Choice({ label, value, options, onChange, disabled, pointer, tour }:
  { label: string; value: string; options: [string, string][]; onChange: (v: string) => void; disabled?: boolean; pointer?: string; tour?: string }) {
  const { props } = useDiagnostics(pointer);
  return <>
    <select aria-label={label} data-tour={tour} value={value} disabled={disabled} {...props} onChange={event => onChange(event.target.value)}>
      {!options.some(([v]) => v === value) && <option value={value}>{value}</option>}
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </select>
    {pointer && <DiagnosticBadge pointer={pointer} />}
  </>;
}

function Field({ title, children }: { title: string; children: ReactNode }) {
  return <div className="studio-field"><span className="studio-field-label">{title}</span>{children}</div>;
}

export function RulesSection(props: SectionProps) {
  const { configuration: c, presentation: p, names, readOnly, edit, api } = props;
  const [panel, setPanel] = useState<Panel>();
  const [kindFilter, setKindFilter] = useState<'all' | RuleKind>('all');
  const [typeFilter, setTypeFilter] = useState('');

  const typeLabel = (name: string) => p?.transaction_types?.[name]?.label || name;
  const typeOptions = c.transaction_types.map((t): [string, string] => [t.name, typeLabel(t.name)]);
  const patchLabel = (name: string, patch: { label?: string; accrual?: boolean }) =>
    edit((cc, pp) => ({ configuration: cc, presentation: setTransactionLabel(pp ?? emptyDocument, name, patch) }));
  const renameAs = (kind: NameKind, from: string) => (to: string) => {
    const attempt = rename(c, p, kind, from, to);
    if ('problem' in attempt) return attempt.problem;
    edit((cc, pp) => { const next = rename(cc, pp, kind, from, to); return 'problem' in next ? { configuration: cc, presentation: pp } : next; });
    setPanel(current => current && current.name === from ? { ...current, name: to } : current);
    return undefined;
  };
  const typeUses = (name: string) => transactionTypeUses(c, p, name);
  const deleteType = (name: string, index: number) => {
    if (panel?.name === name) setPanel(undefined);
    edit((cc, pp) => {
      const labels = pp?.transaction_types;
      const rest = labels && Object.fromEntries(Object.entries(labels).filter(([key]) => key !== name));
      return { configuration: removeItem(cc, 'transaction_types', index),
        presentation: pp && rest ? { ...pp, transaction_types: Object.keys(rest).length ? rest : undefined } as Presentation : pp };
    });
  };

  const typeColumns: Column<TransactionType>[] = [
    { key: 'name', header: 'Name', width: '22%', cell: t => <InlineName label={t.name} value={t.name} tour={`transaction-type:${t.name}:name`} readOnly={readOnly} onRename={renameAs('transaction_type', t.name)} /> },
    { key: 'label', header: 'Label', width: '28%', cell: t => <TextCell label={'Label of ' + t.name} tour={`transaction-type:${t.name}:label`} readOnly={readOnly}
      value={p?.transaction_types?.[t.name]?.label ?? ''} pointer={`/transaction_types/${t.name}/label`}
      onCommit={value => patchLabel(t.name, { label: value || undefined })} /> },
    { key: 'accrual', header: 'Accrual', width: '12%', cell: t => <label className="studio-check-cell"><input type="checkbox" aria-label={'Accrual of ' + t.name} data-tour={`transaction-type:${t.name}:accrual`} disabled={readOnly}
      checked={Boolean(p?.transaction_types?.[t.name]?.accrual)} onChange={event => patchLabel(t.name, { accrual: event.target.checked || undefined })} /></label> },
    { key: 'outside', header: 'Posted from outside', width: '20%', cell: t => <span>{names ? (names.externalTypes.includes(t.name) ? 'Yes' : 'No') : ''}</span> },
    { key: 'details', header: 'Details', width: '12%', cell: t => <Button type="button" variant="outline" size="sm" aria-label={'Details of ' + t.name} data-tour={`transaction-type:${t.name}:details`}
      onClick={() => setPanel({ kind: 'type', name: t.name })}>Details</Button> },
  ];

  const summary = (expression: string) => {
    const text = chipSegments(expression, { ...c, rates: c.rates.map(r => r.name) }, (kind, name) => p?.[kind === 'position' ? 'positions' : kind === 'property' ? 'properties' : 'dates']?.[name]?.label)
      .map(part => part.kind === 'text' ? part.text : part.label).join('').replace(/\s+/g, ' ').trim();
    return text.length > 60 ? text.slice(0, 57) + '…' : text;
  };
  const cards = [
    ...(kindFilter === 'triggered' ? [] : c.scheduled_transactions.map((item, index) => ({ kind: 'scheduled' as const, index, name: item.name, types: [item.transaction_type],
      text: `Every ${item.schedule}, ${TIMINGS.find(([v]) => v === item.timing)?.[1] ?? item.timing} → post ${typeLabel(item.transaction_type)} of ${summary(item.amount_expression)}` }))),
    ...(kindFilter === 'scheduled' ? [] : c.triggered_transactions.map((item, index) => ({ kind: 'triggered' as const, index, name: item.name, types: [item.trigger, item.generated],
      text: `When ${typeLabel(item.trigger)} → post ${typeLabel(item.generated)}` }))),
  ].filter(card => !typeFilter || card.types.includes(typeFilter));

  const addRule = (kind: RuleKind) => {
    // The name is taken in the same update that adds the rule, so both agree whatever else changed.
    let name = '';
    edit(cc => { const next = addItem(cc, LIST[kind]); name = next[LIST[kind]][next[LIST[kind]].length - 1].name; return { configuration: next }; });
    setPanel({ kind, name });
  };

  // As if the rule were opened and its amount committed: the panel shows it, and the change goes through the same update.
  const current = useRef(c);
  current.current = c;
  useDriver('setRuleAmount', async (rule, expression) => {
    const kind = (['scheduled', 'triggered'] as const).find(k => current.current[LIST[k]].some(item => item.name === rule));
    if (!kind) throw new Error(`setRuleAmount: there is no rule called ${rule}.`);
    const index = current.current[LIST[kind]].findIndex(item => item.name === rule);
    setPanel({ kind, name: rule });
    edit(cc => ({ configuration: kind === 'scheduled' ? updateItem(cc, 'scheduled_transactions', index, { amount_expression: expression })
      : updateItem(cc, 'triggered_transactions', index, { amount_expression: expression }) }));
    await settled(() => (current.current[LIST[kind]][index] as { amount_expression: string }).amount_expression === expression);
  });

  const body = () => {
    if (!panel) return null;
    if (panel.kind === 'type') {
      const index = c.transaction_types.findIndex(t => t.name === panel.name);
      return index >= 0 ? <TypePanel {...props} index={index} /> : null;
    }
    const list = LIST[panel.kind];
    const index = c[list].findIndex(t => t.name === panel.name);
    if (index < 0) return null;
    const base = `/configuration/${list}/${index}`;
    const item = c[list][index] as unknown as Record<string, string>;
    const patch = (change: Record<string, string>) => edit(cc => ({ configuration: updateItem(cc, list, index, change as never) }));
    return <div className="studio-panel-fields">
      <Field title="Name"><InlineName label={item.name} value={item.name} tour={`rule:${item.name}:name`} readOnly={readOnly}
        onRename={renameAs(panel.kind === 'scheduled' ? 'scheduled_transaction' : 'triggered_transaction', item.name)} /></Field>
      {panel.kind === 'scheduled' ? <>
        <Field title="Schedule"><Choice label="Schedule" tour={`rule:${item.name}:schedule`} value={item.schedule} options={c.schedule_types.map((s): [string, string] => [s.name, s.name])}
          disabled={readOnly} pointer={base + '/schedule'} onChange={schedule => patch({ schedule })} /></Field>
        <Field title="Timing"><Choice label="Timing" tour={`rule:${item.name}:timing`} value={item.timing} options={TIMINGS} disabled={readOnly} pointer={base + '/timing'}
          onChange={timing => patch({ timing })} /></Field>
        <Field title="Posts"><Choice label="Posts" tour={`rule:${item.name}:posts`} value={item.transaction_type} options={typeOptions} disabled={readOnly}
          pointer={base + '/transaction_type'} onChange={transaction_type => patch({ transaction_type })} /></Field>
      </> : <>
        <Field title="Trigger"><Choice label="Trigger" tour={`rule:${item.name}:trigger`} value={item.trigger} options={typeOptions} disabled={readOnly}
          pointer={base + '/trigger'} onChange={trigger => patch({ trigger })} /><DiagnosticBadge pointer={base} /></Field>
        <Field title="Posts"><Choice label="Posts" tour={`rule:${item.name}:posts`} value={item.generated} options={typeOptions} disabled={readOnly}
          pointer={base + '/generated'} onChange={generated => patch({ generated })} /></Field>
      </>}
      <Field title="Amount"><ExpressionField label={'Amount of ' + item.name} value={item.amount_expression} readOnly={readOnly}
        place={panel.kind === 'scheduled' ? 'scheduled_amount' : 'triggered_amount'} pointer={base + '/amount_expression'}
        tour={`rule:${item.name}:amount`} configuration={c} presentation={p} api={api} onCommit={amount_expression => patch({ amount_expression })} /></Field>
      {!readOnly && <Button type="button" variant="outline" size="sm" onClick={() => { setPanel(undefined); edit(cc => ({ configuration: removeItem(cc, list, index) })); }}>
        <Trash2 />Delete rule {item.name}</Button>}
    </div>;
  };
  const title = !panel ? 'Details' : panel.kind === 'type' ? 'Transaction type ' + panel.name : 'Rule ' + panel.name;

  return <>
    <SectionCard title="Transaction types" tour="transaction-types" summary="What can be posted, which positions it moves, and what must hold for it.">
      <EditableTable label="Transaction types" columns={typeColumns} rows={c.transaction_types} rowKey={(_, i) => String(i)}
        rowTour={t => 'transaction-type:' + t.name} readOnly={readOnly} empty="No transaction types yet." addLabel="Add transaction type" addTour="transaction-types:add"
        onAdd={() => edit(cc => ({ configuration: addItem(cc, 'transaction_types') }))}
        rowMenu={(t, i) => [{ label: 'Delete', disabled: typeUses(t.name).length > 0, reason: 'Used by ' + typeUses(t.name).join(', '),
          onSelect: () => deleteType(t.name, i) }]} />
    </SectionCard>
    <SectionCard title="Rules" tour="rules" summary="What posts on its own: on a schedule, or when another transaction posts."
      actions={<>
        <select aria-label="Show rules of kind" value={kindFilter} onChange={event => setKindFilter(event.target.value as 'all' | RuleKind)}>
          <option value="all">All kinds</option><option value="scheduled">Scheduled</option><option value="triggered">Triggered</option>
        </select>
        <select aria-label="Show rules of transaction type" value={typeFilter} onChange={event => setTypeFilter(event.target.value)}>
          <option value="">All transaction types</option>{typeOptions.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
        </select>
        {!readOnly && <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild><Button type="button" variant="outline" data-tour="studio:add-rule"><Plus />Add rule</Button></DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content className="studio-menu" align="end" sideOffset={4}>
              <DropdownMenu.Item className="studio-menu-item" data-tour="studio:add-rule:scheduled" onSelect={() => addRule('scheduled')}>Scheduled</DropdownMenu.Item>
              <DropdownMenu.Item className="studio-menu-item" data-tour="studio:add-rule:triggered" onSelect={() => addRule('triggered')}>Triggered</DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>}
      </>}>
      {cards.length === 0 ? <div className="studio-empty">No rules{kindFilter !== 'all' || typeFilter ? ' match these filters' : ' yet'}.</div>
        : <ul className="studio-rule-cards">{cards.map(card => <li key={card.kind + card.name}>
          <button type="button" className="studio-rule-card" data-tour={'rule:' + card.name} aria-label={`Rule ${card.name}: ${card.text}`}
            onClick={() => setPanel({ kind: card.kind, name: card.name })}>
            <strong className="mono">{card.name}</strong><span>{card.text}</span><small className="studio-muted">{card.kind === 'scheduled' ? 'Scheduled' : 'Triggered'}</small>
          </button></li>)}</ul>}
    </SectionCard>
    <DetailsModal title={title} open={Boolean(panel) && body() !== null} onClose={() => setPanel(undefined)}>{body()}</DetailsModal>
  </>;
}

function TypePanel(props: SectionProps & { index: number }) {
  const { configuration: c, presentation, readOnly, edit, api, index } = props;
  const type = c.transaction_types[index];
  const base = `/configuration/transaction_types/${index}`;
  const patch = (change: Partial<TransactionType>) => edit(cc => ({ configuration: updateItem(cc, 'transaction_types', index, change) }));
  const validations = type.validations ?? [];
  const setRule = (at: number, next: [Op, string]) => edit(cc => ({ configuration: setRules(cc, index, type.rules.map((r, i) => i === at ? next : r)) }));
  const setValidation = (at: number, change: Partial<Rule>) =>
    edit(cc => ({ configuration: setValidations(cc, index, validations.map((r, i) => i === at ? { ...r, ...change } : r)) }));
  const internal = useDiagnostics(base + '/internal');
  return <div className="studio-panel-fields">
    <h3>Position rules</h3>
    {type.rules.map(([op, position], at) => <div className="studio-rule-row" key={at}>
      <Choice label={`Operation of rule ${at + 1}`} tour={`transaction-type:${type.name}:rule:${at + 1}:op`} value={op} options={OPS.map((o): [string, string] => [o, o])} disabled={readOnly} onChange={value => setRule(at, [value as Op, position])} />
      <Choice label={`Position of rule ${at + 1}`} tour={`transaction-type:${type.name}:rule:${at + 1}:position`} value={position} options={c.positions.map((n): [string, string] => [n, presentation?.positions?.[n]?.label || n])}
        disabled={readOnly} pointer={`${base}/rules/${at}/1`} onChange={value => setRule(at, [op, value])} />
      {!readOnly && <>
        <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move rule ${at + 1} up`} disabled={at === 0}
          onClick={() => edit(cc => ({ configuration: setRules(cc, index, moveItem(type.rules, at, -1)) }))}><ArrowUp /></Button>
        <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move rule ${at + 1} down`} disabled={at === type.rules.length - 1}
          onClick={() => edit(cc => ({ configuration: setRules(cc, index, moveItem(type.rules, at, 1)) }))}><ArrowDown /></Button>
        <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove rule ${at + 1}`}
          onClick={() => edit(cc => ({ configuration: setRules(cc, index, type.rules.filter((_, i) => i !== at)) }))}><Trash2 /></Button>
      </>}
    </div>)}
    <DiagnosticBadge pointer={base + '/rules'} />
    {!readOnly && <Button type="button" variant="outline" size="sm" data-tour={`transaction-type:${type.name}:add-rule`} onClick={() => edit(cc => ({ configuration: setRules(cc, index, [...type.rules, ['Credit', c.positions[0] ?? '']]) }))}>
      <Plus />Add position rule</Button>}
    <h3>Validations</h3>
    {validations.map((rule, at) => <div className="studio-validation" key={at}>
      <TextCell label={`Name of validation ${at + 1}`} value={rule.name} readOnly={readOnly} pointer={`${base}/validations/${at}/name`} onCommit={name => setValidation(at, { name })} />
      <TextCell label={`Reason of validation ${at + 1}`} value={rule.reason} readOnly={readOnly} pointer={`${base}/validations/${at}/reason`} onCommit={reason => setValidation(at, { reason })} />
      <ExpressionField label={`Expression of validation ${at + 1}`} value={rule.expression} readOnly={readOnly} place="validation"
        pointer={`${base}/validations/${at}/expression`} configuration={c} presentation={presentation} api={api} onCommit={expression => setValidation(at, { expression })} />
      {!readOnly && <Button type="button" variant="ghost" size="sm" aria-label={`Remove validation ${at + 1}`}
        onClick={() => edit(cc => ({ configuration: setValidations(cc, index, validations.filter((_, i) => i !== at)) }))}><Trash2 />Remove</Button>}
    </div>)}
    {!readOnly && <Button type="button" variant="outline" size="sm" onClick={() => edit(cc => ({ configuration: setValidations(cc, index, [...validations, { name: 'validation' + (validations.length + 1), reason: '', expression: 'true' }]) }))}>
      <Plus />Add validation</Button>}
    <h3>Behaviour</h3>
    <label className="studio-check"><input type="checkbox" checked={Boolean(type.maximum_precision)} data-tour={`transaction-type:${type.name}:maximum-precision`} disabled={readOnly}
      onChange={event => patch({ maximum_precision: event.target.checked || undefined })} />Maximum precision</label>
    <label className="studio-check"><input type="checkbox" checked={Boolean(type.frozen)} disabled={readOnly}
      onChange={event => patch({ frozen: event.target.checked || undefined })} />Frozen</label>
    <label className="studio-check"><input type="checkbox" checked={Boolean(type.internal)} disabled={readOnly} {...internal.props}
      onChange={event => patch({ internal: event.target.checked || undefined })} />Internal</label>
    <DiagnosticBadge pointer={base + '/internal'} />
  </div>;
}
