import React, { useEffect, useMemo, useState } from 'react';
import { CircleAlert, Lock, Plus, Target, X } from 'lucide-react';
import { ModalDialog } from './Modal';
import { getCategoryMeta } from '../lib/categoryMeta';
import type { BudgetState, CategoryAmount } from '../lib/types';
import { authFetch } from '../services/authSession';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  cleanCategoryInput,
  formatApiError,
  formatCurrency,
  titleCaseCategory,
} from '../utils/format';

interface BudgetModalProps {
  open: boolean;
  budget: BudgetState;
  isBalanceHidden: boolean;
  currentMonthExpenses: number;
  currentMonthCategories: CategoryAmount[];
  onClose: () => void;
  onSaved: (next: BudgetState, message: string) => void;
  onShowToast: (msg: string) => void;
}

interface BudgetRow {
  /** Key used when sending category_limits to the server. */
  key: string;
  label: string;
  custom: boolean;
}

function buildRows(budget: BudgetState, customDraft: string[]): BudgetRow[] {
  const rows: BudgetRow[] = [];
  const seen = new Set<string>();
  const add = (row: BudgetRow) => {
    const norm = row.label.trim().toLowerCase();
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    rows.push(row);
  };
  for (const c of DEFAULT_EXPENSE_CATEGORIES) add({ key: c.toLowerCase(), label: c, custom: false });
  for (const c of customDraft) {
    const clean = cleanCategoryInput(c, 32);
    if (!clean) continue;
    add({ key: clean, label: clean, custom: true });
  }
  for (const limitKey of Object.keys(budget.category_limits)) {
    add({ key: limitKey, label: titleCaseCategory(limitKey), custom: false });
  }
  return rows;
}

export const BudgetModal: React.FC<BudgetModalProps> = ({
  open,
  budget,
  isBalanceHidden,
  currentMonthExpenses,
  currentMonthCategories,
  onClose,
  onSaved,
  onShowToast,
}) => {
  const [overallInput, setOverallInput] = useState('');
  const [catInputs, setCatInputs] = useState<Record<string, string>>({});
  const [customDraft, setCustomDraft] = useState<string[]>([]);
  const [newCustom, setNewCustom] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setNewCustom('');
    setSaving(false);
    const draft = (budget.custom_categories || [])
      .map((c) => cleanCategoryInput(c, 32))
      .filter(Boolean);
    setCustomDraft(draft);
    setOverallInput(
      budget.overall_limit !== null && budget.overall_limit !== undefined
        ? String(budget.overall_limit)
        : '',
    );
    const rows = buildRows(budget, draft);
    const inputs: Record<string, string> = {};
    for (const row of rows) {
      const val = budget.category_limits[row.key];
      inputs[row.key] = val !== null && val !== undefined ? String(val) : '';
    }
    // Also keep any limit whose key did not survive label de-duplication.
    for (const [k, v] of Object.entries(budget.category_limits)) {
      if (!(k in inputs)) inputs[k] = v !== null && v !== undefined ? String(v) : '';
    }
    setCatInputs(inputs);
  }, [open, budget]);

  const rows = useMemo(() => buildRows(budget, customDraft), [budget, customDraft]);

  const spentByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of currentMonthCategories || []) {
      const key = String(entry.category || '').trim().toLowerCase();
      if (!key) continue;
      map.set(key, (map.get(key) || 0) + Number(entry.amount || 0));
    }
    return map;
  }, [currentMonthCategories]);

  const handleAddCustom = () => {
    const cleaned = cleanCategoryInput(newCustom, 32);
    if (!cleaned) return;
    const exists = customDraft.some((c) => c.toLowerCase() === cleaned.toLowerCase());
    if (!exists) {
      setCustomDraft((prev) => [...prev, cleaned]);
    }
    setNewCustom('');
    setError('');
  };

  const handleRemoveCustom = (name: string) => {
    setCustomDraft((prev) => prev.filter((c) => c !== name));
    setCatInputs((prev) => {
      const next = { ...prev };
      delete next[name];
      return next;
    });
  };

  const parseLimit = (raw: string): number | null | 'invalid' => {
    const t = raw.trim();
    if (!t) return null;
    const n = Number(t);
    if (!Number.isFinite(n) || n < 0) return 'invalid';
    return Math.round(n * 100) / 100;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (isBalanceHidden) {
      setError('Show balances before editing budget limits.');
      return;
    }
    setError('');
    const overall = parseLimit(overallInput);
    if (overall === 'invalid') {
      setError('Overall budget limit must be 0 or more (or blank to unset).');
      return;
    }
    const limits: Record<string, number | null> = {};
    for (const row of rows) {
      const parsed = parseLimit(catInputs[row.key] ?? '');
      if (parsed === 'invalid') {
        setError(`Limit for "${row.label}" must be 0 or more (or blank to unset).`);
        return;
      }
      if (parsed !== null) limits[row.key] = parsed;
    }
    setSaving(true);
    try {
      const res = await authFetch('/api/budgets', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          overall_limit: overall,
          category_limits: limits,
          custom_categories: customDraft,
        }),
      });
      if (!res) return;
      const body = (await res.json().catch(() => ({}))) as Partial<BudgetState> & {
        detail?: string;
      };
      if (!res.ok) {
        const message = formatApiError(body, 'Could not save budgets.');
        setError(message);
        onShowToast(message);
        return;
      }
      const saved: BudgetState = {
        overall_limit: body.overall_limit ?? null,
        category_limits: body.category_limits || {},
        custom_categories: Array.isArray(body.custom_categories) ? body.custom_categories : [],
        updated_at: body.updated_at ?? null,
      };
      const returnedCats = saved.custom_categories;
      const dropped = customDraft.filter(
        (c) => !returnedCats.some((r) => r.toLowerCase() === c.toLowerCase()),
      );
      const message =
        dropped.length > 0
          ? `Budgets saved, but the server did not keep: ${dropped.join(', ')}`
          : 'Budgets & categories synced to your account';
      onSaved(saved, message);
    } catch {
      setError('Unable to save budgets right now.');
      onShowToast('Unable to save budgets right now');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Monthly budgets"
      badge={<span className="badge badge--brand">This month</span>}
      className="budget-sheet"
    >
      {isBalanceHidden ? (
        <div className="empty">
          <span className="empty__icon" aria-hidden="true">
            <Lock size={22} />
          </span>
          <strong className="empty__title">Balances are hidden</strong>
          <p className="empty__text">
            Show balances first so budget limits and spending amounts can be edited safely.
          </p>
          <button type="button" className="btn btn--ink btn--sm" onClick={onClose}>
            Got it
          </button>
        </div>
      ) : (
        <form className="form-stack budget-form" onSubmit={(e) => void handleSave(e)} noValidate>
          {error && (
            <div className="form-error" role="alert">
              <CircleAlert size={15} />
              <span>{error}</span>
            </div>
          )}

          <div className="budget-overall-box">
            <div className="budget-overall-box__top">
              <span className="budget-overall-box__ico" aria-hidden="true">
                <Target size={18} />
              </span>
              <div>
                <strong>Overall monthly limit</strong>
                <p>
                  Spent this month:{' '}
                  <b>{formatCurrency(Number(currentMonthExpenses) || 0)}</b>
                </p>
              </div>
            </div>
            <div className="field__control">
              <span className="field__icon budget-rupee" aria-hidden="true">
                ₹
              </span>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={overallInput}
                onChange={(e) => setOverallInput(e.target.value)}
                placeholder="Leave blank for no overall limit"
                aria-label="Overall monthly budget limit"
              />
            </div>
          </div>

          <div className="budget-form__section">
            <div className="budget-form__head">
              <strong>Category limits</strong>
              <span>Blank means no limit · 0 is kept as zero</span>
            </div>
            <div className="budget-edit-list">
              {rows.map((row) => {
                const meta = getCategoryMeta(row.label);
                const Icon = meta.icon;
                const spent = spentByCategory.get(row.label.toLowerCase()) || 0;
                return (
                  <div key={row.key} className="budget-edit-row">
                    <span className={`tx-row__icon ${meta.tone}`} aria-hidden="true">
                      <Icon size={17} />
                    </span>
                    <div className="budget-edit-row__label">
                      <strong>{row.label}</strong>
                      <small>
                        {spent > 0 ? `${formatCurrency(spent)} spent this month` : 'No spend yet'}
                      </small>
                    </div>
                    <div className="budget-edit-row__input">
                      <span aria-hidden="true">₹</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        value={catInputs[row.key] ?? ''}
                        onChange={(e) =>
                          setCatInputs((prev) => ({ ...prev, [row.key]: e.target.value }))
                        }
                        placeholder="No limit"
                        aria-label={`${row.label} monthly limit`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="budget-form__section">
            <div className="budget-form__head">
              <strong>Custom categories</strong>
              <span>Your own labels for spending outside the defaults</span>
            </div>
            {customDraft.length > 0 && (
              <div className="chip-row">
                {customDraft.map((name) => (
                  <span key={name} className="chip chip--brand is-active budget-custom-chip">
                    {name}
                    <button
                      type="button"
                      aria-label={`Remove custom category ${name}`}
                      onClick={() => handleRemoveCustom(name)}
                    >
                      <X size={13} strokeWidth={3} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="budget-add-row">
              <div className="field__control">
                <input
                  type="text"
                  value={newCustom}
                  onChange={(e) => setNewCustom(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustom();
                    }
                  }}
                  placeholder="e.g. Pets, Travel fund, Chai"
                  maxLength={32}
                  aria-label="New custom category"
                />
              </div>
              <button
                type="button"
                className="btn btn--soft btn--sm"
                onClick={handleAddCustom}
                disabled={!cleanCategoryInput(newCustom, 32)}
              >
                <Plus size={15} />
                Add
              </button>
            </div>
          </div>

          <div className="sheet-actions">
            <button type="button" className="btn btn--soft" onClick={onClose} disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="btn btn--brand" disabled={saving}>
              {saving ? (
                <>
                  <span className="btn__spinner" aria-hidden="true" />
                  Saving…
                </>
              ) : (
                'Save budgets'
              )}
            </button>
          </div>
        </form>
      )}
    </ModalDialog>
  );
};

export default BudgetModal;
