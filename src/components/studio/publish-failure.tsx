import { AccountHttpError, LineageConflict, type AccountApi, type Diagnostic } from '../../account-api';
import { studioRevisionPath } from './studio-paths';

export type PublishFailure = { message: string; diagnostics: Diagnostic[]; conflict: boolean };

export function describePublishFailure(failure: unknown): PublishFailure {
  if (failure instanceof LineageConflict) return { message: failure.message, diagnostics: [], conflict: true };
  if (failure instanceof AccountHttpError && failure.diagnostics.length) {
    return { message: '', diagnostics: failure.diagnostics, conflict: false };
  }
  return { message: failure instanceof Error ? failure.message : String(failure), diagnostics: [], conflict: false };
}

export async function latestRevisionOf(api: AccountApi, lineage: string): Promise<string> {
  const list = await api.listTypes(lineage);
  return list.reduce((best, item) => item.number > best.number ? item : best).product_revision;
}

export function PublishErrors({ error, latest, diagnostics }: { error: string; latest?: string; diagnostics: Diagnostic[] }) {
  return <>
    {error && <div role="alert" className="notice error"><span>{error}{latest && <>{' '}
      <a href={studioRevisionPath(latest)}>Open the latest revision</a></>}</span></div>}
    {diagnostics.length > 0 && <div role="alert" className="notice error"><ul>
      {diagnostics.map((item, index) => <li key={index}><code>{item.path}</code> {item.message}</li>)}
    </ul></div>}
  </>;
}
