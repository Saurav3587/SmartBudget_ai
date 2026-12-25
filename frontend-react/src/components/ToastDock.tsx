import React from 'react';
import { X } from 'lucide-react';
import type { Transaction } from '../utils/format';

export interface ToastItem {
  id: number;
  message: string;
  undoToken?: string | null;
  undoIdemKey?: string;
  undoBusy?: boolean;
  /** Fallback metadata used when the server did not return an undo token. */
  undoFallbackTx?: Transaction | null;
}

interface ToastDockProps {
  toasts: ToastItem[];
  /** When the dock nav is visible, lift toasts above it. */
  lifted: boolean;
  onUndo: (item: ToastItem) => void;
  onDismiss: (id: number) => void;
  onPause: (id: number) => void;
  onResume: (id: number) => void;
}

export const ToastDock: React.FC<ToastDockProps> = ({
  toasts,
  lifted,
  onUndo,
  onDismiss,
  onPause,
  onResume,
}) => {
  if (toasts.length === 0) return null;
  return (
    <div
      className={`toast-dock${lifted ? '' : ' toast-dock--plain'}`}
      aria-live="polite"
      aria-atomic="false"
    >
      {toasts.map((toast) => {
        const hasUndo = Boolean(toast.undoToken) || Boolean(toast.undoFallbackTx);
        return (
          <div
            key={toast.id}
            className={`toast${hasUndo ? ' toast--undo' : ''}`}
            onMouseEnter={() => onPause(toast.id)}
            onMouseLeave={() => onResume(toast.id)}
          >
            <span className="toast__msg">{toast.message}</span>
            {hasUndo && (
              <button
                type="button"
                className="toast__undo"
                disabled={toast.undoBusy}
                onClick={() => onUndo(toast)}
              >
                {toast.undoBusy ? 'Restoring…' : 'Undo'}
              </button>
            )}
            <button
              type="button"
              className="toast__close"
              aria-label="Dismiss notification"
              onClick={() => onDismiss(toast.id)}
            >
              <X size={15} />
            </button>
          </div>
        );
      })}
    </div>
  );
};

export default ToastDock;
