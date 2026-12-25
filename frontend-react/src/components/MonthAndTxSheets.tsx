import React, { useEffect, useState } from 'react';
import { CircleAlert, Pencil, Trash } from 'lucide-react';
import { ModalDialog } from './Modal';
import { getCategoryMeta } from '../lib/categoryMeta';
import { formatDate, maskCurrency, type Transaction } from '../utils/format';

interface TxSheetProps {
  tx: Transaction | null;
  isBalanceHidden: boolean;
  onClose: () => void;
  onEdit: (tx: Transaction) => void;
  onDelete: (tx: Transaction) => Promise<void>;
}

export const TxSheet: React.FC<TxSheetProps> = ({
  tx,
  isBalanceHidden,
  onClose,
  onEdit,
  onDelete,
}) => {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!tx) return;
    setConfirming(false);
    setDeleting(false);
  }, [tx]);

  if (!tx) return null;

  const isIncome = tx.type === 'income';
  const meta = getCategoryMeta(tx.title);
  const Icon = meta.icon;
  const editBlocked = isBalanceHidden || tx.amount === null || tx.amount === undefined;
  const dateLabel = formatDate(tx.date || tx.created_at);
  const desc = tx.note ?? (tx.description && tx.description !== 'No description' && tx.description !== 'Income received' ? tx.description : '');

  return (
    <ModalDialog
      open={Boolean(tx)}
      onClose={onClose}
      title="Transaction details"
      badge={
        <span className={`badge ${isIncome ? 'badge--green' : 'badge--brand'}`}>
          {tx.type}
        </span>
      }
    >
      <div className="tx-sheet-summary">
        <span className={`tx-row__icon ${meta.tone}`} aria-hidden="true">
          <Icon size={19} />
        </span>
        <div className="tx-sheet-summary__main">
          <span className="tx-sheet-summary__title">{tx.title}</span>
          <span className="tx-sheet-summary__meta">
            {dateLabel}
            {desc ? ` · ${desc}` : ''}
          </span>
        </div>
        <span className={`tx-sheet-summary__amt${isIncome ? ' is-in' : ''}`}>
          {isIncome ? '+' : '−'}
          {maskCurrency(Number(tx.amount || 0), isBalanceHidden)}
        </span>
      </div>

      {!confirming ? (
        <div className="action-list">
          <button
            type="button"
            className="action-row action-row--brand"
            disabled={editBlocked}
            onClick={() => onEdit(tx)}
          >
            <span className="action-row__ico" aria-hidden="true">
              <Pencil size={17} />
            </span>
            <span className="action-row__body">
              Edit transaction
              <small>
                {editBlocked
                  ? 'Show balances first to edit the amount'
                  : 'Change amount, category, note, or date'}
              </small>
            </span>
          </button>
          <button
            type="button"
            className="action-row action-row--danger"
            onClick={() => setConfirming(true)}
          >
            <span className="action-row__ico" aria-hidden="true">
              <Trash size={17} />
            </span>
            <span className="action-row__body">
              Delete transaction
              <small>You can undo right after deleting</small>
            </span>
          </button>
        </div>
      ) : (
        <div className="confirm-box">
          <div className="confirm-box__head">
            <span className="confirm-box__ico" aria-hidden="true">
              <CircleAlert size={18} />
            </span>
            <div>
              <strong>Delete this {tx.type}?</strong>
              <p>
                {tx.title} · {maskCurrency(Number(tx.amount || 0), isBalanceHidden)} will be removed
                from your ledger. Keep the Undo toast handy if you change your mind.
              </p>
            </div>
          </div>
          <div className="sheet-actions">
            <button
              type="button"
              className="btn btn--soft"
              onClick={() => setConfirming(false)}
              disabled={deleting}
            >
              Keep it
            </button>
            <button
              type="button"
              className="btn btn--danger-solid"
              disabled={deleting}
              onClick={async () => {
                setDeleting(true);
                try {
                  await onDelete(tx);
                } finally {
                  setDeleting(false);
                }
              }}
            >
              {deleting ? (
                <>
                  <span className="btn__spinner" aria-hidden="true" />
                  Deleting…
                </>
              ) : (
                <>
                  <Trash size={16} />
                  Delete
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </ModalDialog>
  );
};

export default TxSheet;
