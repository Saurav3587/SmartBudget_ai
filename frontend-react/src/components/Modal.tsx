import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface ModalDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  badge?: React.ReactNode;
  variant?: 'sheet' | 'card';
  className?: string;
  hideClose?: boolean;
  children: React.ReactNode;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Stack of currently-open dialogs so Escape / Tab-trap / overlay clicks only
 * affect the TOPMOST dialog when modals nest (e.g. Terms over Auth).
 */
const dialogStack: symbol[] = [];

function visibleFocusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement,
  );
}

export const ModalDialog: React.FC<ModalDialogProps> = ({
  open,
  onClose,
  title,
  badge,
  variant = 'sheet',
  className = '',
  hideClose = false,
  children,
}) => {
  const titleId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  // Latest onClose in a ref: inline onClose props change identity every render.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const stackId = Symbol('modal');
    dialogStack.push(stackId);
    const isTopmost = () => dialogStack[dialogStack.length - 1] === stackId;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Focus ONCE on open: prefer an explicit [data-autofocus] / first form field.
    const focusTimer = window.setTimeout(() => {
      const root = containerRef.current;
      if (!root || !isTopmost()) return;
      const preferred =
        root.querySelector<HTMLElement>('[data-autofocus]') ??
        root.querySelector<HTMLElement>(
          'input:not([disabled]):not([type="hidden"]):not([type="checkbox"]), textarea:not([disabled]), select:not([disabled])',
        );
      const target = preferred ?? visibleFocusables(root)[0] ?? root;
      target.focus({ preventScroll: true });
      if (target instanceof HTMLInputElement && target.type === 'text') {
        const end = target.value.length;
        try {
          target.setSelectionRange(end, end);
        } catch {
          // Non-text-like inputs reject selection ranges; ignore.
        }
      }
    }, 60);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isTopmost()) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const root = containerRef.current;
      if (!root) return;
      const focusables = visibleFocusables(root);
      if (focusables.length === 0) {
        event.preventDefault();
        root.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey) {
        if (document.activeElement === first || !root.contains(document.activeElement)) {
          event.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !root.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown, true);
      const idx = dialogStack.indexOf(stackId);
      if (idx >= 0) dialogStack.splice(idx, 1);
      if (dialogStack.length === 0) document.body.style.overflow = prevOverflow;
      // Restore focus to the opener (only if nothing else claimed focus).
      const prev = previousFocusRef.current;
      if (prev && document.contains(prev)) {
        window.setTimeout(() => prev.focus({ preventScroll: true }), 0);
      }
    };
    // Intentionally only [open]: re-running on onClose identity caused focus-steal regressions.
  }, [open]);

  if (!open) return null;

  const baseClass = variant === 'sheet' ? 'sheet' : 'modal-card';
  // Portal to <body>: animated/transformed ancestors (tab panels, screens)
  // would otherwise become the containing block for this fixed overlay.
  return createPortal(
    <div
      className="modal-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCloseRef.current();
      }}
    >
      <div
        ref={containerRef}
        className={`${baseClass}${className ? ` ${className}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        {variant === 'sheet' && <div className="sheet__handle" aria-hidden="true" />}
        <div className="sheet__head">
          <div className="sheet__title-wrap">
            <h2 id={titleId} className="sheet__title">
              {title}
            </h2>
            {badge}
          </div>
          {!hideClose && (
            <button
              type="button"
              className="sheet__close"
              onClick={() => onCloseRef.current()}
              aria-label={`Close ${title}`}
            >
              <X size={18} />
            </button>
          )}
        </div>
        <div className="sheet__body">{children}</div>
      </div>
    </div>,
    document.body,
  );
};

export default ModalDialog;
