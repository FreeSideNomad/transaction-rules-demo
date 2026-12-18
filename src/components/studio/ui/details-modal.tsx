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
// Registered on the first DetailsModal mount, so importing the module changes nothing for the old Studio.
function trackPressed() {
  if (tracking || typeof document === 'undefined') return;
  tracking = true;
  document.addEventListener('pointerdown', event => {
    lastPressed = (event.target as Element | null)?.closest<HTMLElement>('button, a[href], [tabindex]') ?? null;
  }, true);
}

/** Whether the Studio is laid out for a narrow screen: one column, a section picker, the details modal as a sheet. */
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

/** The one place the Studio shows the details of an item chosen from a list: a modal dialog, centred on a wide
 *  screen and a sheet from the bottom under 900px. Opening moves focus into it; closing from any source (Escape,
 *  the close button, a press outside, the parent) returns focus to the element that opened it. */
export function DetailsModal({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: ReactNode }) {
  useEffect(trackPressed, []);
  const opener = useRef<HTMLElement | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  // Layout effects run before any passive effect, so the opener is read before focus moves into the dialog.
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
  // A press outside or Escape unmounts the dialog without blurring the field being typed in, and a field commits
  // on blur: blur it first, so an edit in progress is kept however the modal is closed.
  const close = () => { const active = document.activeElement; if (active instanceof HTMLElement && active.closest('.studio-modal')) active.blur(); onClose(); };
  return <Dialog.Root open onOpenChange={next => { if (!next) close(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="studio-modal-overlay" />
      <Dialog.Content className="studio-modal" aria-describedby={undefined} onOpenAutoFocus={event => { event.preventDefault(); closeButton.current?.focus(); }}
        onCloseAutoFocus={event => event.preventDefault()}>
        <div className="studio-panel-head"><Dialog.Title asChild><h2>{title}</h2></Dialog.Title>
          <Button ref={closeButton} type="button" variant="ghost" size="icon-sm" aria-label={'Close ' + title} data-tour="studio:panel:close" onClick={close}><X /></Button></div>
        <div className="studio-modal-body">{children}</div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
