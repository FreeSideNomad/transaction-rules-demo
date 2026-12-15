import { useEffect, useState } from 'react';
import type { AccountApi, AccountComparison, AccountSummaryResource, AccountView } from '../account-api';
import { differenceNote, signedDifference } from '../lib/comparison';
import { formatMoney } from '../lib/account-money';
import { formatPositionAmount } from '../lib/position-amount';
import { AccountAlert } from './configured-accounts';
import { overrideKindLabels } from './account-override-form';
import { positionLabel, transactionLabel, type Display } from '../lib/presentation';

const comparePath = (id: string, other?: string) => '#/accounts/detail/' + id + '/compare' + (other ? '?with=' + encodeURIComponent(other) : '');

/** Two live accounts on one Account Type revision, side by side. The engine does the arithmetic; this only lays it out. */
export function AccountComparisonSection({ id, revision, display, currency, positions, other, api }: {
  id: string; revision: string; display: Display; currency: string; positions: AccountView['positions']; other?: string; api: AccountApi;
}) {
  const [candidates, setCandidates] = useState<AccountSummaryResource[]>();
  const [comparison, setComparison] = useState<{ other: string; result: AccountComparison }>();
  const [failure, setFailure] = useState<{ other: string; message: string }>();
  const [listError, setListError] = useState('');

  useEffect(() => {
    let active = true;
    void api.listAccounts().then(accounts => { if (active) setCandidates(accounts.filter(account =>
      account.id !== id && account.snapshot.mode === 'live' && account.snapshot.productRevision === revision)); })
      .catch(error => { if (active) setListError(String(error instanceof Error ? error.message : error)); });
    return () => { active = false; };
  }, [api, id, revision]);

  useEffect(() => {
    if (!other) return;
    let active = true;
    void api.compareAccounts(id, other).then(result => { if (active) { setFailure(undefined); setComparison({ other, result }); } })
      .catch(error => { if (active) setFailure({ other, message: error instanceof Error ? error.message : String(error) }); });
    return () => { active = false; };
  }, [api, id, other]);

  const result = comparison?.other === other ? comparison?.result : undefined;
  const rejected = failure?.other === other ? failure?.message ?? '' : '';
  const sideName = (side: 'left' | 'right' | 'both') => side === 'both' ? 'Both accounts' : result![side].label;
  const money = (name: string, amount: string, signed = false) => formatPositionAmount(
    display, name, amount, currency, positions.find(position => position.name === name)?.fullPrecision ?? false, signed);

  return <section className="panel">
    <div className="panel-head"><h2>Compare</h2>
      {candidates && candidates.length > 0 && <label>Compare with
        <select value={other ?? ''} onChange={event => { window.location.hash = comparePath(id, event.target.value || undefined); }}>
          <option value="">Choose an account</option>
          {candidates.map(account => <option key={account.id} value={account.id}>{account.label}</option>)}
        </select></label>}
    </div>
    <AccountAlert error={listError} />
    {!candidates && !listError && <p role="status" className="panel-body">Loading accounts…</p>}
    {candidates?.length === 0 && <p className="empty">No other live account uses this revision.</p>}
    {candidates && candidates.length > 0 && !other && <p className="empty">Choose an account to compare with.</p>}
    <AccountAlert error={rejected} />
    {other && !result && !rejected && <p role="status" className="panel-body">Comparing…</p>}
    {result && <div className="panel-body">
      <p>Business dates: {result.left.label} {result.left.businessDate} · {result.right.label} {result.right.businessDate}</p>
      {result.left.businessDate !== result.right.businessDate && <p className="notice" role="status">
        The accounts are at different business dates: {result.left.label} is at {result.left.businessDate} and {result.right.label} is at {result.right.businessDate}.
      </p>}
      <h3>Positions</h3>
      <div className="table-scroll"><table>
        <caption className="sr-only">Positions on {result.left.label} and {result.right.label}</caption>
        <thead><tr><th scope="col">Position</th><th scope="col" className="numeric">{result.left.label}</th>
          <th scope="col" className="numeric">{result.right.label}</th><th scope="col" className="numeric">Difference</th></tr></thead>
        <tbody>{result.positions.map(row => <tr key={row.name}>
          <th scope="row">{positionLabel(display, row.name)}</th>
          <td className="numeric">{row.left === null ? '—' : money(row.name, row.left)}</td>
          <td className="numeric">{row.right === null ? '—' : money(row.name, row.right)}</td>
          <td className="numeric">{signedDifference(row.difference, (amount, signed) => money(row.name, amount, signed))}{' '}
            <small>{differenceNote(row.difference, result.right.label)}</small></td>
        </tr>)}</tbody>
      </table></div>
      <h3>Account overrides</h3>
      {result.overrides.length ? <div className="table-scroll"><table>
        <caption className="sr-only">Account overrides by account</caption>
        <thead><tr><th scope="col">Rule</th><th scope="col">Period</th><th scope="col">Account</th></tr></thead>
        <tbody>{result.overrides.map((row, index) => <tr key={row.side + ':' + row.id + ':' + index}>
          <th scope="row">{row.name} · {overrideKindLabels[row.kind]}</th>
          <td>{row.from} to {row.to ?? 'no end date'}</td>
          <td>{sideName(row.side)}</td>
        </tr>)}</tbody>
      </table></div> : <p className="empty">Neither account has an override.</p>}
      <h3>Postings on one account only</h3>
      {result.postings.length ? <div className="table-scroll"><table>
        <caption className="sr-only">Postings that only one account has</caption>
        <thead><tr><th scope="col">Value date</th><th scope="col">Posting</th><th scope="col" className="numeric">Amount</th><th scope="col">Account</th></tr></thead>
        <tbody>{result.postings.map((row, index) => <tr key={index}>
          <td>{row.valueDate}</td><td>{transactionLabel(display, row.type)}</td>
          <td className="numeric">{formatMoney(row.amount, currency)}</td><td>{sideName(row.side)}</td>
        </tr>)}</tbody>
      </table></div> : <p className="empty">Every posting appears on both accounts.</p>}
    </div>}
  </section>;
}
