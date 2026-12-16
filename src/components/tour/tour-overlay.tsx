import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { fillText } from '../../lib/tour';
import { Button } from '../ui/button';
import { useTour } from './tour-provider';
import { playStep } from './tour-driver';

type Box = { top: number; left: number; width: number; height: number; bottom: number };

const anchorElement = (anchor: string) => document.querySelector(`[data-tour="${CSS.escape(anchor)}"]`);
// Radix marks an open dialog with data-state, not aria-modal. The tour card is a dialog too, so it is left out.
const openDialog = () => document.querySelector('[role="dialog"][data-state="open"]:not(.tour-card)');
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
  const [playing, setPlaying] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetFailure, setResetFailure] = useState<string>();
  const index = active?.index;
  const tourAccount = active?.accountId;

  // Each step moves focus to the card, unless a dialog holds it.
  useEffect(() => {
    if (index === undefined) return;
    if (openDialog()?.contains(document.activeElement)) return;
    card.current?.focus();
  }, [index, tourAccount]);

  const exit = active || failure ? leave : undefined;
  useEffect(() => {
    if (!exit) return;
    const onKey = (event: KeyboardEvent) => {
      // An open dialog takes Escape first and marks it handled. A field outside the card keeps its own Escape.
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (editable(event.target) && !card.current?.contains(event.target as Node)) return;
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
  const onNext = async () => {
    if (!step.action) { active.next(); return; }
    setPlaying(true);
    // The account screen's onApplied calls active.applied, which advances or flags a mismatch.
    try { await playStep(step); } finally { setPlaying(false); }
  };
  const onReset = async () => {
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
      {active.missing && <p role="alert">This tour's account is gone. Reset the scenario to start again.</p>}
      {active.mismatch && <div role="alert" className="tour-mismatch"><p>The account now differs from the tour.</p>
        <Button variant="outline" size="sm" onClick={active.continueAnyway}>Continue anyway</Button></div>}
      <div className="tour-buttons">
        <Button variant="outline" onClick={active.back} disabled={at === 0 || playing}>Back</Button>
        <Button onClick={() => void onNext()} disabled={playing || active.missing}>{at + 1 === tour.steps.length ? 'Finish' : 'Next'}</Button>
        <Button variant="outline" onClick={() => void onReset()} disabled={playing || resetting}>Reset scenario</Button>
        <Button variant="ghost" onClick={active.exit}>Exit</Button>
      </div>
    </div>
  </>;
}
