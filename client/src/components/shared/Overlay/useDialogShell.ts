import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export interface UseDialogShellOptions {
  isOpen: boolean;
  /** Called on Escape (unless `disableEscapeClose`). */
  onClose: () => void;
  /** Suspends Escape-driven close (e.g. while a form is submitting). */
  disableEscapeClose?: boolean;
  /**
   * Element focused when the dialog opens. Defaults to the container itself
   * (the `tabIndex={-1}` panel div returned as `containerRef`) — the
   * convention `Modal`/`FormDialog` use. `ConfirmationDialog` passes its
   * Cancel button ref instead, per the alertdialog convention of focusing
   * the least-destructive action.
   */
  initialFocusRef?: RefObject<HTMLElement | null>;
}

export function useDialogShell({
  isOpen,
  onClose,
  disableEscapeClose = false,
  initialFocusRef,
}: UseDialogShellOptions) {
  const containerRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    previouslyFocused.current = document.activeElement as HTMLElement | null;
    (initialFocusRef?.current ?? containerRef.current)?.focus();

    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const root = document.getElementById('root');
    const madeInert: HTMLElement[] = [];
    if (root) {
      for (const child of Array.from(root.children)) {
        const element = child as HTMLElement;
        if (!element.hasAttribute('inert')) {
          element.setAttribute('inert', '');
          madeInert.push(element);
        }
      }
    }

    const getFocusable = (): HTMLElement[] => {
      const container = containerRef.current;
      if (!container) return [];
      return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      // Portaled dialogs opened from a drawer own their own Escape and Tab events.
      const dialog = event.target instanceof Element ? event.target.closest('[role="dialog"]') : null;
      if (dialog && dialog !== containerRef.current && !containerRef.current?.contains(dialog)) return;
      if (event.key === 'Escape') {
        // A nested control (an open Select list, a menu) already handled this Escape.
        if (disableEscapeClose || event.defaultPrevented) return;
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== 'Tab') return;

      const container = containerRef.current;
      const focusable = getFocusable();
      if (!container || focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (event.shiftKey) {
        if (active === first || !active || !container.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !active || !container.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousBodyOverflow;
      for (const element of madeInert) element.removeAttribute('inert');
      previouslyFocused.current?.focus();
    };
  }, [isOpen, disableEscapeClose, onClose, initialFocusRef]);

  return { containerRef };
}
