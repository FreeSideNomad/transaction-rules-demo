import { AccountHttpError, LineageConflict, type AccountApi, type Diagnostic } from '../../account-api';
import { requestFailure } from '../../lib/request-failure';
import { latestOf } from '../../lib/revisions';
import { studioRevisionPath } from './studio-paths';

export type PublishFailure = { message: string; diagnostics: Diagnostic[]; conflict: boolean };

export function describePublishFailure(failure: unknown, subject = 'Account Type'): PublishFailure {
  if (failure instanceof LineageConflict) {
    const message = `Another revision of this ${subject} was published first. Start again from the latest revision.`;
    return { message, diagnostics: [], conflict: true };
  }
  if (failure instanceof AccountHttpError && failure.diagnostics.length) {
    return { message: '', diagnostics: failure.diagnostics, conflict: false };
  }
  return { message: requestFailure(failure), diagnostics: [], conflict: false };
}

export async function latestRevisionOf(api: AccountApi, lineage: string): Promise<string> {
  const list = await api.listTypes(lineage);
  return latestOf(list).product_revision;
}

export function PublishErrors({ error, latest, latestPath = studioRevisionPath, diagnostics }: {
  error: string; latest?: string; latestPath?: (revision: string) => string; diagnostics: Diagnostic[];
}) {
  return <>
    {error && <div role="alert" className="notice error"><span>{error}{latest && <>{' '}
      <a href={latestPath(latest)}>Open the latest revision</a></>}</span></div>}
    {diagnostics.length > 0 && <div role="alert" className="notice error"><ul>
      {diagnostics.map((item, index) => <li key={index}><code>{item.path}</code> {item.message}</li>)}
    </ul></div>}
  </>;
}
