const VALID_EXPENSE_CATEGORIES = [
  'food',
  'bills',
  'travel',
  'shopping',
  'entertainment',
  'health',
  'education',
  'other',
] as const;

const VALID_INCOME_SOURCES = [
  'Salary',
  'Freelance',
  'Investment',
  'Rental',
  'Gift',
  'Other',
] as const;

const MULTIMODAL_MODELS = ['gemini-2.5-flash-lite', 'gemini-2.5-flash'];

export interface ParsedStatementTx {
  type: 'income' | 'expense';
  amount: number;
  category: string;
  description: string;
  date: string | null;
}

export function splitDataUrl(dataUrl: string): { mimeType: string; b64Data: string } {
  const match = (dataUrl || '').trim().match(/^data:([^;]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    throw new Error('Invalid base64 data URL format');
  }
  const b64Data = match[2].replace(/\s+/g, '');
  if (b64Data.length % 4 === 1 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64Data)) {
    throw new Error('Invalid base64 data URL format');
  }
  return {
    mimeType: match[1].trim().toLowerCase(),
    b64Data,
  };
}

export function categorizeNarration(text: string, txType: 'income' | 'expense'): string {
  const lower = (text || '').toLowerCase();
  // Devanagari (Hindi) narration keywords
  if (txType === 'income') {
    if (['वेतन', 'तनख्वाह', 'सैलरी'].some((k) => lower.includes(k))) return 'Salary';
    if (['ब्याज', 'लाभांश'].some((k) => lower.includes(k))) return 'Investment';
    if (['किराया'].some((k) => lower.includes(k))) return 'Rental';
  } else {
    if (['खाना', 'भोजन', 'किराना', 'रेस्टोरेंट', 'ढाबा'].some((k) => lower.includes(k))) return 'food';
    if (['बिजली', 'पानी का बिल', 'रिचार्ज', 'किराया', 'बिल'].some((k) => lower.includes(k))) return 'bills';
    if (['यात्रा', 'पेट्रोल', 'डीजल', 'टैक्सी', 'बस', 'ट्रेन'].some((k) => lower.includes(k))) return 'travel';
    if (['खरीदारी', 'शॉपिंग'].some((k) => lower.includes(k))) return 'shopping';
    if (['दवाई', 'अस्पताल', 'डॉक्टर', 'इलाज'].some((k) => lower.includes(k))) return 'health';
    if (['पढ़ाई', 'फीस', 'किताब', 'स्कूल', 'कॉलेज'].some((k) => lower.includes(k))) return 'education';
    if (['मनोरंजन', 'फिल्म'].some((k) => lower.includes(k))) return 'entertainment';
  }
  if (txType === 'income') {
    if (['salary', 'payroll', 'wages', 'stipend'].some((k) => lower.includes(k))) return 'Salary';
    if (['dividend', 'interest', 'int.pd', 'mf ', 'mutual fund', 'zerodha', 'groww'].some((k) => lower.includes(k))) {
      return 'Investment';
    }
    if (['rent', 'rental', 'lease'].some((k) => lower.includes(k))) return 'Rental';
    if (['bonus', 'gift', 'cashback', 'refund'].some((k) => lower.includes(k))) return 'Gift';
    if (['freelance', 'consult', 'upwork', 'fiverr', 'invoice'].some((k) => lower.includes(k))) return 'Freelance';
    return 'Other';
  }

  if (
    [
      'swiggy', 'zomato', 'food', 'grocery', 'groceries', 'bigbasket', 'blinkit',
      'zepto', 'instamart', 'cafe', 'coffee', 'starbucks', 'restaurant', 'dining',
      'dmart', 'bakery', 'tea',
    ].some((k) => lower.includes(k))
  ) {
    return 'food';
  }
  if (
    [
      'electricity', 'bescom', 'tata power', 'water', 'gas', 'bill', 'airtel',
      'jio', 'vi ', 'broadband', 'fiber', 'act ', 'wifi', 'recharge', 'rent',
      'maintenance', 'emi', 'loan', 'insurance',
    ].some((k) => lower.includes(k))
  ) {
    return 'bills';
  }
  if (
    [
      'uber', 'ola', 'rapido', 'metro', 'irctc', 'flight', 'indigo', 'air india',
      'petrol', 'diesel', 'hpcl', 'bpcl', 'iocl', 'shell', 'fuel', 'fastag',
      'toll', 'train', 'bus',
    ].some((k) => lower.includes(k))
  ) {
    return 'travel';
  }
  if (
    [
      'amazon', 'flipkart', 'myntra', 'ajio', 'nykaa', 'meesho', 'mall', 'store',
      'shopping', 'decathlon', 'croma', 'reliance digital', 'apple',
    ].some((k) => lower.includes(k))
  ) {
    return 'shopping';
  }
  if (
    [
      'netflix', 'spotify', 'prime', 'hotstar', 'bookmyshow', 'pvr', 'inox',
      'movie', 'cinema', 'steam', 'playstation', 'gaming',
    ].some((k) => lower.includes(k))
  ) {
    return 'entertainment';
  }
  if (
    [
      'apollo', 'pharmeasy', '1mg', 'netmeds', 'hospital', 'clinic', 'pharmacy',
      'medical', 'doctor', 'lab', 'diagnostic', 'gym', 'cult',
    ].some((k) => lower.includes(k))
  ) {
    return 'health';
  }
  if (
    [
      'udemy', 'coursera', 'school', 'college', 'tuition', 'fees', 'book',
      'stationery', 'exam', 'byju', 'unacademy',
    ].some((k) => lower.includes(k))
  ) {
    return 'education';
  }
  return 'other';
}

export function normalizeCategory(raw: string | null | undefined, txType: 'income' | 'expense'): string {
  const val = (raw || '').trim().replace(/\s+/g, ' ');
  if (txType === 'income') {
    const match = VALID_INCOME_SOURCES.find((src) => src.toLowerCase() === val.toLowerCase());
    if (match) return match;
    const categorized = categorizeNarration(val, 'income');
    if (categorized !== 'Other') return categorized;
    // Preserve short custom sources (incl. Hindi/Unicode) instead of mangling to Other.
    if (val && val.length <= 40 && val.split(' ').length <= 4 && /\p{L}/u.test(val)) return val;
    return 'Other';
  }
  const lower = val.toLowerCase();
  if ((VALID_EXPENSE_CATEGORIES as readonly string[]).includes(lower)) {
    return lower;
  }
  const categorized = categorizeNarration(val, 'expense');
  if (categorized !== 'other') return categorized;
  // Preserve short custom categories (incl. Hindi/Unicode) instead of mangling to other.
  if (val && val.length <= 40 && val.split(' ').length <= 4 && /\p{L}/u.test(val)) return val;
  return 'other';
}

export const MAX_MONEY_AMOUNT = 1_000_000_000;

export function parseAmount(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0 || raw > MAX_MONEY_AMOUNT) return null;
    return Math.round(raw * 100) / 100;
  }
  let text = String(raw).trim();
  if (!text) return null;
  // Support accounting negative parentheses "(500.00)" and trailing "Cr." / "Dr."
  const parenMatch = text.match(/^\((.+)\)$/);
  if (parenMatch) text = parenMatch[1].trim();
  const cleaned = text
    .replace(/[₹$,\s]|rs\.?|inr/gi, '')
    .replace(/\.?(cr|dr)\.?$/i, '')
    .trim();
  const num = Math.abs(Number(cleaned));
  if (!Number.isFinite(num) || num <= 0 || num > MAX_MONEY_AMOUNT) return null;
  return Math.round(num * 100) / 100;
}

const MONTH_NAMES: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

function validateCalendarYmd(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 1970 || year > new Date().getUTCFullYear() + 1) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  // Future-date policy: allow at most one day ahead of the IST calendar date
  // (covers timezone/clock skew without letting ledger entries sit in the future).
  const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const maxIst = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate() + 1));
  if (dt.getTime() > maxIst.getTime()) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function normalizeDateStr(raw?: string | null): string | null {
  if (!raw) return null;
  const text = String(raw).trim().split('T')[0].split(' ')[0];
  if (!text) return null;

  // YYYY-MM-DD
  let m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) {
    return validateCalendarYmd(Number(m[1]), Number(m[2]), Number(m[3]));
  }
  // DD/MM/YYYY or DD-MM-YYYY
  m = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    return validateCalendarYmd(y, b, a) || validateCalendarYmd(y, a, b);
  }
  // DD-Mon-YYYY or DD-Mon-YY
  m = text.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{2,4})$/);
  if (m) {
    const mon = MONTH_NAMES[m[2].toLowerCase()];
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    if (mon) {
      return validateCalendarYmd(y, Number(mon), Number(m[1]));
    }
  }
  return null;
}

function parseDelimitedRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

function findHeaderIndex(rows: string[][]): { idx: number; colMap: Record<string, number> } {
  for (let idx = 0; idx < Math.min(rows.length, 40); idx += 1) {
    const cols = rows[idx].map((c) => c.trim().toLowerCase());
    if (cols.length < 2) continue;
    const colMap: Record<string, number> = {};
    // First pass: exact header names so specific columns ("Withdrawal") aren't shadowed by phrases like "Debit Card"
    cols.forEach((col, i) => {
      if (!col) return;
      if (['date', 'txn date', 'transaction date', 'posting date'].includes(col) && colMap.date === undefined) {
        colMap.date = i;
      } else if (['narration', 'description', 'particulars', 'remark', 'remarks', 'details'].includes(col) && colMap.description === undefined) {
        colMap.description = i;
      } else if (['category/source', 'category', 'source', 'title'].includes(col) && colMap.category === undefined) {
        colMap.category = i;
      } else if (col === 'type' && colMap.type === undefined) {
        colMap.type = i;
      } else if (['debit', 'withdrawal', 'withdrawal amt', 'debit amount', 'dr amt', 'paid out'].includes(col) && colMap.debit === undefined) {
        colMap.debit = i;
      } else if (['credit', 'deposit', 'deposit amt', 'credit amount', 'cr amt', 'paid in'].includes(col) && colMap.credit === undefined) {
        colMap.credit = i;
      } else if (['amount', 'txn amount', 'transaction amount'].includes(col) && colMap.amount === undefined) {
        colMap.amount = i;
      } else if (['dr/cr', 'cr/dr', 'drcr'].includes(col) && colMap.drcr === undefined) {
        colMap.drcr = i;
      }
    });
    cols.forEach((col, i) => {
      if (!col) return;
      if (col.includes('date') && !col.includes('value') && colMap.date === undefined) {
        colMap.date = i;
      } else if (col.includes('value') && col.includes('date') && colMap.date === undefined) {
        colMap.date = i;
      } else if (
        ['narration', 'description', 'particulars', 'remark', 'details'].some((k) => col.includes(k)) &&
        colMap.description === undefined
      ) {
        colMap.description = i;
      } else if (
        ['category/source', 'category', 'source', 'title'].includes(col) &&
        colMap.category === undefined
      ) {
        colMap.category = i;
      } else if (col === 'type' && colMap.type === undefined) {
        colMap.type = i;
      } else if (
        !col.includes('card') &&
        ['debit', 'withdrawal', 'dr amt', 'paid out'].some((k) => col.includes(k)) &&
        colMap.debit === undefined
      ) {
        colMap.debit = i;
      } else if (
        !col.includes('card') &&
        ['credit', 'deposit', 'cr amt', 'paid in'].some((k) => col.includes(k)) &&
        colMap.credit === undefined
      ) {
        colMap.credit = i;
      } else if (col.includes('amount') && colMap.amount === undefined) {
        colMap.amount = i;
      } else if (['dr/cr', 'cr/dr', 'drcr'].includes(col) && colMap.drcr === undefined) {
        colMap.drcr = i;
      }
    });

    const hasDesc = colMap.description !== undefined || colMap.category !== undefined;
    const hasMoney = colMap.amount !== undefined || colMap.debit !== undefined || colMap.credit !== undefined;
    if (hasDesc && hasMoney) {
      return { idx, colMap };
    }
  }
  return { idx: -1, colMap: {} };
}

export function parseCsvStatementTextWithMeta(text: string): { items: ParsedStatementTx[]; truncated: boolean } {
  const sample = text.split(/\r?\n/).slice(0, 15).join('\n');
  const tabCount = (sample.match(/\t/g) || []).length;
  const commaCount = (sample.match(/,/g) || []).length;
  const delimiter = tabCount > commaCount ? '\t' : ',';

  const rows = parseDelimitedRows(text, delimiter);
  if (rows.length === 0) return { items: [], truncated: false };

  const { idx: headerIdx, colMap } = findHeaderIndex(rows);
  if (headerIdx < 0) return { items: [], truncated: false };

  const parsed: ParsedStatementTx[] = [];
  for (const row of rows.slice(headerIdx + 1, headerIdx + 1 + 5000)) {
    if (row.length < 2) continue;
    const descRaw = colMap.description !== undefined && colMap.description < row.length ? row[colMap.description].trim() : '';
    const catRaw = colMap.category !== undefined && colMap.category < row.length ? row[colMap.category].trim() : '';
    const dateRaw = colMap.date !== undefined && colMap.date < row.length ? row[colMap.date].trim() : '';

    const description = descRaw || catRaw;
    if (!description) continue;
    const lowerDesc = description.toLowerCase();
    if (['opening balance', 'closing balance', 'statement summary', 'total debit', 'total credit'].some((s) => lowerDesc.includes(s))) {
      continue;
    }

    let txType: 'income' | 'expense' | null = null;
    let amount: number | null = null;

    if (colMap.debit !== undefined || colMap.credit !== undefined) {
      const debitVal = colMap.debit !== undefined && colMap.debit < row.length ? parseAmount(row[colMap.debit]) : null;
      const creditVal = colMap.credit !== undefined && colMap.credit < row.length ? parseAmount(row[colMap.credit]) : null;
      if (creditVal && !debitVal) {
        txType = 'income';
        amount = creditVal;
      } else if (debitVal) {
        txType = 'expense';
        amount = debitVal;
      }
    } else if (colMap.amount !== undefined && colMap.amount < row.length) {
      const rawAmt = row[colMap.amount].trim();
      amount = parseAmount(rawAmt);
      let typeHint = '';
      if (colMap.type !== undefined && colMap.type < row.length) {
        typeHint = row[colMap.type].trim().toLowerCase();
      } else if (colMap.drcr !== undefined && colMap.drcr < row.length) {
        typeHint = row[colMap.drcr].trim().toLowerCase();
      }

      if (['income', 'credit', 'cr'].includes(typeHint) || rawAmt.toLowerCase().endsWith('cr')) {
        txType = 'income';
      } else if (
        ['expense', 'debit', 'dr'].includes(typeHint) ||
        rawAmt.startsWith('-') ||
        rawAmt.toLowerCase().endsWith('dr')
      ) {
        txType = 'expense';
      } else if (rawAmt.startsWith('+')) {
        txType = 'income';
      } else {
        txType = 'expense';
      }
    }

    if (!amount || !txType) continue;

    if (parsed.length >= 150) {
      return { items: parsed, truncated: true };
    }
    parsed.push({
      type: txType,
      amount,
      category: normalizeCategory(catRaw || description, txType),
      description: description.slice(0, 200),
      date: normalizeDateStr(dateRaw),
    });
  }

  return { items: parsed, truncated: false };
}

export function parseCsvStatementText(text: string): ParsedStatementTx[] {
  return parseCsvStatementTextWithMeta(text).items;
}

async function callGeminiMultimodal(
  prompt: string,
  mimeType: string,
  b64Data: string,
  maxTokens = 2048,
  signal?: AbortSignal,
  onBeforeAi?: () => Promise<boolean>,
): Promise<unknown> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('AI document scanning is not configured on this server.');
  }
  if (onBeforeAi && !(await onBeforeAi())) {
    throw new Error('Daily AI assistant & scanning limit reached for your account. Resets at midnight IST.');
  }

  const payload = {
    contents: [
      {
        role: 'user',
        parts: [
          { text: prompt },
          { inlineData: { mimeType, data: b64Data } },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: maxTokens,
      responseMimeType: 'application/json',
    },
  };

  let lastError = 'AI extraction failed';
  for (const modelName of MULTIMODAL_MODELS) {
    if (signal?.aborted) {
      throw new Error('Request cancelled');
    }
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const timeout = setTimeout(() => controller.abort(), 25_000);
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify(payload),
          signal: controller.signal,
        }
      );
      if (resp.ok) {
        const body = (await resp.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = body.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
          return JSON.parse(cleaned);
        }
      } else {
        lastError = `Upstream HTTP ${resp.status}`;
        if (resp.status === 400 || resp.status === 401 || resp.status === 403) break;
      }
    } catch (err) {
      if (signal?.aborted) {
        throw new Error('Request cancelled');
      }
      lastError = err instanceof Error && err.name === 'AbortError' ? 'AI service timed out' : 'AI extraction failed';
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', onAbort);
    }
  }
  throw new Error(lastError);
}

function normalizeAiStatementItemsWithMeta(raw: unknown): { items: ParsedStatementTx[]; truncated: boolean } {
  let list: unknown = raw;
  if (raw && typeof raw === 'object' && 'transactions' in raw && Array.isArray((raw as { transactions: unknown }).transactions)) {
    list = (raw as { transactions: unknown[] }).transactions;
  }
  if (!Array.isArray(list)) return { items: [], truncated: false };

  const result: ParsedStatementTx[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const txType: 'income' | 'expense' = String(rec.type || '').toLowerCase() === 'income' ? 'income' : 'expense';
    const amount = parseAmount(rec.amount);
    if (!amount) continue;
    const description = String(rec.description || '').trim().slice(0, 200) || 'Bank transaction';
    const category = normalizeCategory(String(rec.category || description), txType);
    if (result.length >= 150) return { items: result, truncated: true };
    result.push({
      type: txType,
      amount,
      category,
      description,
      date: normalizeDateStr(typeof rec.date === 'string' ? rec.date : null),
    });
  }
  return { items: result, truncated: false };
}

export async function extractUpiOrReceipt(
  imageData: string,
  signal?: AbortSignal,
  onBeforeAi?: () => Promise<boolean>,
) {
  const { mimeType, b64Data } = splitDataUrl(imageData);
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif'].includes(mimeType)) {
    throw new Error('Uploaded file must be an image (PNG, JPEG, WebP or HEIC)');
  }

  const prompt =
    'You are a financial OCR engine for an Indian personal finance app (Kuberix). ' +
    'Analyze this UPI payment screenshot or paper/digital receipt. Return a single JSON object with keys: ' +
    "amount (number), type ('expense' or 'income'), merchant (string), " +
    "category (expense: ['food','bills','travel','shopping','entertainment','health','education','other']; income: ['Salary','Freelance','Investment','Rental','Gift','Other']), " +
    "description (string), payment_app (string), transaction_date ('YYYY-MM-DD' or null), confidence ('high'|'medium'|'low'), warning (string or null).";

  let raw = await callGeminiMultimodal(prompt, mimeType, b64Data, 512, signal, onBeforeAi);
  if (Array.isArray(raw) && raw.length > 0) raw = raw[0];
  if (!raw || typeof raw !== 'object') {
    throw new Error('Unexpected response format from AI scanner');
  }

  const rec = raw as Record<string, unknown>;
  const txType: 'income' | 'expense' = String(rec.type || '').toLowerCase() === 'income' ? 'income' : 'expense';
  const amount = parseAmount(rec.amount) || 0;
  const merchant = String(rec.merchant || '').trim().slice(0, 100);
  const description =
    String(rec.description || '').trim().slice(0, 200) ||
    (merchant ? `UPI: ${merchant}` : 'Scanned receipt');
  const category = normalizeCategory(String(rec.category || `${merchant} ${description}`), txType);
  const rawConf = String(rec.confidence || 'medium').toLowerCase();
  const confidence = rawConf === 'high' || rawConf === 'low' ? rawConf : 'medium';
  let warning = rec.warning ? String(rec.warning) : null;
  if (amount <= 0 && !warning) {
    warning = 'Could not clearly read the amount. Please enter or verify it before saving.';
  }

  return {
    amount,
    type: txType,
    merchant: merchant || 'Unknown',
    category,
    description,
    // Income saves use `note`; expense saves use `description`. Provide both so
    // a scanned income receipt does not lose its narration.
    note: description,
    payment_app: String(rec.payment_app || '').trim().slice(0, 40),
    transaction_date: normalizeDateStr(typeof rec.transaction_date === 'string' ? rec.transaction_date : null),
    confidence,
    warning,
  };
}

export async function parseBankStatement(
  fileName: string,
  fileData: string,
  signal?: AbortSignal,
  onBeforeAi?: () => Promise<boolean>,
) {
  const { mimeType, b64Data } = splitDataUrl(fileData);
  const extMatch = (fileName || '').toLowerCase().match(/(\.[^.]+)$/);
  const ext = extMatch ? extMatch[1] : '';

  let items: ParsedStatementTx[] = [];
  let truncated = false;
  let source = 'csv_parser';

  if (
    ext !== '.pdf' &&
    (ext === '.csv' || ext === '.txt' || ['text/csv', 'text/plain', 'application/vnd.ms-excel'].includes(mimeType))
  ) {
    if (!['text/csv', 'text/plain', 'application/vnd.ms-excel', 'application/octet-stream'].includes(mimeType)) {
      throw new Error('Unsupported file type. Please upload a .csv, .txt, or .pdf bank statement.');
    }
    const rawBuffer = Buffer.from(b64Data, 'base64');
    if (rawBuffer.length > 10 * 1024 * 1024) {
      throw new Error('Statement file is too large (max 10 MB of text)');
    }
    const text = rawBuffer.toString('utf8').replace(/^\uFEFF/, '');
    const csvParsed = parseCsvStatementTextWithMeta(text);
    items = csvParsed.items;
    truncated = csvParsed.truncated;
    if (items.length === 0 && (process.env.GEMINI_API_KEY || '').trim()) {
      const prompt =
        'Extract bank statement transactions from this text. Return a JSON array of objects with keys: ' +
        "date ('YYYY-MM-DD' or null), type ('income' or 'expense'), amount (positive number), category, description. Ignore opening/closing balances.";
      const b64Txt = Buffer.from(text.slice(0, 60000), 'utf8').toString('base64');
      const aiItems = await callGeminiMultimodal(prompt, 'text/plain', b64Txt, 4096, signal, onBeforeAi);
      const aiParsed = normalizeAiStatementItemsWithMeta(aiItems);
      items = aiParsed.items;
      truncated = aiParsed.truncated;
      source = 'gemini_statement';
    }
  } else if (ext === '.pdf' || mimeType === 'application/pdf') {
    const rawBuffer = Buffer.from(b64Data, 'base64');
    if (rawBuffer.length > 10 * 1024 * 1024) {
      throw new Error('Statement PDF is too large (max 10 MB)');
    }
    if (!rawBuffer.subarray(0, 5).toString('latin1').startsWith('%PDF-')) {
      throw new Error('Invalid PDF statement file');
    }
    const prompt =
      'Extract all debit and credit transactions from this bank statement PDF. Return a JSON array of objects (up to 100 transactions) with keys: ' +
      "date ('YYYY-MM-DD' or null), type ('income' or 'expense'), amount (positive number), category, description. Skip summary rows.";
    const aiItems = await callGeminiMultimodal(prompt, 'application/pdf', b64Data, 4096, signal, onBeforeAi);
    const aiParsed = normalizeAiStatementItemsWithMeta(aiItems);
    items = aiParsed.items;
    truncated = aiParsed.truncated;
    source = 'gemini_pdf';
  } else {
    throw new Error('Unsupported file type. Please upload a .csv, .txt, or .pdf bank statement.');
  }

  const totalIncome = Math.round(items.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0) * 100) / 100;
  const totalExpenses = Math.round(items.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0) * 100) / 100;

  return {
    file_name: String(fileName || '').slice(0, 150),
    parser_source: source,
    total_found: items.length,
    // Exact truncation: true only when valid rows were actually dropped at the 150 cap.
    truncated,
    total_income: totalIncome,
    total_expenses: totalExpenses,
    transactions: items,
  };
}
