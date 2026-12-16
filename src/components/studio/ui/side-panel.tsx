import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Dialog } from 'radix-ui';
import { X } from 'lucide-react';
import { Button } from '../../ui/button';

const NARROW = '(max-width: 900px)';

function useNarrow() {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  useEffect(() => {
    const query = window.matchMedia(NARROW);
    const update = () => setNarrow(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return narrow;
}

/** A complementary panel on wide screens, a sheet under 900px. Escape closes it and focus returns to the opener. */
export function SidePanel({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: ReactNode }) {
  const narrow = useNarrow();
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current) opener.current = document.activeElement as HTMLElement | null;
  wasOpen.current = open;
  const close = () => { onClose(); requestAnimationFrame(() => opener.current?.focus()); };
  useEffect(() => {
    if (!open || narrow) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });
  if (!open) return null;
  const heading = <div className="studio-panel-head"><h2>{title}</h2>
    <Button type="button" variant="ghost" size="icon-sm" aria-label={'Close ' + title} onClick={close}><X /></Button></div>;
  if (narrow) return <Dialog.Root open onOpenChange={next => { if (!next) close(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="studio-sheet-overlay" />
      <Dialog.Content className="studio-sheet" aria-describedby={undefined} onCloseAutoFocus={event => event.preventDefault()}>
        <Dialog.Title className="sr-only">{title}</Dialog.Title>
        {heading}{children}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
  return <aside className="studio-panel" aria-label={title}>{heading}{children}</aside>;
}
