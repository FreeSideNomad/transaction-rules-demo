import { useRef, useState, type ReactNode } from 'react';
import { Button } from './ui/button';
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from './ui/dialog';

// Buttons stay focusable while busy (aria-disabled, with guards), so focus is not thrown out of the dialog.
const busyClass = 'aria-disabled:pointer-events-none aria-disabled:opacity-50';

const firstField = 'input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled)';

/** The one shell every state-changing action opens in: a title, a line saying what will happen, its inputs and its buttons. */
export function ActionDialog({ open, onOpenChange, title, summary, children, error, busy = false, primary, secondary, initialFocus = 'first-field' }: {
  open: boolean;
  /** False on Cancel and Escape. Callers also close on success. */
  onOpenChange: (open: boolean) => void;
  title: string;
  /** One line: what will happen, from the current inputs. */
  summary: ReactNode;
  /** Inputs and preview results. */
  children?: ReactNode;
  error?: string;
  /** Disables every button (aria-disabled, so keyboard focus stays where it is). */
  busy?: boolean;
  /** Without one, the only button is Close. */
  primary?: { label: string; form?: string; onClick?: () => void; variant?: 'default' | 'destructive' };
  secondary?: { label: string; onClick: () => void };
  initialFocus?: 'first-field' | 'primary';
}) {
  const body = useRef<HTMLDivElement>(null);
  const primaryButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  // The dialog has no trigger of its own, so it hands focus back to whatever had it when it opened.
  // (Buttons that open it focus themselves first, as Safari and Firefox on macOS do not on click.)
  const [opener] = useState(() => document.activeElement);
  const guarded = (action?: () => void) => () => { if (!busy) action?.(); };

  // Escape must not close it while a request is in flight; its answer would have nowhere to go.
  return <Dialog open={open} onOpenChange={next => { if (!busy) onOpenChange(next); }}>
    <DialogContent data-tour="dialog"
      // A click on the page behind must not throw away what has been typed. Escape and Cancel close.
      onInteractOutside={event => event.preventDefault()}
      onCloseAutoFocus={event => {
        event.preventDefault();
        if (opener instanceof HTMLElement && opener !== document.body && opener.isConnected) { opener.focus({ preventScroll: true }); return; }
        // The opener is gone (the page re-rendered without it): land on the page heading rather than nowhere.
        const heading = document.querySelector<HTMLElement>('main h1');
        heading?.setAttribute('tabindex', '-1');
        heading?.focus();
      }}
      onOpenAutoFocus={event => {
        event.preventDefault();
        const field = initialFocus === 'first-field' ? body.current?.querySelector<HTMLElement>(firstField) : null;
        (field ?? primaryButton.current ?? cancelButton.current)?.focus();
      }}>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{summary}</DialogDescription>
      </DialogHeader>
      <DialogBody ref={body}>
        {children}
        {error && <p className="notice error" role="alert" data-tour="dialog:error">{error}</p>}
      </DialogBody>
      <DialogFooter>
        <Button ref={cancelButton} type="button" variant="outline" data-tour="dialog:close" className={busyClass} aria-disabled={busy || undefined}
          onClick={guarded(() => onOpenChange(false))}>
          {primary ? 'Cancel' : 'Close'}
        </Button>
        {secondary && <Button type="button" variant="outline" className={busyClass} aria-disabled={busy || undefined}
          data-tour="dialog:preview" onClick={guarded(secondary.onClick)}>{secondary.label}</Button>}
        {primary && <Button ref={primaryButton} data-tour="dialog:apply" variant={primary.variant ?? 'default'} className={busyClass} aria-disabled={busy || undefined}
          type={primary.form ? 'submit' : 'button'} form={primary.form} onClick={primary.onClick ? guarded(primary.onClick) : undefined}>{primary.label}</Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
