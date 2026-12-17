import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Dialog } from 'radix-ui';
import { X } from 'lucide-react';
import { Button } from '../../ui/button';
import { onTestReset } from '../../../lib/test-reset';

// Keep in step with the `@media (max-width: 900px)` block in studio.css, which hides the section list and shows
// the section picker at the same width: the picker carries the tour's anchor only while this query matches.
const NARROW = '(max-width: 900px)';

// Safari does not focus a button on click, so the opener is also tracked as the last control pressed.
let lastPressed: HTMLElement | null = null;
let tracking = false;
onTestReset(() => { lastPressed = null; });
// Registered on the first SidePanel mount, so importing the module changes nothing for the old Studio.
function trackPressed() {
  if (tracking || typeof document === 'undefined') return;
  tracking = true;
  document.addEventListener('pointerdown', event => {
    lastPressed = (event.target as Element | null)?.closest<HTMLElement>('button, a[href], [tabindex]') ?? null;
  }, true);
}

/** Whether the Studio is laid out for a narrow screen: one column, a section picker, sheets. */
export function useNarrow() {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  useEffect(() => {
    const query = window.matchMedia(NARROW);
    const update = () => setNarrow(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return narrow;
}

/** A complementary panel on wide screens, a sheet under 900px. Opening moves focus into it; closing from any source
 *  (Escape, the close button, the parent) returns focus to the element that opened it. */
export function SidePanel({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: ReactNode }) {
  const narrow = useNarrow();
  useEffect(trackPressed, []);
  const opener = useRef<HTMLElement | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  // Layout effects run before any passive effect, so the opener is read before focus moves into the panel.
  useLayoutEffect(() => { if (!open) return;
    const active = document.activeElement as HTMLElement | null;
    // Safari may report a tabindex ancestor (the page's <main>) as active after a button click, so only a control counts.
    opener.current = active?.matches('button, a[href], input, select, textarea, [role="button"]') ? active : lastPressed; }, [open]);
  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    return () => { opener.current?.focus(); };
  }, [open]);
  if (!open) return null;
  const heading = <div className="studio-panel-head"><h2>{title}</h2>
    <Button ref={closeButton} type="button" variant="ghost" size="icon-sm" aria-label={'Close ' + title} data-tour="studio:panel:close" onClick={onClose}><X /></Button></div>;
  if (narrow) return <Dialog.Root open onOpenChange={next => { if (!next) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="studio-sheet-overlay" />
      <Dialog.Content className="studio-sheet" aria-describedby={undefined} onOpenAutoFocus={event => { event.preventDefault(); closeButton.current?.focus(); }}
        onCloseAutoFocus={event => event.preventDefault()}>
        <Dialog.Title className="sr-only">{title}</Dialog.Title>
        {heading}{children}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
  // An Escape a menu or popover inside the panel already used is marked defaultPrevented and does not close the panel.
  return <aside className="studio-panel" aria-label={title}
    onKeyDown={event => { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); onClose(); } }}>
    {heading}{children}
  </aside>;
}
