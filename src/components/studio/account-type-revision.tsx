import { useEffect, useState } from 'react';
import type { AccountApi, PublishedAccountType } from '../../account-api';
import { configuredOpeningPath } from '../configured-accounts';
import { Notice, PageTitle } from '../page-chrome';
import { Button } from '../ui/button';
import { studioEditPath, studioRevisionPath } from './studio-paths';

export function AccountTypeRevision({ id, api }: { id: string; api: AccountApi }) {
  const [revision, setRevision] = useState<PublishedAccountType>();
  const [history, setHistory] = useState<PublishedAccountType[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void (async () => {
      const found = await api.getType(id);
      const lineage = await api.listTypes(found.lineage);
      if (!active) return;
      setRevision(found);
      setHistory([...lineage].sort((a, b) => a.number - b.number));
    })().catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [api, id]);
  if (!revision) return <>
    <Notice text={error} error />
    {!error && <p role="status">Loading revision…</p>}
  </>;
  const latest = history.length ? history[history.length - 1] : revision;
  const number = (target: string | null) => history.find(item => item.product_revision === target)?.number;
  const base = revision.base_revision;
  const label = revision.display.account_type.label;
  return <>
    <PageTitle title={label + ' · revision ' + revision.number}>
      <Button asChild variant="outline"><a href={studioEditPath(id)}>Edit as new revision</a></Button>
      <Button asChild variant="outline"><a href={configuredOpeningPath(id)}>Open account</a></Button>
    </PageTitle>
    {latest.product_revision !== id && <p className="notice">
      Revision {latest.number} is the latest. Edit it instead to keep the lineage linear.{' '}
      <a href={studioRevisionPath(latest.product_revision)}>Open revision {latest.number}</a>
    </p>}
    <section className="panel">
      <div className="panel-head"><h2>Facts</h2></div>
      <dl className="panel-body facts">
        <dt>Lineage</dt><dd>{revision.lineage}</dd>
        <dt>Revision id</dt><dd className="date-text">{revision.product_revision}</dd>
        <dt>Edited from</dt><dd>{base
          ? <a href={studioRevisionPath(base)}>{'revision ' + (number(base) ?? base.slice(0, 8))}</a> : '—'}</dd>
        <dt>Note</dt><dd>{revision.note || '—'}</dd>
      </dl>
    </section>
    <section className="panel">
      <div className="panel-head"><h2>Configuration</h2></div>
      <pre className="code-field panel-body">{JSON.stringify(revision.configuration, null, 2)}</pre>
    </section>
    <section className="panel">
      <div className="panel-head"><h2>Presentation document</h2></div>
      {revision.presentation
        ? <pre className="code-field panel-body">{JSON.stringify(revision.presentation, null, 2)}</pre>
        : <p className="empty">No presentation document. Screens use engine names.</p>}
    </section>
    <section className="panel">
      <div className="panel-head"><h2>History</h2></div>
      <div className="table-scroll"><table>
        <thead><tr><th>Revision</th><th>Note</th><th>Edited from</th></tr></thead>
        <tbody>{history.map(item => <tr key={item.product_revision}>
          <td><a href={studioRevisionPath(item.product_revision)}
            aria-current={item.product_revision === id ? 'page' : undefined}>revision {item.number}</a></td>
          <td>{item.note || '—'}</td>
          <td>{item.base_revision ? 'revision ' + (number(item.base_revision) ?? '?') : '—'}</td>
        </tr>)}</tbody>
      </table></div>
    </section>
  </>;
}
