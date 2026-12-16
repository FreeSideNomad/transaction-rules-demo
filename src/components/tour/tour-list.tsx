import { useEffect, useState } from 'react';
import type { AccountApi, TourKind, TourSummary } from '../../account-api';
import { Button } from '../ui/button';
import { useTour } from './tour-provider';

const message = (failure: unknown) => failure instanceof Error ? failure.message : String(failure);

const GROUPS: { kind: TourKind; title: string }[] = [
  { kind: 'account', title: 'Use an account' },
  { kind: 'studio', title: 'Build a product' },
];

// Without `kind` the list shows every tour, grouped by kind; with it, only that kind's tours.
export function TourList({ api, kind, title = 'Guided tour' }: { api: AccountApi; kind?: TourKind; title?: string }) {
  const { start } = useTour();
  const [tours, setTours] = useState<TourSummary[]>([]);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState<string>();
  useEffect(() => {
    let active = true;
    void api.listTours().then(value => { if (active) setTours(value); })
      .catch(failure => { if (active) setError(message(failure)); });
    return () => { active = false; };
  }, [api]);
  const shown = kind ? tours.filter(item => item.kind === kind) : tours;
  const groups = kind ? [] : GROUPS.map(group => ({ ...group, list: shown.filter(item => item.kind === group.kind) }))
    .filter(group => group.list.length);
  if (kind ? !shown.length : !groups.length) return error ? <p role="alert">{error}</p> : null;
  const headingId = kind ? 'guided-tour-' + kind + '-title' : 'guided-tour-title';
  const items = (list: TourSummary[]) => <ul className="tour-list">{list.map(item => <li key={item.id}>
    <div><strong>{item.title}</strong> <span>{item.steps} steps</span><p>{item.summary}</p></div>
    <Button aria-label={'Start ' + item.title} disabled={starting !== undefined} onClick={() => {
      setError('');
      setStarting(item.id);
      void start(item.id).catch(failure => setError(message(failure))).finally(() => setStarting(undefined));
    }}>Start</Button>
  </li>)}</ul>;
  return <section className="panel" id={kind ? undefined : 'guided-tour'} aria-labelledby={headingId}>
    <div className="panel-head"><h2 id={headingId}>{title}</h2></div>
    {error && <p role="alert" className="panel-body">{error}</p>}
    {kind ? <div className="panel-body">{items(shown)}</div>
      : groups.map((group, index) => <section key={group.kind} className={'panel-body' + (index ? ' border-t border-(--line)' : '')}
        aria-labelledby={'tour-group-' + group.kind}>
        <h3 id={'tour-group-' + group.kind} className="mb-3 text-xs font-bold tracking-wide text-(--muted) uppercase">{group.title}</h3>
        {items(group.list)}
      </section>)}
  </section>;
}
