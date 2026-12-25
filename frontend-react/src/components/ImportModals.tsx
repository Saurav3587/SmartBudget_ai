import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, FileSpreadsheet, ScanLine, Upload } from 'lucide-react';
import { ModalDialog } from './Modal';
import { compressImageForUpload, readFileAsDataUrl } from '../lib/files';
import { authFetch, createIdempotencyKey } from '../services/authSession';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  INCOME_SOURCES,
  dedupeCategoryNames,
  formatApiError,
  maskAmountsInText,
  maskCurrency,
  titleCaseCategory,
  todayYmd,
  type ExtractedReceipt,
  type ParsedStatementTx,
} from '../utils/format';
import type { ImportMode } from '../lib/types';

interface ImportModalsProps {
  mode: ImportMode;
  onClose: () => void;
  isBalanceHidden: boolean;
  customCategories: string[];
  onImported: (message: string) => void;
  onShowToast: (msg: string) => void;
}

export const ImportModals: React.FC<ImportModalsProps> = ({
  mode,
  onClose,
  isBalanceHidden,
  customCategories,
  onImported,
  onShowToast,
}) => {
  const abortRef = useRef<AbortController | null>(null);
  const receiptIdemKeyRef = useRef<string | null>(null);
  const commitIdemKeyRef = useRef<string | null>(null);

  // Receipt state
  const [scanning, setScanning] = useState(false);
  const [receipt, setReceipt] = useState<ExtractedReceipt | null>(null);
  const [rType, setRType] = useState<'income' | 'expense'>('expense');
  const [rAmount, setRAmount] = useState('');
  const [rCategory, setRCategory] = useState('Food');
  const [rDesc, setRDesc] = useState('');
  const [rDate, setRDate] = useState(() => todayYmd());
  const [savingReceipt, setSavingReceipt] = useState(false);

  // Statement state
  const [parsingStmt, setParsingStmt] = useState(false);
  const [stmtRows, setStmtRows] = useState<ParsedStatementTx[]>([]);
  const [stmtTruncated, setStmtTruncated] = useState(false);
  const [committingStmt, setCommittingStmt] = useState(false);

  // Reset everything when switching mode / closing.
  useEffect(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setScanning(false);
    setParsingStmt(false);
    if (!mode) return;
    setReceipt(null);
    setRDate(todayYmd());
    setStmtRows([]);
    setStmtTruncated(false);
    setSavingReceipt(false);
    setCommittingStmt(false);
    receiptIdemKeyRef.current = null;
    commitIdemKeyRef.current = null;
  }, [mode]);

  useEffect(() => {
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, []);

  const expenseCategories = dedupeCategoryNames([...DEFAULT_EXPENSE_CATEGORIES, ...customCategories]);

  const handleReceiptFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || scanning) return;
    if (!file.type.startsWith('image/')) {
      onShowToast('Choose an image file (PNG, JPG, or WebP)');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      onShowToast('Please choose a receipt image smaller than 5 MB');
      return;
    }
    setScanning(true);
    setReceipt(null);
    setSavingReceipt(false);
    receiptIdemKeyRef.current = null;
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const dataUrl = await compressImageForUpload(file);
      const res = await authFetch('/api/imports/scan-receipt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image_data: dataUrl }),
        signal: controller.signal,
      });
      if (!res) return;
      const body = (await res.json().catch(() => ({}))) as ExtractedReceipt & { detail?: string };
      if (!res.ok) {
        onShowToast(formatApiError(body, 'Receipt scan failed'));
        return;
      }
      setReceipt(body);
      const nextType = body.type === 'income' ? 'income' : 'expense';
      setRType(nextType);
      setRAmount(body.amount ? String(body.amount) : '');
      const rawCat = (body.category || '').trim();
      setRCategory(
        rawCat ? (nextType === 'income' ? rawCat : titleCaseCategory(rawCat)) : 'Other',
      );
      const noteText = body.description || body.note || body.notes || '';
      const combinedDesc =
        noteText && (!body.merchant || noteText.toLowerCase().includes(body.merchant.toLowerCase()))
          ? noteText
          : [body.merchant, noteText].filter(Boolean).join(' — ');
      setRDesc(combinedDesc.slice(0, 180));
      const scannedDate = body.transaction_date || body.date;
      setRDate(scannedDate && /^\d{4}-\d{2}-\d{2}$/.test(scannedDate) ? scannedDate : todayYmd());
      onShowToast('Receipt scanned — review and save below');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      onShowToast('Unable to scan receipt right now');
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setScanning(false);
    }
  };

  const handleSaveReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingReceipt) return;
    const amount = Number(rAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      onShowToast('Enter a valid amount greater than 0');
      return;
    }
    if (!rDate) {
      onShowToast('Pick a date for this receipt');
      return;
    }
    setSavingReceipt(true);
    if (!receiptIdemKeyRef.current) receiptIdemKeyRef.current = createIdempotencyKey();
    try {
      const url = rType === 'income' ? '/api/income/' : '/api/expenses/';
      const payload =
        rType === 'income'
          ? {
              amount,
              source: rCategory || 'Other',
              note: rDesc.trim() || 'Scanned receipt',
              date: rDate,
            }
          : {
              amount,
              category: rCategory || 'Other',
              description: rDesc.trim() || 'Scanned receipt',
              date: rDate,
            };
      const res = await authFetch(url, {
        method: 'POST',
        idempotencyKey: receiptIdemKeyRef.current,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res) return;
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        onShowToast(formatApiError(err, 'Could not save scanned transaction'));
        return;
      }
      receiptIdemKeyRef.current = null;
      onImported(
        isBalanceHidden
          ? `Saved scanned ${rType}`
          : `Saved scanned ${rType} (${maskCurrency(amount, false)})`,
      );
    } catch {
      onShowToast('Unable to save scanned transaction');
    } finally {
      setSavingReceipt(false);
    }
  };

  const handleStatementFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || parsingStmt) return;
    if (file.size > 10 * 1024 * 1024) {
      onShowToast('Please select a statement file under 10 MB');
      return;
    }
    setParsingStmt(true);
    setStmtRows([]);
    setStmtTruncated(false);
    commitIdemKeyRef.current = null;
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await authFetch('/api/imports/parse-statement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file_name: file.name, file_data: dataUrl }),
        signal: controller.signal,
      });
      if (!res) return;
      const body = (await res.json().catch(() => ({}))) as {
        transactions?: Array<{
          date?: string;
          type?: string;
          amount?: number;
          category?: string;
          description?: string;
        }>;
        truncated?: boolean;
        detail?: string;
      };
      if (!res.ok) {
        onShowToast(formatApiError(body, 'Could not parse statement'));
        return;
      }
      const parsed: ParsedStatementTx[] = (body.transactions || []).map((tx, idx) => ({
        id: `st_${idx}`,
        selected: false,
        date: tx.date && /^\d{4}-\d{2}-\d{2}$/.test(tx.date) ? tx.date : todayYmd(),
        type: tx.type === 'income' ? 'income' : 'expense',
        amount: Number(tx.amount || 0),
        category: tx.category
          ? tx.type === 'income'
            ? tx.category
            : titleCaseCategory(tx.category)
          : 'Other',
        description: tx.description || '',
      }));
      setStmtRows(parsed);
      setStmtTruncated(body.truncated === true);
      onShowToast(
        body.truncated
          ? `Extracted first ${parsed.length} rows — the statement had more than the 150-row import limit`
          : `Extracted ${parsed.length} transactions — select the rows you want to import`,
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      onShowToast('Unable to parse statement right now');
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setParsingStmt(false);
    }
  };

  const handleCommitStatement = async () => {
    if (committingStmt) return;
    const selected = stmtRows.filter((r) => r.selected && r.amount > 0);
    if (selected.length === 0) {
      onShowToast('Select at least one transaction to import');
      return;
    }
    setCommittingStmt(true);
    if (!commitIdemKeyRef.current) commitIdemKeyRef.current = createIdempotencyKey();
    try {
      const res = await authFetch('/api/imports/commit', {
        method: 'POST',
        idempotencyKey: commitIdemKeyRef.current,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transactions: selected.map((r) => ({
            type: r.type,
            amount: r.amount,
            category: r.category,
            description: r.description,
            date: r.date,
          })),
        }),
      });
      if (!res) return;
      const body = (await res.json().catch(() => ({}))) as { message?: string; detail?: string };
      if (!res.ok) {
        onShowToast(formatApiError(body, 'Could not import transactions'));
        return;
      }
      commitIdemKeyRef.current = null;
      onImported(body.message || `Imported ${selected.length} transactions`);
    } catch {
      onShowToast('Unable to commit statement import');
    } finally {
      setCommittingStmt(false);
    }
  };

  const receiptOptions = receipt
    ? dedupeCategoryNames([
        ...(rType === 'income' ? INCOME_SOURCES : expenseCategories),
        ...(rCategory ? [rCategory] : []),
      ])
    : [];
  const selectedCount = stmtRows.filter((r) => r.selected).length;

  return (
    <>
      <ModalDialog
        open={mode === 'receipt'}
        onClose={onClose}
        title="Scan receipt"
        badge={<span className="badge badge--brand">OCR + AI</span>}
      >
        <div className="form-stack">
          <label className={`upload-zone${scanning ? ' is-busy' : ''}`}>
            <span className="upload-zone__ico" aria-hidden="true">
              {scanning ? <ScanLine size={22} className="spin" /> : <Camera size={22} />}
            </span>
            <span className="upload-zone__copy">
              <strong>{scanning ? 'Scanning your receipt…' : receipt ? 'Scan a different receipt' : 'Take or choose a receipt photo'}</strong>
              <small>PNG, JPG or WebP · up to 5 MB · bills, invoices &amp; UPI screenshots</small>
            </span>
            <input
              type="file"
              accept="image/*"
              disabled={scanning}
              onChange={(e) => void handleReceiptFile(e)}
              hidden
            />
          </label>

          <p className="fine-print" role="note">
            Receipt photos are sent securely to our parser and, when configured, Google Gemini AI to
            extract the merchant, amount, date, and category. Nothing is saved until you confirm.
          </p>

          {receipt && (
            <form className="form-stack scan-result" onSubmit={(e) => void handleSaveReceipt(e)}>
              {receipt.warning && (
                <div className="form-error" role="alert">
                  <span>{isBalanceHidden ? maskAmountsInText(receipt.warning) : receipt.warning}</span>
                </div>
              )}
              <div className="scan-result__head">
                <span className="scan-result__badge" aria-hidden="true">
                  <Check size={14} strokeWidth={3} />
                </span>
                <div>
                  <strong>Receipt read</strong>
                  <small>
                    Confidence: {receipt.confidence || 'unknown'}
                    {receipt.reference ? ` · Ref ${receipt.reference}` : ''}
                  </small>
                </div>
              </div>

              <div className={`segmented segmented--${rType}`} role="tablist" aria-label="Entry type">
                <button
                  type="button"
                  role="tab"
                  aria-selected={rType === 'expense'}
                  className={`segmented__btn${rType === 'expense' ? ' is-active' : ''}`}
                  onClick={() => {
                    receiptIdemKeyRef.current = null;
                    setRType('expense');
                    setRCategory('Other');
                  }}
                >
                  Expense
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={rType === 'income'}
                  className={`segmented__btn${rType === 'income' ? ' is-active' : ''}`}
                  onClick={() => {
                    receiptIdemKeyRef.current = null;
                    setRType('income');
                    setRCategory('Other');
                  }}
                >
                  Income
                </button>
              </div>

              <div className="form-row">
                <div className="field">
                  <label className="field__label" htmlFor="scan-amount">
                    Amount (INR)
                  </label>
                  <div className="field__control">
                    <input
                      id="scan-amount"
                      type={isBalanceHidden ? 'password' : 'number'}
                      inputMode="decimal"
                      step="0.01"
                      min="0.01"
                      value={rAmount}
                      onChange={(e) => {
                        receiptIdemKeyRef.current = null;
                        setRAmount(e.target.value);
                      }}
                      required
                    />
                  </div>
                </div>
                <div className="field">
                  <label className="field__label" htmlFor="scan-date">
                    Date
                  </label>
                  <div className="field__control">
                    <input
                      id="scan-date"
                      type="date"
                      value={rDate}
                      max={todayYmd()}
                      onChange={(e) => {
                        receiptIdemKeyRef.current = null;
                        setRDate(e.target.value);
                      }}
                      required
                    />
                  </div>
                </div>
              </div>

              <div className="field">
                <label className="field__label" htmlFor="scan-category">
                  {rType === 'income' ? 'Source' : 'Category'}
                </label>
                <div className="field__control field__control--select">
                  <select
                    id="scan-category"
                    value={rCategory}
                    onChange={(e) => {
                      receiptIdemKeyRef.current = null;
                      setRCategory(e.target.value);
                    }}
                  >
                    {receiptOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {isBalanceHidden ? maskAmountsInText(opt) : opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field">
                <label className="field__label" htmlFor="scan-desc">
                  Note / merchant
                </label>
                <div className="field__control">
                  <input
                    id="scan-desc"
                    type={isBalanceHidden ? 'password' : 'text'}
                    value={rDesc}
                    onChange={(e) => {
                      receiptIdemKeyRef.current = null;
                      setRDesc(e.target.value);
                    }}
                    maxLength={255}
                  />
                </div>
              </div>

              <button type="submit" className="btn btn--brand btn--block" disabled={savingReceipt}>
                {savingReceipt ? (
                  <>
                    <span className="btn__spinner" aria-hidden="true" />
                    Saving…
                  </>
                ) : (
                  <>
                    <Check size={17} />
                    Save to ledger
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </ModalDialog>

      <ModalDialog
        open={mode === 'statement'}
        onClose={onClose}
        title="Import statement"
        badge={<span className="badge badge--neutral">CSV · TXT · PDF</span>}
      >
        <div className="form-stack">
          <label className={`upload-zone${parsingStmt ? ' is-busy' : ''}`}>
            <span className="upload-zone__ico" aria-hidden="true">
              {parsingStmt ? (
                <FileSpreadsheet size={22} className="spin" />
              ) : (
                <FileSpreadsheet size={22} />
              )}
            </span>
            <span className="upload-zone__copy">
              <strong>
                {parsingStmt
                  ? 'Parsing statement…'
                  : stmtRows.length > 0
                    ? 'Upload a different statement'
                    : 'Choose a bank statement'}
              </strong>
              <small>CSV, TXT or PDF · up to 10 MB · max 150 rows per import</small>
            </span>
            <input
              type="file"
              accept=".csv,.txt,.pdf,text/csv,text/plain,application/pdf"
              disabled={parsingStmt}
              onChange={(e) => void handleStatementFile(e)}
              hidden
            />
          </label>

          <p className="fine-print" role="note">
            CSV and TXT statements are parsed on our server; PDF statements may use Google Gemini AI
            to extract rows. Duplicate entries are skipped automatically on import.
          </p>

          {stmtTruncated && (
            <div className="form-info" role="alert">
              <span>
                This statement had more than 150 transactions. Only the first 150 are shown — split
                the statement into smaller date ranges to import the rest.
              </span>
            </div>
          )}

          {stmtRows.length > 0 ? (
            <>
              <div className="stmt-toolbar">
                <span className="stmt-toolbar__count">
                  {stmtRows.length} found · <b>{selectedCount}</b> selected
                </span>
                <div className="stmt-toolbar__actions">
                  <button
                    type="button"
                    className="chip chip--sm"
                    onClick={() => {
                      commitIdemKeyRef.current = null;
                      setStmtRows((prev) => prev.map((r) => ({ ...r, selected: true })));
                    }}
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    className="chip chip--sm"
                    onClick={() => {
                      commitIdemKeyRef.current = null;
                      setStmtRows((prev) => prev.map((r) => ({ ...r, selected: false })));
                    }}
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="stmt-list">
                {stmtRows.map((row) => (
                  <label key={row.id} className={`stmt-row${row.selected ? ' is-selected' : ''}`}>
                    <input
                      type="checkbox"
                      checked={row.selected}
                      onChange={(e) => {
                        commitIdemKeyRef.current = null;
                        setStmtRows((prev) =>
                          prev.map((r) =>
                            r.id === row.id ? { ...r, selected: e.target.checked } : r,
                          ),
                        );
                      }}
                    />
                    <span className="stmt-row__check" aria-hidden="true">
                      {row.selected && <Check size={13} strokeWidth={3} />}
                    </span>
                    <span className="stmt-row__main">
                      <strong>
                        {isBalanceHidden ? maskAmountsInText(row.category) : row.category}
                        <em> · {row.date}</em>
                      </strong>
                      <small>
                        {isBalanceHidden
                          ? maskAmountsInText(row.description || 'Statement entry')
                          : row.description || 'Statement entry'}
                      </small>
                    </span>
                    <strong className={`stmt-row__amt${row.type === 'income' ? ' is-in' : ''}`}>
                      {row.type === 'income' ? '+' : '−'}
                      {maskCurrency(row.amount, isBalanceHidden)}
                    </strong>
                  </label>
                ))}
              </div>

              <button
                type="button"
                className="btn btn--brand btn--block"
                disabled={committingStmt || selectedCount === 0}
                onClick={() => void handleCommitStatement()}
              >
                {committingStmt ? (
                  <>
                    <span className="btn__spinner" aria-hidden="true" />
                    Importing…
                  </>
                ) : (
                  <>
                    <Check size={17} />
                    Import {selectedCount} selected transaction{selectedCount === 1 ? '' : 's'}
                  </>
                )}
              </button>
            </>
          ) : (
            !parsingStmt && (
              <div className="empty stmt-empty">
                <span className="empty__icon" aria-hidden="true">
                  <Upload size={22} />
                </span>
                <strong className="empty__title">Ready when you are</strong>
                <p className="empty__text">
                  Upload a statement and we&apos;ll pull out the transactions for you to review
                  before anything touches your ledger.
                </p>
              </div>
            )
          )}
        </div>
      </ModalDialog>
    </>
  );
};

export default ImportModals;
