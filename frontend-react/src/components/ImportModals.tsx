import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, FileSpreadsheet, Upload } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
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

interface ImportModalsProps {
  mode: 'receipt' | 'statement' | null;
  onClose: () => void;
  isBalanceHidden: boolean;
  customCategories: string[];
  onImported: () => void;
  onShowToast: (msg: string) => void;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

/** Downscale large receipt photos cleanly before upload so scans stay fast and within server payload caps. */
async function compressImageForUpload(file: File): Promise<string> {
  const rawUrl = await readFileAsDataUrl(file);
  if (typeof document === 'undefined' || !file.type.startsWith('image/') || file.size <= 450 * 1024) {
    return rawUrl;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const out = canvas.toDataURL('image/jpeg', 0.84);
      resolve(out.length > 0 && out.length < rawUrl.length ? out : rawUrl);
    };
    img.onerror = () => resolve(rawUrl);
    img.src = rawUrl;
  });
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

  useEffect(() => {
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
    };
  }, [mode]);

  const expenseCategories = dedupeCategoryNames([
    ...DEFAULT_EXPENSE_CATEGORIES,
    ...customCategories,
  ]);

  const handleReceiptFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || scanning) return;
    if (file.size > 5 * 1024 * 1024) {
      onShowToast('Please choose a receipt image smaller than 5 MB');
      return;
    }
    setScanning(true);
    setReceipt(null);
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
    setSavingReceipt(true);
    if (!receiptIdemKeyRef.current) receiptIdemKeyRef.current = createIdempotencyKey();
    try {
      const url = rType === 'income' ? '/api/income/' : '/api/expenses/';
      const payload =
        rType === 'income'
          ? { amount, source: rCategory, note: rDesc.trim() || 'Scanned receipt', date: rDate }
          : { amount, category: rCategory, description: rDesc.trim() || 'Scanned receipt', date: rDate };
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
      onImported();
      onShowToast(
        isBalanceHidden
          ? `Saved scanned ${rType}`
          : `Saved scanned ${rType} (${maskCurrency(amount, false)})`,
      );
      onClose();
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
        category: tx.category ? (tx.type === 'income' ? tx.category : titleCaseCategory(tx.category)) : 'Other',
        description: tx.description || '',
      }));
      setStmtRows(parsed);
      setStmtTruncated(body.truncated === true);
      onShowToast(body.truncated ? `Extracted first ${parsed.length} transactions — statement had more rows than the 150-row import limit` : `Extracted ${parsed.length} transactions — select the rows you want to import`);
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
      onImported();
      onShowToast(body.message || `Imported ${selected.length} transactions`);
      onClose();
    } catch {
      onShowToast('Unable to commit statement import');
    } finally {
      setCommittingStmt(false);
    }
  };

  return (
    <>
      <ModalDialog
        open={mode === 'receipt'}
        onClose={onClose}
        title="Scan Receipt / UPI Screenshot"
        badge={<span className="sheet-badge">OCR</span>}
      >
        <div className="modal-body-stack">
          <label className="upload-dropzone">
            <Camera size={22} />
            <span>{scanning ? 'Scanning receipt...' : 'Choose receipt image (PNG/JPG/WebP)'}</span>
            <input
              type="file"
              accept="image/*"
              disabled={scanning}
              onChange={(e) => void handleReceiptFile(e)}
              hidden
            />
          </label>

          <p className="advisor-disclaimer" role="note">
            Uploaded receipt photos are analyzed by our parser and (when configured) Google Gemini AI to
            extract transaction fields.
          </p>

          {receipt && (
            <form className="modal-body-stack" onSubmit={(e) => void handleSaveReceipt(e)}>
              {receipt.warning && (
                <div className="inline-error-banner" role="alert">
                  {isBalanceHidden ? maskAmountsInText(receipt.warning) : receipt.warning}
                </div>
              )}
              <div className="segmented-toggle">
                <button
                  type="button"
                  className={rType === 'expense' ? 'active' : ''}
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
                  className={rType === 'income' ? 'active' : ''}
                  onClick={() => {
                    receiptIdemKeyRef.current = null;
                    setRType('income');
                    setRCategory('Other');
                  }}
                >
                  Income
                </button>
              </div>

              <div className="form-grid-2">
                <label className="field-label">
                  <span>Amount (INR)</span>
                  <input
                    type={isBalanceHidden ? 'password' : 'number'}
                    inputMode="decimal"
                    step="0.01"
                    min="0.01"
                    className="ledger-input"
                    value={rAmount}
                    aria-label={isBalanceHidden ? 'Amount (hidden)' : 'Amount (INR)'}
                    onChange={(e) => { receiptIdemKeyRef.current = null; setRAmount(e.target.value); }}
                    required
                  />
                </label>
                <label className="field-label">
                  <span>Date</span>
                  <input
                    type="date"
                    className="ledger-input"
                    value={rDate}
                    max={todayYmd()}
                    onChange={(e) => { receiptIdemKeyRef.current = null; setRDate(e.target.value); }}
                    required
                  />
                </label>
              </div>

              <label className="field-label">
                <span>{rType === 'income' ? 'Source' : 'Category'}</span>
                <select
                  className="ledger-input"
                  value={rCategory}
                  onChange={(e) => { receiptIdemKeyRef.current = null; setRCategory(e.target.value); }}
                >
                  {dedupeCategoryNames([
                    ...(rType === 'income' ? INCOME_SOURCES : expenseCategories),
                    ...(rCategory ? [rCategory] : []),
                  ]).map((opt) => (
                    <option key={opt} value={opt}>
                      {isBalanceHidden ? maskAmountsInText(opt) : opt}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field-label">
                <span>Note / Merchant</span>
                <input
                  type={isBalanceHidden ? 'password' : 'text'}
                  className="ledger-input"
                  value={rDesc}
                  aria-label={isBalanceHidden ? 'Note / Merchant (hidden)' : 'Note / Merchant'}
                  onChange={(e) => { receiptIdemKeyRef.current = null; setRDesc(e.target.value); }}
                  maxLength={255}
                />
              </label>

              <button type="submit" className="primary-action-btn" disabled={savingReceipt}>
                {savingReceipt ? 'Saving...' : 'Save to Ledger'}
              </button>
            </form>
          )}
        </div>
      </ModalDialog>

      <ModalDialog
        open={mode === 'statement'}
        onClose={onClose}
        title="Import Bank Statement"
        badge={<span className="sheet-badge">CSV / TXT / PDF</span>}
      >
        <div className="modal-body-stack">
          <label className="upload-dropzone">
            <FileSpreadsheet size={22} />
            <span>
              {parsingStmt
                ? 'Parsing statement...'
                : 'Choose CSV, TXT, or PDF statement (up to 10 MB)'}
            </span>
            <input
              type="file"
              accept=".csv,.txt,.pdf,text/csv,text/plain,application/pdf"
              disabled={parsingStmt}
              onChange={(e) => void handleStatementFile(e)}
              hidden
            />
          </label>
          <p className="advisor-disclaimer" role="note">
            CSV and TXT statements are parsed locally on our server; PDF statements may use Google Gemini AI
            to extract rows. Select which rows to import below.
          </p>

          {stmtTruncated && (
            <p className="advisor-disclaimer" role="alert">
              This statement had more than 150 transactions. Only the first 150 are shown — split the
              statement into smaller date ranges to import the rest.
            </p>
          )}
          {stmtRows.length > 0 && (
            <>
              <div className="modal-actions-dual">
                <button
                  type="button"
                  className="secondary-action-btn"
                  onClick={() => {
                    commitIdemKeyRef.current = null;
                    setStmtRows((prev) => prev.map((r) => ({ ...r, selected: true })));
                  }}
                >
                  Select All ({stmtRows.length})
                </button>
                <button
                  type="button"
                  className="secondary-action-btn"
                  onClick={() => {
                    commitIdemKeyRef.current = null;
                    setStmtRows((prev) => prev.map((r) => ({ ...r, selected: false })));
                  }}
                >
                  Clear Selection
                </button>
              </div>
              <div className="stmt-review-list">
                {stmtRows.map((row) => (
                  <label key={row.id} className="stmt-review-row">
                    <input
                      type="checkbox"
                      checked={row.selected}
                      onChange={(e) => {
                        commitIdemKeyRef.current = null;
                        setStmtRows((prev) =>
                          prev.map((r) => (r.id === row.id ? { ...r, selected: e.target.checked } : r)),
                        );
                      }}
                    />
                    <div className="stmt-review-main">
                      <strong>
                        {isBalanceHidden ? maskAmountsInText(row.category) : row.category} · {row.date}
                      </strong>
                      <span>{isBalanceHidden ? maskAmountsInText(row.description || 'Statement entry') : row.description || 'Statement entry'}</span>
                    </div>
                    <strong className={row.type === 'income' ? 'amt-in' : 'amt-out'}>
                      {row.type === 'income' ? '+' : '−'}
                      {maskCurrency(row.amount, isBalanceHidden)}
                    </strong>
                  </label>
                ))}
              </div>

              <button
                type="button"
                className="primary-action-btn"
                disabled={committingStmt || !stmtRows.some((r) => r.selected)}
                onClick={() => void handleCommitStatement()}
              >
                {committingStmt ? (
                  'Importing...'
                ) : (
                  <>
                    <Check size={15} />
                    <span>
                      Import {stmtRows.filter((r) => r.selected).length} Selected Transactions
                    </span>
                  </>
                )}
              </button>
            </>
          )}

          {!parsingStmt && stmtRows.length === 0 && (
            <p className="empty-state-note">
              <Upload size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              Duplicates matching date, amount, and description are automatically skipped.
            </p>
          )}
        </div>
      </ModalDialog>
    </>
  );
};

export default ImportModals;
