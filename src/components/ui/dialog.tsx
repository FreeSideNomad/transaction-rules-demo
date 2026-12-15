import * as React from 'react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { cn } from '../../lib/utils';

export const Dialog = DialogPrimitive.Root;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent({ className, children, ...props }: React.ComponentProps<typeof DialogPrimitive.Content>) {
  return <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className="dialog-overlay" />
    <DialogPrimitive.Content className={cn('dialog-content', className)} {...props}>{children}</DialogPrimitive.Content>
  </DialogPrimitive.Portal>;
}

export const DialogHeader = ({ className, ...props }: React.ComponentProps<'div'>) => <div className={cn('dialog-header', className)} {...props} />;
export const DialogBody = ({ className, ...props }: React.ComponentProps<'div'>) => <div className={cn('dialog-body', className)} {...props} />;
export const DialogFooter = ({ className, ...props }: React.ComponentProps<'div'>) => <div className={cn('dialog-footer', className)} {...props} />;
export const DialogTitle = ({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) =>
  <DialogPrimitive.Title className={cn('dialog-title', className)} {...props} />;
export const DialogDescription = ({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) =>
  <DialogPrimitive.Description className={cn('dialog-description', className)} {...props} />;
