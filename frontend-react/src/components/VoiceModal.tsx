import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Check, Mic, MicOff, Sparkles } from 'lucide-react';
import { ModalDialog } from './Modal';
import { categoryTone } from '../lib/categoryMeta';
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
  onSaved: (message: string) => void;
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
  const [error, setError] = useState('');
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

  // Reset when opened.
  useEffect(() => {
    if (!open) return;
    setError('');
    setSaving(false);
    setListening(false);
    setMicNote(null);
    idemKeyRef.current = null;
  }, [open]);

  // Stop any active recognition when the sheet closes or unmounts.
  useEffect(() => {
    if (!open && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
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
        'Browser speech capture is unavailable on this device — type or use your keyboard microphone below.',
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
          setError('');
          idemKeyRef.current = null;
          setMicNote('Captured — review the parsed preview and save.');
        }
      };
      rec.onerror = () => {
        setMicNote('Could not capture voice audio. Type or use keyboard dictation instead.');
        setListening(false);
      };
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      setListening(true);
      setMicNote('Listening… say something like "Spent 250 on coffee".');
      rec.start();
    } catch {
      setListening(false);
      setMicNote('Voice microphone unavailable — type or dictate directly in the box below.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError('');
    if (!parsed) {
      setError('Include a valid amount, e.g. "Spent 250 on coffee".');
      return;
    }
    if (!entryDate) {
      setError('Pick a date for this entry.');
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
        const message = formatApiError(err, 'Could not record quick entry.');
        setError(message);
        onShowToast(message);
        return;
      }
      idemKeyRef.current = null;
      setCommandText('');
      onSaved(
        isBalanceHidden
          ? `Recorded ${parsed.type} (${parsed.category})`
          : `Recorded ${parsed.type}: ${maskCurrency(parsed.amount, false)} (${parsed.category})`,
      );
    } catch {
      setError('Unable to save entry right now.');
      onShowToast('Unable to save entry right now');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Voice & quick entry"
      badge={<span className="badge badge--brand">Hands-free</span>}
    >
      <form className="form-stack" onSubmit={(e) => void handleSave(e)} noValidate>
        <div className={`voice-mic${listening ? ' is-listening' : ''}`}>
          <button
            type="button"
            className="voice-mic__btn"
            onClick={toggleMic}
            aria-label={listening ? 'Stop listening' : 'Start voice capture'}
            aria-pressed={listening}
          >
            {listening ? <MicOff size={22} /> : <Mic size={22} />}
          </button>
          <div className="voice-mic__copy">
            <strong>{listening ? 'Listening…' : speechCtor ? 'Tap to speak' : 'Use keyboard dictation'}</strong>
            <span>{micNote || 'Say an amount and what it was for. We’ll parse it into a ledger entry.'}</span>
          </div>
        </div>

        {error && (
          <div className="form-error" role="alert">
            <Sparkles size={15} />
            <span>{error}</span>
          </div>
        )}

        <div className="field">
          <label className="field__label" htmlFor="voice-command">
            Natural command
          </label>
          <div className="field__control">
            <span className="field__icon" aria-hidden="true">
              <Sparkles size={17} />
            </span>
            <input
              id="voice-command"
              type="text"
              value={commandText}
              onChange={(e) => {
                setCommandText(e.target.value);
                setError('');
                idemKeyRef.current = null;
              }}
              placeholder="e.g. Spent 350 on lunch or Received 5000 freelance"
              autoComplete="off"
            />
          </div>
        </div>

        <div className="chip-row" aria-label="Examples">
          {VOICE_EXAMPLES.map((ex) => (
            <button
              key={ex}
              type="button"
              className="chip chip--sm"
              onClick={() => {
                setCommandText(ex);
                setError('');
                idemKeyRef.current = null;
              }}
            >
              {ex}
            </button>
          ))}
        </div>

        <div className="field">
          <label className="field__label" htmlFor="voice-date">
            Entry date
          </label>
          <div className="field__control">
            <span className="field__icon" aria-hidden="true">
              <CalendarDays size={17} />
            </span>
            <input
              id="voice-date"
              type="date"
              value={entryDate}
              max={todayYmd()}
              onChange={(e) => {
                setEntryDate(e.target.value);
                idemKeyRef.current = null;
              }}
            />
          </div>
        </div>

        {parsed ? (
          <div className="voice-preview" aria-live="polite">
            <div className="voice-preview__head">
              <span className="voice-preview__spark" aria-hidden="true">
                <Sparkles size={15} />
              </span>
              <strong>Parsed preview</strong>
              <span className={`badge ${parsed.type === 'income' ? 'badge--green' : 'badge--brand'}`}>
                {parsed.type}
              </span>
            </div>
            <div className="voice-preview__grid">
              <div>
                <span>Amount</span>
                <strong>{maskCurrency(parsed.amount, isBalanceHidden)}</strong>
              </div>
              <div>
                <span>{parsed.type === 'income' ? 'Source' : 'Category'}</span>
                <strong>
                  <i className={`voice-preview__dot ${categoryTone(parsed.category)}`} aria-hidden="true" />
                  {parsed.category}
                </strong>
              </div>
            </div>
            <p className="voice-preview__desc">{parsed.description}</p>
          </div>
        ) : (
          commandText.trim().length > 0 && (
            <p className="field__hint">Add a rupee amount (e.g. “250”) so we can build the entry.</p>
          )
        )}

        <button type="submit" className="btn btn--brand btn--block" disabled={!parsed || saving}>
          {saving ? (
            <>
              <span className="btn__spinner" aria-hidden="true" />
              Recording…
            </>
          ) : (
            <>
              <Check size={17} />
              Add to ledger
            </>
          )}
        </button>
      </form>
    </ModalDialog>
  );
};

export default VoiceModal;
