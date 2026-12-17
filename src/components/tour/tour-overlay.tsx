import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import { fillText, isPreviewOnly, onDraft, showsPath } from '../../lib/tour';
import { Button } from '../ui/button';
import { useTour } from './tour-provider';
import { isAbort, playStep, until, whileHere } from './tour-driver';
import { configuredAccountPath } from '../account-paths';
import { playOpen, playPieces, playPublish } from './studio-play';
import { TourChecklist } from './tour-checklist';
import { usePublishing } from '../studio/draft-session';

type Box = { top: number; left: number; width: number; height: number; bottom: number };

const anchorElement = (anchor: string) => document.querySelector(`[data-tour="${CSS.escape(anchor)}"]`);
// Radix marks an open dialog with data-state, not aria-modal.
const openDialog = () => document.querySelector('[role="dialog"][data-state="open"]');
// Any dialog still in the page, open or closing.
const otherDialog = () => document.querySelector('[role="dialog"]');
const editable = (target: EventTarget | null) => target instanceof HTMLElement
  && (target.matches('input, textarea, select') || target.isContentEditable);

/** Page keys pressed on the panel scroll the page. The panel is fixed and the window no longer scrolls while it shows,
 *  so the browser's own scrolling would stop at the panel: once the panel's own text cannot scroll further that way,
 *  the key scrolls the body. Space does so only on the panel itself, where it presses nothing. */
function scrollPageFrom(card: HTMLElement, event: ReactKeyboardEvent<HTMLElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || editable(event.target)) return;
  const space = event.key === ' ' && event.target === card;
  const down = event.key === 'PageDown' || event.key === 'End' || (space && !event.shiftKey);
  const up = event.key === 'PageUp' || event.key === 'Home' || (space && event.shiftKey);
  if (!down && !up) return;
  const own = down ? card.scrollTop + card.clientHeight < card.scrollHeight - 1 : card.scrollTop > 0;
  if (own) return;
  event.preventDefault();
  const body = document.body, page = Math.max(body.clientHeight * 0.875, 40);
  if (event.key === 'Home') body.scrollTop = 0;
  else if (event.key === 'End') body.scrollTop = body.scrollHeight;
  else body.scrollBy({ top: down ? page : -page });
}

/** Follows the anchor's box, and whether a dialog is open, every frame, but re-renders only when either changes. */
function useAnchorBox(anchor: string | undefined, running: boolean) {
  const [box, setBox] = useState<Box>();
  const [dialogOpen, setDialogOpen] = useState(false);
  useLayoutEffect(() => {
    if (!running) { setBox(undefined); setDialogOpen(false); return; }
    let frame = 0;
    const measure = () => {
      const element = anchor ? anchorElement(anchor) : null;
      // An open modal dialog covers the page: spotlight only what is inside it.
      const modal = openDialog();
      setDialogOpen(modal !== null);
      const shown = element && (!modal || modal.contains(element)) ? element.getBoundingClientRect() : undefined;
      setBox(current => {
        if (!shown) return undefined;
        const same = current && current.top === shown.top && current.left === shown.left
          && current.width === shown.width && current.height === shown.height;
        return same ? current : { top: shown.top, left: shown.left, width: shown.width, height: shown.height, bottom: shown.bottom };
      });
      frame = requestAnimationFrame(measure);
    };
    measure();
    return () => cancelAnimationFrame(frame);
  }, [anchor, running]);
  return { box, dialogOpen };
}

/** Brings a step's target into the page's visible area: all of it, or its start when it is taller than that area. */
function reveal(anchor: string) {
  const element = anchorElement(anchor);
  if (!element) return;
  const tall = element.getBoundingClientRect().height > document.body.clientHeight;
  element.scrollIntoView({ block: tall ? 'start' : 'nearest' });
}

/** The panel's rendered height, which the page leaves free below it on a narrow screen. */
function useHeight(element: RefObject<HTMLElement | null>, shown: unknown) {
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const target = element.current;
    if (!target) return;
    // Measured under a dialog too: the panel keeps its size there, and the window may change size meanwhile.
    // A fractional height rounds up, so the page's area ends at or above the panel's top, never under it.
    const measure = () => setHeight(Math.ceil(target.getBoundingClientRect().height));
    const observer = new ResizeObserver(measure);
    observer.observe(target);
    measure();
    return () => observer.disconnect();
  }, [element, shown]);
  return height;
}

export function TourOverlay() {
  const { active, failure, exit: leave } = useTour();
  const anchor = active?.anchor;
  const { box, dialogOpen } = useAnchorBox(anchor, active !== undefined);
  const card = useRef<HTMLElement>(null);
  const cardHeight = useHeight(card, active ? 'step' : failure);
  // Below a wide window the panel is a sheet across the bottom: the page ends at its top (see styles.css).
  // Under an open dialog the panel only drops beneath the backdrop and keeps its size, so its height holds there too.
  const shown = active !== undefined || failure !== undefined;
  const reserved = shown ? cardHeight : 0;
  const latestAnchor = useRef(anchor);
  latestAnchor.current = anchor;
  const root = document.documentElement;
  useLayoutEffect(() => {
    if (!reserved) return;
    const body = document.body;
    const end = () => body.getBoundingClientRect().top + body.clientHeight;
    const before = end();
    root.style.setProperty('--tour-dock', reserved + 'px');
    // A taller sheet ends the page's visible area higher up (a checklist that arrives late does this).
    // A target that was in view before stays in view.
    const element = latestAnchor.current ? anchorElement(latestAnchor.current) : null;
    const box = element?.getBoundingClientRect();
    if (box && box.top < before && box.bottom > end()) reveal(latestAnchor.current!);
  }, [reserved, root]);
  // The page gets its whole height back once the panel has gone. Not between two heights: the area it had is
  // what decides whether a target was in view.
  useLayoutEffect(() => {
    if (!shown) return;
    return () => { root.style.removeProperty('--tour-dock'); };
  }, [shown, root]);
  // While the panel shows, the body scrolls the page in the space beside or above it (see styles.css).
  // The reading position moves with it, there and back.
  useLayoutEffect(() => {
    if (!shown) return;
    const root = document.documentElement, body = document.body;
    const top = scrollY;
    root.setAttribute('data-tour-panel', '');
    body.scrollTop = top;
    return () => { const back = body.scrollTop; root.removeAttribute('data-tour-panel'); scrollTo(0, back); };
  }, [shown]);
  // The index of the step being played. A step that the dialog already advanced past is no longer playing,
  // even while its play is still winding down, so Enter and the buttons work on the new step.
  const [playingAt, setPlayingAt] = useState<number>();
  const [resetting, setResetting] = useState(false);
  const [resetFailure, setResetFailure] = useState<string>();
  const [playFailure, setPlayFailure] = useState<string>();
  const play = useRef<AbortController>(undefined);
  // Exit, Reset and Back stop a step that is playing.
  const stopPlay = () => { play.current?.abort(); play.current = undefined; };
  useEffect(() => stopPlay, []);
  const index = active?.index;
  const publishRunning = usePublishing(active?.kind === 'studio' ? active.draftId ?? '' : '');
  const tourAccount = active?.accountId ?? active?.draftId;
  // Which step of which run is showing, read by a play that is still running: a play that ends after its step
  // moved on (the visitor finished it by hand, or a dialog advanced it) reports nothing on the step that followed.
  const where = useRef<string>(undefined);
  where.current = active ? `${active.tour.id}:${tourAccount}:${index}` : undefined;
  const latestActive = useRef(active);
  latestActive.current = active;
  // A publish cannot be stopped half way: the draft is read-only until it finishes. Escape and Exit wait for it.
  const lockedRef = useRef(false);

  // Each step moves focus to the panel. A step that an action dialog advanced waits for the dialog to go:
  // Radix hands focus back to the dialog's trigger in a timeout queued as the dialog unmounts,
  // so the panel's own timeout, queued after that, runs last. Handing focus back may have scrolled the page,
  // so the step's anchor is brought back into view.
  // A visitor typing into the page keeps focus: a build step that their own entry finished moves on without taking it
  // from the field they are in (or tabbing to next).
  useEffect(() => {
    setPlayFailure(undefined);
    if (index === undefined) return;
    let frame = 0, timer = 0, dialogSeen = false;
    const wait = () => {
      if (otherDialog()) { dialogSeen = true; frame = requestAnimationFrame(wait); return; }
      timer = window.setTimeout(() => {
        const focused = document.activeElement;
        if (!dialogSeen && editable(focused) && !card.current?.contains(focused)) return;
        card.current?.focus({ preventScroll: true });
        if (latestAnchor.current) reveal(latestAnchor.current);
      }, 0);
    };
    wait();
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
  }, [index, tourAccount]);

  // Escape leaves a running tour. A tour that failed to load keeps its progress: only its Exit button clears it.
  const exit = active ? leave : undefined;
  useEffect(() => {
    if (!exit) return;
    const onKey = (event: KeyboardEvent) => {
      // An open dialog takes Escape first and marks it handled. A field outside the panel keeps its own Escape.
      if (event.key !== 'Escape') return;
      if (lockedRef.current) return;
      // Escape that closed the dialog of a playing step stops the play quietly.
      if (event.defaultPrevented) { stopPlay(); return; }
      if (editable(event.target) && !card.current?.contains(event.target as Node)) return;
      stopPlay();
      exit();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [exit]);

  const spotlit = box !== undefined;
  useEffect(() => {
    if (anchor && spotlit) reveal(anchor);
  }, [anchor, spotlit]);

  // A tour that could not load for a passing reason keeps its progress, and says why.
  if (!active) return failure ? <aside ref={card} tabIndex={-1} aria-label="Guided tour" className="tour-card"
    data-aside={dialogOpen ? '' : undefined}>
    <p role="alert">{failure}</p>
    <div className="tour-buttons"><Button variant="ghost" onClick={leave}>Exit</Button></div>
  </aside> : null;
  const { tour, step } = active;
  const at = active.index;
  const playing = playingAt === at;
  // A publish cannot be stopped half way: the draft is read-only until it finishes.
  // The lock holds for as long as the publish request runs, even when the driver stopped waiting for it (a publish slower
  // than its 30 s): the request can still commit and remove the draft.
  const locked = active.kind === 'studio' && (step.action as { kind?: string } | undefined)?.kind === 'publish' && (playing || publishRunning);
  lockedRef.current = locked;
  // An open step that already opened an account (one that differs from the tour) does not open another: Continue anyway moves on.
  const opened = active.kind === 'studio' && (step.action as { kind?: string } | undefined)?.kind === 'open' && !!active.accountId;
  const mine = where.current;
  const report = (failed: unknown) => {
    if (!isAbort(failed) && where.current === mine) setPlayFailure(failed instanceof Error ? failed.message : String(failed));
  };
  const onNext = async () => {
    // Enter on the card runs this too: the same guard as the Next button.
    if (playing || locked || opened || active.missing) return;
    const studioKind = (step.action as { kind?: string } | undefined)?.kind;
    if (active.kind === 'studio' && (step.build?.length || studioKind === 'publish' || studioKind === 'open')) {
      const checkpoint = step.expect?.valid === true;
      const held = !!active.checklist?.length && active.checklist.every(item => item.held);
      if (step.build?.length && held && (!checkpoint || active.valid)) { active.next(); return; }
      // Building and publishing act on the draft on screen: only ever the tour's own. Elsewhere, Next goes back to it first.
      // Opening acts on the revision on screen: only ever the run's own.
      if ((step.build?.length || studioKind === 'publish') ? !onDraft(location.hash, active.draftId) : !active.atHome()) {
        active.home();
        setPlayFailure(studioKind === 'open' ? "Next went back to this tour's published product. Press Next again to play this step."
          : "Next went back to this tour's draft. Press Next again to play this step.");
        return;
      }
      setPlayingAt(at);
      setPlayFailure(undefined);
      const controller = play.current = new AbortController();
      try {
        if (step.build?.length) {
          // A held checkpoint whose draft is still being checked: wait for the answer rather than play nothing.
          if (checkpoint && held && active.valid === undefined) {
            await until(() => where.current !== mine || latestActive.current?.valid !== undefined, controller.signal, 'the draft check');
            if (where.current !== mine) return;
            if (latestActive.current?.valid) { active.next(); return; }
          }
          await playPieces(step, { draftId: active.draftId!, signal: controller.signal });
        }
        else if (studioKind === 'publish') await playPublish(step, { draftId: active.draftId! });
        else await playOpen(step, { signal: controller.signal, revision: active.revision! });
      }
      catch (failed) { report(failed); }
      finally {
        if (play.current === controller) play.current = undefined;
        setPlayingAt(now => (now === at ? undefined : now));
      }
      return;
    }
    if (!step.action) { active.next(); return; }
    // An action plays on the tour's account only: its buttons and dialog are found anywhere in the page, and another
    // account (one of another run, say) can carry the same action ids. Elsewhere, Next goes back to the account first.
    const account = active.accountId ? configuredAccountPath(active.accountId) : undefined;
    if (!account || !showsPath(location.hash, account)) {
      active.home();
      setPlayFailure("Next went back to this tour's account. Press Next again to play this step.");
      return;
    }
    setPlayingAt(at);
    setPlayFailure(undefined);
    const controller = play.current = new AbortController();
    const guard = whileHere(hash => showsPath(hash, account), controller.signal);
    // The account screen's onApplied calls active.applied, which advances or flags a mismatch.
    try {
      try { await playStep(step, { signal: guard.signal, advanced: () => where.current !== mine }); }
      catch (failed) { guard.rethrow(failed); }
      if (isPreviewOnly(step)) active.next();
    }
    catch (failed) { report(failed); }
    finally {
      guard.stop();
      if (play.current === controller) play.current = undefined;
      setPlayingAt(now => (now === at ? undefined : now));
    }
  };
  const onReset = async () => {
    stopPlay();
    setResetting(true);
    setResetFailure(undefined);
    try { await active.reset(); }
    catch (failed) { setResetFailure(failed instanceof Error ? failed.message : 'The scenario could not reset: ' + String(failed)); }
    finally { setResetting(false); }
  };
  const pad = 6;
  // An open dialog has the screen: the panel stays where it is, under the dialog's backdrop,
  // and stays mounted, so its live region and focus handling carry on.
  return <>
    {box && <div className="tour-spotlight" aria-hidden="true" style={{
      top: box.top - pad, left: box.left - pad, width: box.width + pad * 2, height: box.height + pad * 2,
    }} />}
    <aside ref={card} tabIndex={-1} aria-label="Guided tour" className="tour-card" data-anchor={anchor}
      data-aside={dialogOpen ? '' : undefined}
      onKeyDown={event => {
        if (event.key === 'Enter' && event.target === card.current) void onNext();
        else scrollPageFrom(event.currentTarget, event);
      }}>
      <p className="tour-progress">{tour.title} · {at + 1} of {tour.steps.length}</p>
      {step.title && <h2 className="tour-title">{step.title}</h2>}
      <p aria-live="polite">{fillText(step)}</p>
      {step.build?.length || step.expect?.valid
        ? <TourChecklist items={active.checklist ?? []} checkpoint={step.expect?.valid === true} valid={active.valid} why={step.why} />
        : step.why && <p className="tour-why">{step.why}</p>}
      {failure && <p role="alert">{failure}</p>}
      {resetFailure && <p role="alert">{resetFailure}</p>}
      {playFailure && <p role="alert">{playFailure}</p>}
      {active.missing && <p role="alert">{active.kind === 'studio' && !active.accountId
        ? active.revision ? "This tour's published product is gone. Reset the scenario to start again."
          : "This tour's draft is gone. Reset the scenario to start again."
        : "This tour's account is gone. Reset the scenario to start again."}</p>}
      {active.mismatch && <div role="alert" className="tour-mismatch"><p>The account now differs from the tour.</p>
        <Button variant="outline" size="sm" onClick={active.continueAnyway}>Continue anyway</Button></div>}
      <div className="tour-buttons">
        <Button variant="outline" onClick={() => { stopPlay(); active.back(); }} disabled={!active.canBack || playing || locked}>Back</Button>
        <Button onClick={() => void onNext()} disabled={playing || locked || active.missing || opened}>{at + 1 === tour.steps.length ? 'Finish' : 'Next'}</Button>
        <Button variant="outline" onClick={() => void onReset()} disabled={playing || locked || resetting}>Reset scenario</Button>
        <Button variant="ghost" disabled={locked} onClick={() => { stopPlay(); active.exit(); }}>Exit</Button>
      </div>
    </aside>
  </>;
}
