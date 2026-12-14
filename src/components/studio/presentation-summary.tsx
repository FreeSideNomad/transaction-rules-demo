import type { PublishedAccountType } from '../../account-api';
import { propertyLabel, originLabels, positionLabel, transactionLabel } from '../../lib/presentation';
import { contextOf, describeRecipe } from '../../lib/recipe-summary';

const dash = '—';

function Table({ caption, head, rows }: { caption: string; head: string[]; rows: React.ReactNode[][] }) {
  return <div className="table-scroll"><table>
    <caption>{caption}</caption>
    <thead><tr>{head.map(name => <th key={name}>{name}</th>)}</tr></thead>
    <tbody>{rows.map((cells, index) => <tr key={index}>{cells.map((cell, at) => <td key={at}>{cell}</td>)}</tr>)}</tbody>
  </table></div>;
}

function Opening({ revision }: { revision: PublishedAccountType }) {
  const { display } = revision;
  const recipe = describeRecipe(display.opening, contextOf(display));
  return <section className="panel">
    <div className="panel-head"><h2>Opening</h2></div>
    <div className="panel-body">
      <p>{recipe.offers}</p>
      {recipe.asks.length > 0 && <p>Asks for: {recipe.asks.join(', ')}.</p>}
      {recipe.sets.length > 0 && <p>Sets: {recipe.sets.join('; ')}.</p>}
      {recipe.transaction && <p>Opening transaction: {recipe.transaction}.</p>}
      {recipe.then.length > 0 && <p>Then: {recipe.then.join('; ')}.</p>}
      {recipe.sections.length > 0 && <p>Form sections: {recipe.sections.join('; ')}.</p>}
    </div>
  </section>;
}

function Labels({ revision }: { revision: PublishedAccountType }) {
  const { presentation, descriptor, display } = revision;
  const named = (caption: string, names: string[], authored: Record<string, { label?: string; description?: string; unit?: string }> | undefined) =>
    <Table caption={caption} head={['Engine name', 'Label', 'Description', 'Unit']}
      rows={names.map(name => [<code>{name}</code>, authored?.[name]?.label ?? dash,
        authored?.[name]?.description ?? dash, authored?.[name]?.unit ?? dash])} />;
  const label = presentation?.account_type;
  return <section className="panel">
    <div className="panel-head"><h2>Labels</h2></div>
    <div className="panel-body">
      <p>{display.account_type.label}{label?.description ? ': ' + label.description : ''}</p>
      {named('Positions', descriptor.positions, presentation?.positions)}
      {named('Properties', descriptor.properties, presentation?.properties)}
      {named('Dates', descriptor.dates, presentation?.dates)}
      <Table caption="Transaction types" head={['Engine name', 'Label', 'Description', 'Accrual']}
        rows={display.transaction_types.map(({ name }) => {
          const authored = presentation?.transaction_types?.[name];
          return [<code>{name}</code>, authored?.label ?? dash, authored?.description ?? dash,
            authored?.accrual === undefined ? dash : authored.accrual ? 'Yes' : 'No'];
        })} />
    </div>
  </section>;
}

function Screens({ revision }: { revision: PublishedAccountType }) {
  const { display } = revision;
  const { overview, ledger, schedule } = display;
  const position = (name: string) => positionLabel(display, name);
  const parts = ['features ' + overview.featured_positions.map(position).join(', '),
    'summary ' + position(overview.summary_position)];
  if (overview.chart) parts.push('chart ' + overview.chart.series.map(series => series.label ?? position(series.position)).join(', '));
  return <section className="panel">
    <div className="panel-head"><h2>Screens</h2></div>
    <div className="panel-body">
      <p>Overview: {parts.join('; ')}.</p>
      <Table caption="Actions" head={['Label', 'Kind', 'Placement', 'Target', 'Inputs']}
        rows={display.actions.map(action => [action.label, action.kind, action.placement,
          action.transaction_type ? transactionLabel(display, action.transaction_type)
            : action.property ? propertyLabel(display, action.property) : dash,
          Object.entries(action.inputs).map(([key, input]) => input.label ? `${key} (${input.label})` : key).join(', ') || dash])} />
      <p>Ledger columns: {ledger.columns.join(', ')}; shows {ledger.default_filters.origins.map(origin => originLabels[origin]).join(', ')};
        {' '}accruals {ledger.default_filters.show_accruals ? 'shown' : 'hidden'}.</p>
      <p>Schedule columns: {schedule.columns.join(', ')}; instalments {schedule.fixable ? 'can' : 'cannot'} be fixed.</p>
    </div>
  </section>;
}

export function PresentationSummary({ revision }: { revision: PublishedAccountType }) {
  if (!revision.presentation) return <section className="panel">
    <div className="panel-head"><h2>Presentation</h2></div>
    <p className="empty">No presentation document. Screens use engine names.</p>
  </section>;
  return <>
    <Opening revision={revision} />
    <Labels revision={revision} />
    <Screens revision={revision} />
  </>;
}

export function ConfigurationSummary({ revision }: { revision: PublishedAccountType }) {
  const { display } = revision;
  const list = (title: string, items: { name: string; label: string }[]) => <div>
    <h3>{title}</h3>
    <ul className="summary-list">{items.map(item => <li key={item.name}>{item.label} ({item.name})</li>)}</ul>
  </div>;
  return <section className="panel">
    <div className="panel-head"><h2>Engine configuration</h2></div>
    <div className="panel-body">
      {list('Positions', display.positions)}
      {list('Properties', display.properties)}
      {list('Dates', display.dates)}
      {list('Transaction types', display.transaction_types)}
    </div>
  </section>;
}
