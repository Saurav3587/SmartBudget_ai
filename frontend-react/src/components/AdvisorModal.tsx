import React, { useEffect, useRef, useState } from 'react';
import { Lightbulb, Send, Sparkles, Square } from 'lucide-react';
import { ModalDialog } from './Modal';
import { authFetch } from '../services/authSession';
import {
  formatApiError,
  formatMonthLabel,
  maskCurrency,
  renderAdvisorText,
} from '../utils/format';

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

const WELCOME_TEXT =
  'Hi, I am your Kuberix advisor. Ask me about your monthly cashflow, top spending categories, or a savings target — I read the same ledger you do.';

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
    { id: 'welcome', role: 'assistant', text: WELCOME_TEXT },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  // Cancel any in-flight AI request on close/unmount so quota is never wasted.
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
    if (!open) return;
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, loading, open]);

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
        body: JSON.stringify({ question: clean, history, month: selectedMonth }),
        signal: controller.signal,
      });
      if (!res) return;
      const data = (await res.json().catch(() => ({}))) as {
        reply?: string;
        answer?: string;
        detail?: string;
      };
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
      const text =
        err instanceof DOMException && err.name === 'TimeoutError'
          ? 'The advisor took too long to respond. Please try again.'
          : 'Could not reach the Financial Advisor right now. Please try again shortly.';
      setMessages((prev) => [...prev, { id: `e_${Date.now()}`, role: 'assistant', text }]);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setLoading(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="AI Financial Advisor"
      badge={<span className="badge badge--brand">Ledger-aware</span>}
      className="advisor-sheet"
    >
      <div className="advisor-strip">
        <span className="advisor-strip__month">{formatMonthLabel(selectedMonth)}</span>
        <span className="advisor-strip__stat">
          In <b>{maskCurrency(totalIncome, isBalanceHidden)}</b>
        </span>
        <span className="advisor-strip__stat">
          Out <b>{maskCurrency(totalExpenses, isBalanceHidden)}</b>
        </span>
      </div>

      <div className="advisor-prompts" aria-label="Suggested questions">
        {QUICK_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            className="advisor-prompt"
            disabled={loading}
            onClick={() => void sendQuestion(prompt)}
          >
            <Lightbulb size={13} />
            <span>{prompt}</span>
          </button>
        ))}
      </div>

      <div className="advisor-chat" aria-live="polite" aria-label="Conversation">
        {messages.map((msg, idx) => (
          <div
            key={msg.id}
            className={`chat-msg chat-msg--${msg.role}${idx === 0 ? ' chat-msg--first' : ''}`}
          >
            {msg.role === 'assistant' && (
              <span className="chat-avatar" aria-hidden="true">
                <Sparkles size={14} />
              </span>
            )}
            <div className="chat-bubble">
              {msg.role === 'assistant' ? (
                <div className="advisor-md">{renderAdvisorText(msg.text, isBalanceHidden)}</div>
              ) : (
                <p>{msg.text}</p>
              )}
            </div>
          </div>
        ))}
        {loading && (
          <div className="chat-msg chat-msg--assistant">
            <span className="chat-avatar" aria-hidden="true">
              <Sparkles size={14} />
            </span>
            <div className="chat-bubble chat-bubble--typing" aria-label="Advisor is thinking">
              <i />
              <i />
              <i />
              <span>Reading your ledger…</span>
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <p className="advisor-disclaimer" role="note">
        AI-generated guidance for information only — not licensed financial, tax, or investment
        advice. Verify important decisions independently.
      </p>

      <form
        className="chat-composer"
        onSubmit={(e) => {
          e.preventDefault();
          void sendQuestion(input);
        }}
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about your spending or savings…"
          maxLength={400}
          aria-label="Ask the financial advisor"
          disabled={loading}
        />
        {loading ? (
          <button type="button" className="chat-send chat-send--stop" onClick={stopRequest} aria-label="Stop generating">
            <Square size={15} fill="currentColor" />
          </button>
        ) : (
          <button
            type="submit"
            className="chat-send"
            disabled={!input.trim()}
            aria-label="Send question"
          >
            <Send size={17} />
          </button>
        )}
      </form>
    </ModalDialog>
  );
};

export default AdvisorModal;
