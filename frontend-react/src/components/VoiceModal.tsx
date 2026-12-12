import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Mic, MicOff, Sparkles } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import { authFetch, createIdempotencyKey } from '../services/authSession';
import {
  formatApiError,
  maskCurrency,
  parseVoiceCommand,
  todayYmd,
} from '../utils/format';

interface VoiceModalProps {
  open: boolean;
  onClose: () => void;
  isBalanceHidden: boolean;
  customCategories: string[];
  onSaved: () => void;
  onShowToast: (msg: string) => void;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechCtor = new () => BrowserSpeechRecognition;

const VOICE_EXAMPLES = [
  'Spent 320 on Swiggy lunch',
  'Paid 1450 electricity bill',
  'Received 12000 freelance payment',
];

export const VoiceModal: React.FC<VoiceModalProps> = ({
  open,
  onClose,
  isBalanceHidden,
  customCategories,
  onSaved,
  onShowToast,
}) => {
  const [commandText, setCommandText] = useState('');
  const [entryDate, setEntryDate] = useState(() => todayYmd());
  const [listening, setListening] = useState(false);
  const [saving, setSaving] = useState(false);
  const [micNote, setMicNote] = useState<string | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const idemKeyRef = useRef<string | null>(null);

  const speechCtor = useMemo<SpeechCtor | null>(() => {
    if (typeof window === 'undefined') return null;
    const w = window as unknown as {
      SpeechRecognition?: SpeechCtor;
      webkitSpeechRecognition?: SpeechCtor;
    };
    return w.SpeechRecognition || w.webkitSpeechRecognition || null;
  }, []);

  useEffect(() => {
    if (!open && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
      setListening(false);
    }
    if (open) {
      setEntryDate(todayYmd());
      setMicNote(null);
    }
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
    };
  }, [open]);

  const parsed = useMemo(
    () => parseVoiceCommand(commandText, customCategories),
    [commandText, customCategories],
  );

  const toggleMic = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    if (!speechCtor) {
      setMicNote(
        'Browser speech capture is unavailable on this device — use your keyboard microphone or type a quick command below.',
      );
      return;
    }
    try {
      const rec = new speechCtor();
      rec.lang = 'en-IN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          setCommandText(transcript);
          setMicNote(null);
        }
      };
      rec.onerror = () => {
        setMicNote('Could not capture voice audio. Type or use your keyboard dictation below.');
        setListening(false);
      };
      rec.onend = () => {
        setListening(false);
      };
      recognitionRef.current = rec;
      setListening(true);
      setMicNote('Listening... speak an amount and category.');
      rec.start();
    } catch {
      setListening(false);
      setMicNote('Voice microphone unavailable — type or dictate directly in the input box.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!parsed) {
      onShowToast('Include a valid amount (e.g. "Spent 250 on coffee")');
      return;
    }
    setSaving(true);
    if (!idemKeyRef.current) idemKeyRef.current = createIdempotencyKey();
    try {
      const isIncome = parsed.type === 'income';
      const url = isIncome ? '/api/income/' : '/api/expenses/';
      const body = isIncome
        ? {
            amount: parsed.amount,
            source: parsed.category,
            note: parsed.description,
            date: entryDate,
          }
        : {
            amount: parsed.amount,
            category: parsed.category,
            description: parsed.description,
            date: entryDate,
          };
      const res = await authFetch(url, {
        method: 'POST',
        idempotencyKey: idemKeyRef.current,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res) return;
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        onShowToast(formatApiError(err, 'Could not record quick entry'));
        return;
      }
      idemKeyRef.current = null;
      setCommandText('');
      onSaved();
      onShowToast(
        isBalanceHidden
          ? `Recorded ${parsed.type} (${parsed.category})`
          : `Recorded ${parsed.type}: ${maskCurrency(parsed.amount, false)} (${parsed.category})`,
      );
      onClose();
    } catch {
      onShowToast('Unable to save entry right now');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Voice & Quick Command"
      badge={<span className="sheet-badge">Hands-Free</span>}
      cardClassName="voice-sheet-card"
    >
      <div className="modal-body-stack">
        <div className="voice-mic-row">
          <button
            type="button"
            className={`voice-mic-btn${listening ? ' listening' : ''}`}
            onClick={toggleMic}
            aria-label={listening ? 'Stop listening' : 'Start voice capture'}
          >
            {listening ? <MicOff size={20} /> : <Mic size={20} />}
            <span>
              {listening
                ? 'Stop Listening'
                : speechCtor
                  ? 'Tap to Speak'
                  : 'Use Keyboard Dictation'}
            </span>
          </button>
          {micNote && <p className="voice-mic-note">{micNote}</p>}
        </div>

        <form className="modal-body-stack" onSubmit={(e) => void handleSave(e)}>
          <label className="field-label">
            <span>Type or Dictate Natural Command</span>
            <input
              type="text"
              className="ledger-input"
              value={commandText}
              onChange={(e) => { setCommandText(e.target.value); idemKeyRef.current = null; }}
              placeholder="e.g. Spent 350 on lunch or Received 5000 freelance"
            />
          </label>

          <div className="sim-presets-row">
            {VOICE_EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                className="sim-preset-chip"
                onClick={() => setCommandText(ex)}
              >
                {ex}
              </button>
            ))}
          </div>

          <label className="field-label">
            <span>Entry Date</span>
            <input
              type="date"
              className="ledger-input"
              value={entryDate}
              max={todayYmd()}
              onChange={(e) => setEntryDate(e.target.value)}
            />
          </label>

          {parsed && (
            <div className="voice-preview-box">
              <div className="voice-preview-head">
                <Sparkles size={14} />
                <strong>Parsed Preview</strong>
                <span className={`sheet-badge ${parsed.type === 'income' ? 'income-badge' : 'expense-badge'}`}>
                  {parsed.type}
                </span>
              </div>
              <p>
                Amount: <strong>{maskCurrency(parsed.amount, isBalanceHidden)}</strong> ·{' '}
                {parsed.type === 'income' ? 'Source' : 'Category'}: <strong>{parsed.category}</strong>
              </p>
              <p className="voice-preview-desc">Note: {parsed.description}</p>
            </div>
          )}

          <button type="submit" className="primary-action-btn" disabled={!parsed || saving}>
            {saving ? 'Recording...' : 'Add to Ledger'}
          </button>
        </form>
      </div>
    </ModalDialog>
  );
};

export default VoiceModal;
