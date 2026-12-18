import { useMemo } from 'react';
import { assembleDraft } from '../../../lib/studio-assemble';
import { Button } from '../../ui/button';
import { AmountsIn } from '../../money';
import { PositionSummary, PostingTable } from '../../posting-table';
import { ledgerView } from '../../../lib/ledger-view';
import type { Display } from '../../../lib/presentation';
import { useSampleAccount, type SampleSnapshot, type SampleSource } from '../hooks/use-sample-account';
import { ActionsCard } from './screen/actions';
import { LedgerCard, ScheduleCard } from './screen/ledger';
import { OverviewCard } from './screen/overview';
import type { SectionProps } from './types';

const SHOWN_POSTINGS = 10;

/** The first rows of the ledger as the real account screen filters them (the draft's default origins and accruals), with running totals from the full history. */
function SamplePostings({ snapshot, display }: { snapshot: Extract<SampleSnapshot, { mode: 'live' }>; display: Display }) {
  const { rows, traces } = ledgerView(snapshot.postings, snapshot.positions, display);
  return <PostingTable rows={rows.slice(0, SHOWN_POSTINGS)} allRows={snapshot.postings} display={display}
    traces={traces} empty="The sample account has no postings yet." />;
}

function Preview({ display, previewState, showProblems, api, configuration, presentation, draft, calendars, revision }: SectionProps) {
  // A draft is opened with its calendars bound in; a revision is opened by its id.
  const assembled = useMemo(() => draft ? assembleDraft(draft, calendars) : configuration, [draft, calendars, configuration]);
  const source = useMemo<SampleSource | undefined>(
    () => revision ? { revision } : assembled && { configuration: assembled, presentation },
    [revision, assembled, presentation]);
  const sample = useSampleAccount(api, display ? source : undefined, display);
  const { snapshot } = sample;
  const mode = snapshot?.mode ?? display?.opening.modes[0];
  return <section className="studio-card" aria-label="Account screen preview">
    <header><div><h2>Preview</h2><p>A sample account the engine opens from this draft. Nothing here can be clicked, and no account is saved.</p></div></header>
    {!display
      ? previewState === 'invalid'
        ? <p className="studio-empty">Fix the problems listed to see the screen.{showProblems && <> <Button type="button" variant="outline" size="sm" onClick={showProblems}>Show the problems</Button></>}</p>
        : previewState === 'unreachable' ? <p className="studio-empty" role="status">Couldn't validate, so there is no screen to show yet.</p>
          : previewState === 'checking' ? <p className="studio-empty" role="status">Checking…</p>
            : <p className="studio-empty">No preview for this revision.</p>
      : <div className="studio-screen-preview">
        {(['header', 'terms'] as const).map(placement => {
          const shown = display.actions.filter(action => action.placement === placement && (!mode || action.modes.includes(mode)));
          return shown.length > 0 && <div key={placement} className="actions" aria-label={placement === 'header' ? 'Header actions' : 'Terms actions'} role="group">
            {shown.map(action => <Button key={action.id} type="button" variant="outline" disabled tabIndex={-1}>{action.label}</Button>)}</div>;
        })}
        {sample.error && <p className="studio-empty" role="alert">The sample account could not be opened: {sample.error}</p>}
        {!sample.error && sample.running && <p className="studio-muted" role="status">{snapshot ? 'Updating the sample account…' : 'Opening a sample account…'}</p>}
        {!sample.error && snapshot && <>
          <AmountsIn currency={snapshot.currency} />
          <PositionSummary positions={snapshot.positions} display={display} featured />
          {snapshot.mode === 'live'
            ? <SamplePostings snapshot={snapshot} display={display} />
            : <p className="studio-muted">A forecast account has no postings, only its projected positions.</p>}
        </>}
      </div>}
  </section>;
}

export function ScreenSection(props: SectionProps) {
  return <div className="studio-split">
    <div className="studio-column">
      <OverviewCard {...props} />
      <ActionsCard {...props} />
      <LedgerCard {...props} />
      {props.names?.instalments && <ScheduleCard {...props} />}
    </div>
    <Preview {...props} />
  </div>;
}
