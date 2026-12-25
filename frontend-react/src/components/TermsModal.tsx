import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { ModalDialog } from './Modal';

interface TermsModalProps {
  open: boolean;
  onClose: () => void;
}

const SECTIONS: Array<{ title: string; body: string }> = [
  {
    title: '01 · Account & ledger storage',
    body: 'Kuberix stores your profile, transactions, and budgets on our server so your ledger stays in sync across sessions. Passwords are salted and hashed with bcrypt and are never stored in plaintext.',
  },
  {
    title: '02 · AI advisor & document imports',
    body: 'When you ask the AI Financial Advisor a question, or upload a receipt or bank statement for parsing, only the relevant summary or document is processed to extract insights. Kuberix does not train models on your personal ledger.',
  },
  {
    title: '03 · Auto-Track notification privacy',
    body: 'When Auto-Track is enabled on Android, payment notifications are parsed locally and sensitive fields (OTPs, PINs, card and account numbers, balances, and full UTR numbers) are automatically redacted before storage. Ignored non-transaction alerts are pruned automatically.',
  },
  {
    title: '04 · Your control, export & deletion',
    body: 'You own your financial data. Download a complete JSON backup or full-history CSV export at any time, revoke all active sessions, or permanently delete your account and all associated records from the Profile tab.',
  },
  {
    title: '05 · Informational disclaimer',
    body: 'Budgeting insights, analytics, and AI suggestions are provided for personal informational tracking only and do not constitute licensed financial, tax, or investment advice.',
  },
];

export const TermsModal: React.FC<TermsModalProps> = ({ open, onClose }) => {
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Terms & Privacy"
      badge={
        <span className="badge badge--brand">
          <ShieldCheck size={12} /> Private by design
        </span>
      }
    >
      <div className="legal">
        {SECTIONS.map((section) => (
          <section key={section.title} className="legal__section">
            <h3>{section.title}</h3>
            <p>{section.body}</p>
          </section>
        ))}
        <button type="button" className="btn btn--brand btn--block" onClick={onClose}>
          I understand
        </button>
      </div>
    </ModalDialog>
  );
};

export default TermsModal;
