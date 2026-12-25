import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, CalendarDays, CircleAlert, StickyNote } from 'lucide-react';
import { ModalDialog } from './Modal';
import { getCategoryMeta } from '../lib/categoryMeta';
import { authFetch, createIdempotencyKey } from '../services/authSession';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  INCOME_SOURCES,
  canonicalCategoryName,
  dedupeCategoryNames,
  formatApiError,
  istDateOf,
  maskCurrency,
  todayYmd,
  type Transaction,
} from '../utils/format';

interface EntryModalProps {
  open: boolean;
  type: 'income' | 'expense';
  editingTx: Transaction | null;
  customCategories: string[];
  isBalanceHidden: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
  onShowToast: (message: string) => void;
}

export const EntryModal: React.FC<EntryModalProps> = ({
  open,
  type,
  editingTx,
  customCategories,
  isBalanceHidden,
  onClose,
  onSaved,
  onShowToast,
}) => {
  const isIncome = type === 'income';
  const isEditing = Boolean(editingTx);
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState(isIncome ? 'Salary' : 'Food');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(() => todayYmd());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const idemKeyRef = useRef<string | null>(null);

  const options = useMemo(() => {
    if (isIncome) return dedupeCategoryNames([...INCOME_SOURCES]);
    return dedupeCategoryNames([...DEFAULT_EXPENSE_CATEGORIES, ...customCategories]);
  }, [isIncome, customCategories]);

  useEffect(() => {
    if (!open) return;
    idemKeyRef.current = createIdempotencyKey();
    setError('');
    setSaving(false);
    if (editingTx) {
      const opts = isIncome ? INCOME_SOURCES : dedupeCategoryNames([...DEFAULT_EXPENSE_CATEGORIES, ...customCategories]);
      setAmount(
        editingTx.amount === null || editingTx.amount === undefined ? '' : String(editingTx.amount),
      );
      setCategory(canonicalCategoryName(editingTx.title || 'Other', opts));
      setDescription(
        editingTx.note ??
          (editingTx.description === 'No description' || editingTx.description === 'Income received'
            ? ''
            : editingTx.description || ''),
      );
      setDate(istDateOf(editingTx.date || editingTx.created_at));
      idemKeyRef.current = null;
    } else {
      setAmount('');
      setCategory(isIncome ? 'Salary' : 'Food');
      setDescription('');
      setDate(todayYmd());
    }
  }, [open, editingTx, isIncome, customCategories]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError('');
    const numeric = Number(amount);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setError('Enter an amount greater than zero.');
      return;
    }
    if (!category.trim()) {
      setError(isIncome ? 'Choose an income source.' : 'Choose a category.');
      return;
    }
    if (!date) {
      setError('Pick a date for this transaction.');
      return;
    }
    setSaving(true);
    try {
      const payload = isIncome
        ? {
            amount: numeric,
            source: canonicalCategoryName(category, INCOME_SOURCES),
            note: description.trim() || null,
            date,
          }
        : {
            amount: numeric,
            category: canonicalCategoryName(category, options),
            description: description.trim() || 'No description',
            date,
          };
      const url = editingTx
        ? isIncome
          ? `/api/income/${editingTx.id}`
          : `/api/expenses/${editingTx.id}`
        : isIncome
          ? '/api/income/'
          : '/api/expenses/';
      if (!idemKeyRef.current) idemKeyRef.current = createIdempotencyKey();
      const res = await authFetch(url, {
        method: editingTx ? 'PUT' : 'POST',
        idempotencyKey: idemKeyRef.current,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res) return;
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        const message = formatApiError(body, 'Could not save this transaction.');
        setError(message);
        onShowToast(message);
        return;
      }
      idemKeyRef.current = null;
      const verb = isEditing ? 'Updated' : 'Recorded';
      const message = isBalanceHidden
        ? `${verb} ${type} (${category})`
        : `${verb} ${type}: ${maskCurrency(numeric, false)}`;
      onSaved(message);
    } catch {
      setError('Could not reach the server. Please try again.');
      onShowToast('Unable to save transaction right now');
    } finally {
      setSaving(false);
    }
  };

  const meta = getCategoryMeta(category);
  const CatIcon = meta.icon;

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={isEditing ? `Edit ${type}` : `Add ${type}`}
      badge={
        <span className={`badge ${isIncome ? 'badge--green' : 'badge--brand'}`}>
          {isIncome ? <ArrowDownLeft size={12} /> : <ArrowUpRight size={12} />}
          {type}
        </span>
      }
      className="entry-sheet"
    >
      <form className="form-stack" onSubmit={(e) => void handleSubmit(e)} noValidate>
        {error && (
          <div className="form-error" role="alert">
            <CircleAlert size={15} />
            <span>{error}</span>
          </div>
        )}

        <div className={`entry-amount${isIncome ? ' is-income' : ''}`}>
          <label className="field__label" htmlFor="entry-amount">
            Amount in rupees
          </label>
          <div className="entry-amount__box">
            <span className="entry-amount__currency" aria-hidden="true">
              ₹
            </span>
            <input
              id="entry-amount"
              data-autofocus
              type={isBalanceHidden ? 'password' : 'text'}
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1'));
                setError('');
              }}
              placeholder="0"
              aria-label={isBalanceHidden ? 'Amount (hidden)' : 'Amount in rupees'}
              required
            />
          </div>
          <div className="entry-amount__quick" aria-label="Quick amounts">
            {[100, 250, 500, 1000].map((preset) => (
              <button
                key={preset}
                type="button"
                className="chip chip--sm"
                onClick={() => {
                  const current = Number(amount) || 0;
                  setAmount(String(current + preset));
                }}
              >
                +₹{preset}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label className="field__label" htmlFor="entry-category">
            {isIncome ? 'Income source' : 'Category'}
          </label>
          <div className="field__control field__control--select">
            <span className={`entry-cat-ico ${meta.tone}`} aria-hidden="true">
              <CatIcon size={17} />
            </span>
            <select
              id="entry-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {options.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
              {category && !options.includes(category) && (
                <option value={category}>{isBalanceHidden ? maskCurrency(0, true) : category}</option>
              )}
            </select>
          </div>
        </div>

        <div className="field">
          <label className="field__label" htmlFor="entry-desc">
            {isIncome ? 'Note' : 'Description'} <span className="field__optional">optional</span>
          </label>
          <div className="field__control">
            <span className="field__icon" aria-hidden="true">
              <StickyNote size={17} />
            </span>
            <input
              id="entry-desc"
              type={isBalanceHidden ? 'password' : 'text'}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                isIncome ? 'e.g. October salary' : 'e.g. Lunch with the team at Swiggy'
              }
              maxLength={255}
              aria-label={isBalanceHidden ? 'Description (hidden)' : undefined}
            />
          </div>
        </div>

        <div className="field">
          <label className="field__label" htmlFor="entry-date">
            Date
          </label>
          <div className="field__control">
            <span className="field__icon" aria-hidden="true">
              <CalendarDays size={17} />
            </span>
            <input
              id="entry-date"
              type="date"
              value={date}
              max={todayYmd()}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="sheet-actions">
          <button type="button" className="btn btn--soft" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button
            type="submit"
            className={`btn ${isIncome ? 'btn--ink' : 'btn--brand'}`}
            disabled={saving}
          >
            {saving ? (
              <>
                <span className="btn__spinner" aria-hidden="true" />
                Saving…
              </>
            ) : isEditing ? (
              'Save changes'
            ) : (
              `Add ${type}`
            )}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
};

export default EntryModal;
