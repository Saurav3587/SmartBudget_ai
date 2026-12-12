import React, { useEffect, useRef, useState } from 'react';
import { Send, Square } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import { authFetch } from '../services/authSession';
import { formatApiError, formatMonthLabel, maskCurrency, renderAdvisorText } from '../utils/format';

interface AdvisorMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

interface AdvisorModalProps {
  open: boolean;
  onClose: () => void;
  selectedMonth: string;
  totalIncome: number;
  totalExpenses: number;
  isBalanceHidden: boolean;
  onShowToast: (msg: string) => void;
}

const QUICK_PROMPTS = [
  'Where did I spend the most this month?',
  'Give me a 3-step savings plan based on my ledger.',
  'How healthy is my savings rate right now?',
];

export const AdvisorModal: React.FC<AdvisorModalProps> = ({
  open,
  onClose,
  selectedMonth,
  totalIncome,
  totalExpenses,
  isBalanceHidden,
  onShowToast,
}) => {
  const [messages, setMessages] = useState<AdvisorMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Ask me about your monthly cashflow, top spending categories, or a savings target based on your Kuberix ledger.',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  // Cancel any in-flight AI request on close or unmount so server/Gemini quota is never wasted
  useEffect(() => {
    if (!open && abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
      setLoading(false);
    }
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
    };
  }, [open]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const stopRequest = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setLoading(false);
    onShowToast('Stopped advisor request');
  };

  const sendQuestion = async (questionText: string) => {
    const clean = questionText.trim();
    if (!clean || loading) return;

    const history = messages
      .filter((m) => m.id !== 'welcome')
      .slice(-6)
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        content: m.text.slice(0, 1000),
      }));

    const userMsg: AdvisorMessage = { id: `u_${Date.now()}`, role: 'user', text: clean };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await authFetch('/api/insights/advisor/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: clean,
          history,
          month: selectedMonth,
        }),
        signal: controller.signal,
      });
      if (!res) return;
      const data = (await res.json().catch(() => ({}))) as { reply?: string; answer?: string; detail?: string };
      if (!res.ok) {
        const errMsg = formatApiError(data, 'Financial Advisor is unavailable right now.');
        setMessages((prev) => [
          ...prev,
          { id: `e_${Date.now()}`, role: 'assistant', text: errMsg },
        ]);
        return;
      }
      const reply = (data.reply || data.answer || 'No advice generated.').trim();
      setMessages((prev) => [...prev, { id: `a_${Date.now()}`, role: 'assistant', text: reply }]);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (err instanceof DOMException && err.name === 'TimeoutError') {
        setMessages((prev) => [
          ...prev,
          { id: `e_${Date.now()}`, role: 'assistant', text: 'The Advisor took too long to respond. Please try again.' },
        ]);
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          text: 'Could not reach the Financial Advisor right now. Please try again shortly.',
        },
      ]);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setLoading(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Financial Advisor"
      badge={<span className="sheet-badge">Ledger-Aware</span>}
      cardClassName="advisor-sheet-card"
    >
      <div className="advisor-summary-strip">
        <span>{formatMonthLabel(selectedMonth)}</span>
        <span>Income: {maskCurrency(totalIncome, isBalanceHidden)}</span>
        <span>Expenses: {maskCurrency(totalExpenses, isBalanceHidden)}</span>
      </div>

      <div className="advisor-quick-chips">
        {QUICK_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            className="sim-preset-chip"
            disabled={loading}
            onClick={() => void sendQuestion(prompt)}
          >
            {prompt}
          </button>
        ))}
      </div>

      <div className="advisor-messages-box" aria-live="polite">
        {messages.map((msg) => (
          <div key={msg.id} className={`advisor-bubble ${msg.role}`}>
            {msg.role === 'assistant' ? renderAdvisorText(msg.text, isBalanceHidden) : msg.text}
          </div>
        ))}
        {loading && <div className="advisor-bubble assistant">Analyzing your ledger...</div>}
        <div ref={endRef} />
      </div>

      <p className="advisor-disclaimer" role="note">
        AI-generated guidance for information only — not licensed financial, tax, or investment
        advice. Verify important decisions independently.
      </p>

      <form
        className="advisor-input-row"
        onSubmit={(e) => {
          e.preventDefault();
          void sendQuestion(input);
        }}
      >
        <input
          type="text"
          className="ledger-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about your spending or savings..."
          maxLength={400}
        />
        {loading ? (
          <button
            type="button"
            className="advisor-send-btn stop"
            onClick={stopRequest}
            aria-label="Stop generating"
          >
            <Square size={15} />
          </button>
        ) : (
          <button
            type="submit"
            className="advisor-send-btn"
            disabled={!input.trim()}
            aria-label="Send question"
          >
            <Send size={16} />
          </button>
        )}
      </form>
    </ModalDialog>
  );
};

export default AdvisorModal;
