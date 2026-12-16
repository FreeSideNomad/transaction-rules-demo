import { useEffect, useState } from 'react';
import type { AccountApi, TourSummary } from '../../account-api';
import { Button } from '../ui/button';
import { useTour } from './tour-provider';

const message = (failure: unknown) => failure instanceof Error ? failure.message : String(failure);

export function TourList({ api }: { api: AccountApi }) {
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
  if (!tours.length) return error ? <p role="alert">{error}</p> : null;
  return <section className="panel" id="guided-tour" aria-labelledby="guided-tour-title">
    <div className="panel-head"><h2 id="guided-tour-title">Guided tour</h2></div>
    {error && <p role="alert" className="panel-body">{error}</p>}
    <ul className="panel-body tour-list">{tours.map(item => <li key={item.id}>
      <div><strong>{item.title}</strong> <span>{item.steps} steps</span><p>{item.summary}</p></div>
      <Button aria-label={'Start ' + item.title} disabled={starting !== undefined} onClick={() => {
        setError('');
        setStarting(item.id);
        void start(item.id).catch(failure => setError(message(failure))).finally(() => setStarting(undefined));
      }}>Start</Button>
    </li>)}</ul>
  </section>;
}
