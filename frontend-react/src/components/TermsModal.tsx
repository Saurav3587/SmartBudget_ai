import React from 'react';
import { ModalDialog } from './ModalDialog';

interface TermsModalProps {
  open: boolean;
  onClose: () => void;
}

export const TermsModal: React.FC<TermsModalProps> = ({ open, onClose }) => {
  return (
    <ModalDialog open={open} onClose={onClose} title="Terms & Privacy Notice" variant="card">
      <div className="terms-modal-content">
        <section>
          <h4>1. Account &amp; Ledger Storage</h4>
          <p>
            Kuberix stores your account profile, transactions, budgets, holdings, and watchlist on our
            server so your ledger stays synchronized across sessions. Passwords are salted and hashed with
            bcrypt and are never stored in plaintext.
          </p>
        </section>
        <section>
          <h4>2. AI Advisor &amp; Document Imports</h4>
          <p>
            When you explicitly ask the AI Financial Advisor a question or upload a receipt image or bank
            statement for parsing, only the relevant summary or uploaded document is processed to extract
            financial insights. Kuberix does not train models on your personal ledger.
          </p>
        </section>
        <section>
          <h4>3. Auto-Track Notification Privacy</h4>
          <p>
            When Auto-Track is enabled on Android, payment notifications are parsed locally and sensitive
            fields (OTPs, PINs, card/account numbers, balances, and full UTR numbers) are automatically
            redacted before storage. Ignored non-transaction alerts are pruned automatically.
          </p>
        </section>
        <section>
          <h4>4. Your Control, Export &amp; Deletion</h4>
          <p>
            You own your financial data. You can download a complete JSON backup or full-history CSV export
            at any time, revoke all active sessions, or permanently delete your account and all associated
            records from the Profile tab.
          </p>
        </section>
        <section>
          <h4>5. Informational Disclaimer</h4>
          <p>
            Budgeting insights, analytics, market quotes, and AI suggestions are provided for personal
            informational tracking only and do not constitute licensed financial, tax, or investment advice.
          </p>
        </section>
        <button type="button" className="primary-action-btn" onClick={onClose}>
          I Understand
        </button>
      </div>
    </ModalDialog>
  );
};
