import { useEffect, useState } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import type { AccountApi, AccountSummaryResource, PublishedAccountType } from '../../account-api';
import { Notice, PageTitle } from '../page-chrome';
import { Button } from '../ui/button';
import { collidingLineages } from '../../lib/comparison';
import { studioNewTypePath, studioRevisionPath } from './studio-paths';

export function AccountTypeList({ api }: { api: AccountApi }) {
  const [revisions, setRevisions] = useState<PublishedAccountType[]>();
  const [accounts, setAccounts] = useState<AccountSummaryResource[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void Promise.all([api.listTypes(), api.listAccounts()]).then(([types, opened]) => {
      if (!active) return;
      setRevisions(types);
      setAccounts(opened);
    }).catch(failure => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [api]);
  const lineages = new Map<string, PublishedAccountType[]>();
  for (const revision of revisions ?? []) lineages.set(revision.lineage, [...lineages.get(revision.lineage) ?? [], revision]);
  const rows = [...lineages.values()].map(list => {
    const latest = list.reduce((best, item) => item.number > best.number ? item : best);
    const ids = new Set(list.map(item => item.product_revision));
    return { latest, count: list.length, accounts: accounts.filter(account => ids.has(account.snapshot.productRevision)).length };
  });
  const colliding = collidingLineages(rows.map(row => ({ lineage: row.latest.lineage, label: row.latest.display.account_type.label })));
  return <>
    <PageTitle title="Account types"
      description="Each Account Type is a lineage of immutable revisions. Accounts stay on the revision they opened with.">
      <Button asChild><a href={studioNewTypePath}><Plus />New Account Type</a></Button>
    </PageTitle>
    <Notice text={error} error />
    <section className="panel">
      {!revisions ? (error ? null : <p className="empty" role="status">Loading Account Types…</p>)
        : rows.length ? <div className="table-scroll"><table>
          <thead><tr><th>Account Type</th><th>Latest</th><th className="numeric">Revisions</th><th className="numeric">Accounts</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.latest.lineage}>
            <td><a className="row-link" href={studioRevisionPath(row.latest.product_revision)}>
              {row.latest.display.account_type.label} <ArrowRight size={16} aria-hidden="true" /></a>
              {colliding.has(row.latest.lineage) && <small className="lineage-name">{row.latest.lineage}</small>}</td>
            <td>revision {row.latest.number}</td>
            <td className="numeric">{row.count}</td>
            <td className="numeric">{row.accounts}</td>
          </tr>)}</tbody>
        </table></div> : <p className="empty">No Account Types are published yet.</p>}
    </section>
  </>;
}
