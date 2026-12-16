import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { fillText } from '../../lib/tour';
import { Button } from '../ui/button';
import { useTour } from './tour-provider';
import { isAbort, playStep } from './tour-driver';

type Box = { top: number; left: number; width: number; height: number; bottom: number };

const anchorElement = (anchor: string) => document.querySelector(`[data-tour="${CSS.escape(anchor)}"]`);
// Radix marks an open dialog with data-state, not aria-modal. The tour card is a dialog too, so it is left out.
const openDialog = () => document.querySelector('[role="dialog"][data-state="open"]:not(.tour-card)');
// Any other dialog still in the page, open or closing.
const otherDialog = () => document.querySelector('[role="dialog"]:not(.tour-card)');
const editable = (target: EventTarget | null) => target instanceof HTMLElement
  && (target.matches('input, textarea, select') || target.isContentEditable);

/** Follows the anchor's box every frame, but re-renders only when it moves. */
function useAnchorBox(anchor: string | undefined) {
  const [box, setBox] = useState<Box>();
  useLayoutEffect(() => {
    if (!anchor) { setBox(undefined); return; }
    let frame = 0;
    const measure = () => {
      const element = anchorElement(anchor);
      // An open modal dialog covers the page: spotlight only what is inside it.
      const modal = openDialog();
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
  }, [anchor]);
  return box;
}

export function TourOverlay() {
  const { active, failure, exit: leave } = useTour();
  const anchor = active?.step.anchor;
  const box = useAnchorBox(anchor);
  const card = useRef<HTMLDivElement>(null);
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
  const tourAccount = active?.accountId;

  // Each step moves focus to the card. A step that an action dialog advanced waits for the dialog to go:
  // Radix hands focus back to the dialog's trigger in a timeout queued as the dialog unmounts,
  // so the card's own timeout, queued after that, runs last.
  useEffect(() => {
    setPlayFailure(undefined);
    if (index === undefined) return;
    let frame = 0, timer = 0;
    const wait = () => {
      if (otherDialog()) { frame = requestAnimationFrame(wait); return; }
      timer = window.setTimeout(() => card.current?.focus(), 0);
    };
    wait();
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
  }, [index, tourAccount]);

  // Escape leaves a running tour. A tour that failed to load keeps its progress: only its Exit button clears it.
  const exit = active ? leave : undefined;
  useEffect(() => {
    if (!exit) return;
    const onKey = (event: KeyboardEvent) => {
      // An open dialog takes Escape first and marks it handled. A field outside the card keeps its own Escape.
      if (event.key !== 'Escape') return;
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
    if (anchor && spotlit) anchorElement(anchor)?.scrollIntoView({ block: 'nearest' });
  }, [anchor, spotlit]);

  // A tour that could not load for a passing reason keeps its progress, and says why.
  if (!active) return failure ? <div ref={card} tabIndex={-1} role="dialog" aria-modal="false" aria-label="Guided tour" className="tour-card">
    <p role="alert">{failure}</p>
    <div className="tour-buttons"><Button variant="ghost" onClick={leave}>Exit</Button></div>
  </div> : null;
  const { tour, step } = active;
  const at = active.index;
  const playing = playingAt === at;
  const onNext = async () => {
    if (playing) return;
    if (!step.action) { active.next(); return; }
    setPlayingAt(at);
    setPlayFailure(undefined);
    const controller = play.current = new AbortController();
    // The account screen's onApplied calls active.applied, which advances or flags a mismatch.
    try { await playStep(step, { signal: controller.signal }); }
    catch (failed) { if (!isAbort(failed)) setPlayFailure(failed instanceof Error ? failed.message : String(failed)); }
    finally {
      if (play.current === controller) play.current = undefined;
      setPlayingAt(now => (now === at ? undefined : now));
    }
  };
  const onReset = async () => {
    stopPlay();
    setResetting(true);
    setResetFailure(undefined);
    try { await active.reset(); }
    catch (failed) { setResetFailure('The scenario could not reset: ' + (failed instanceof Error ? failed.message : String(failed))); }
    finally { setResetting(false); }
  };
  const pad = 6;
  return <>
    {box && <div className="tour-spotlight" aria-hidden="true" style={{
      top: box.top - pad, left: box.left - pad, width: box.width + pad * 2, height: box.height + pad * 2,
    }} />}
    <div ref={card} tabIndex={-1} role="dialog" aria-modal="false" aria-label="Guided tour" className="tour-card"
      style={box && innerWidth >= 640 ? { top: Math.min(box.bottom + 12, innerHeight - 220), left: Math.max(12, Math.min(box.left, innerWidth - 372)) } : undefined}
      onKeyDown={event => { if (event.key === 'Enter' && event.target === card.current) void onNext(); }}>
      <p className="tour-progress">{tour.title} · {at + 1} of {tour.steps.length}</p>
      <p aria-live="polite">{fillText(step)}</p>
      {failure && <p role="alert">{failure}</p>}
      {resetFailure && <p role="alert">{resetFailure}</p>}
      {playFailure && <p role="alert">{playFailure}</p>}
      {active.missing && <p role="alert">This tour's account is gone. Reset the scenario to start again.</p>}
      {active.mismatch && <div role="alert" className="tour-mismatch"><p>The account now differs from the tour.</p>
        <Button variant="outline" size="sm" onClick={active.continueAnyway}>Continue anyway</Button></div>}
      <div className="tour-buttons">
        <Button variant="outline" onClick={() => { stopPlay(); active.back(); }} disabled={at === 0 || playing}>Back</Button>
        <Button onClick={() => void onNext()} disabled={playing || active.missing}>{at + 1 === tour.steps.length ? 'Finish' : 'Next'}</Button>
        <Button variant="outline" onClick={() => void onReset()} disabled={playing || resetting}>Reset scenario</Button>
        <Button variant="ghost" onClick={() => { stopPlay(); active.exit(); }}>Exit</Button>
      </div>
    </div>
  </>;
}
