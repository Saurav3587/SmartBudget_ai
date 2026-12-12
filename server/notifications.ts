import crypto from 'node:crypto';
import { categorizeNarration } from './imports.ts';
import type { CapturedNotificationRecord, InMemoryStore, StoreSnapshot } from './store.ts';

const UPI_APP_PACKAGES: Record<string, string> = {
  'com.phonepe.app': 'PhonePe',
  'com.google.android.apps.nbu.paisa.user': 'Google Pay',
  'net.one97.paytm': 'Paytm',
  'in.org.npci.upiapp': 'BHIM UPI',
  'in.amazon.mShop.android.shopping': 'Amazon Pay',
  'com.dreamplug.androidapp': 'CRED',
  'money.super.payments': 'super.money',
  'com.whatsapp': 'WhatsApp Pay',
  'com.slice': 'slice',
  'com.freecharge.android': 'Freecharge',
  'com.mobikwik_new': 'MobiKwik',
  'com.myairtelapp': 'Airtel Thanks',
  'com.jio.myjio': 'JioPay',
};

const SMS_APP_PACKAGES: Record<string, string> = {
  'com.google.android.apps.messaging': 'Messages',
  'com.samsung.android.messaging': 'Samsung Messages',
  'com.android.mms': 'Messages',
  'com.oneplus.mms': 'Messages',
  'com.miui.mms': 'Messages',
  'com.truecaller': 'Truecaller',
  'com.microsoft.android.smsorganizer': 'SMS Organizer',
};

const BANK_APP_PACKAGES: Record<string, string> = {
  'com.snapwork.hdfc': 'HDFC Bank',
  'com.hdfc.payzapp': 'PayZapp',
  'com.csam.icici.bank.imobile': 'iMobile Pay',
  'com.sbi.lotusintouch': 'YONO SBI',
  'com.sbi.SBIFreedomPlus': 'YONO Lite SBI',
  'com.axis.mobile': 'Axis Mobile',
  'com.msf.kbank.mobile': 'Kotak Mahindra Bank',
  'com.kotak811mobilebankingapp': 'Kotak 811',
  'com.bankofbaroda.mconnect': 'bob World',
  'com.infrasofttech.CentralBank': 'Cent Mobile',
  'com.canarabank.mobility': 'Canara ai1',
  'com.Version1': 'PNB ONE',
  'com.fss.indus': 'IndusMobile',
  'com.idfcfirstbank.optimus': 'IDFC FIRST Bank',
  'com.fedmobile': 'FedMobile',
  'money.jupiter': 'Jupiter',
  'com.epifi.paisa': 'Fi Money',
  'com.yesbank': 'IRIS by YES BANK',
  'com.infrasoft.uboi': 'Vyom Union Bank',
};

const BANK_KEYWORDS = [
  'hdfc', 'icici', 'sbi', 'axis', 'kotak', 'baroda', 'pnb', 'canara',
  'indusind', 'idfc', 'federal', 'yes bank', 'union bank', 'imobile',
  'yono', 'jupiter', 'bank', 'payzapp',
];

const UPI_KEYWORDS = ['phonepe', 'gpay', 'google pay', 'paytm', 'bhim', 'cred', 'upi', 'amazon pay'];

const STRONG_INCOME_PHRASES = [
  'sent you', 'paid you', 'has sent you', 'money received', 'received from',
  'credited to', 'credited with', 'credited by', 'is credited', 'has been credited',
  'was credited', 'deposited in', 'deposited to', 'refund of', 'refunded',
  'cashback received', 'cashback credited',
];

const STRONG_EXPENSE_PHRASES = [
  'debited from', 'debited by', 'debited with', 'debited for', 'is debited',
  'has been debited', 'was debited', 'you paid', 'paid to', 'sent to',
  'payment of', 'paid via', 'spent on', 'spent at', 'withdrawn',
  'transferred to', 'auto-debited', 'autodebited', 'mandate executed', 'purchase of',
];

const IGNORE_ONLY_NOISE_PHRASES = [
  'otp', 'one time password', 'one-time password', 'verification code', 'do not share', 'ओटीपी', 'पासकोड', 'सत्यापन कोड', 'कोड',
  'has requested', 'requested money', 'collect request', 'payment request',
  'accept request', 'decline request', 'approve request', 'due date', 'bill is due',
  'payment due', 'reminder to pay', 'scratch card', 'cashback offer', 'win up to',
  'win upto', 'pre-approved', 'apply now', 'increase limit', 'transaction failed',
  'payment failed', 'has failed', 'declined', 'unsuccessful',
];

const BALANCE_CLAUSE_RE =
  /\b(?:avl\.?\s*bal(?:ance)?|available\s+bal(?:ance)?|clear\s+bal(?:ance)?|closing\s+bal(?:ance)?|opening\s+bal(?:ance)?|curr(?:ent)?\s+bal(?:ance)?|total\s+bal(?:ance)?|ledger\s+bal(?:ance)?|effective\s+bal(?:ance)?|your\s+bal(?:ance)?|a\/c\s+bal(?:ance)?|acct?\.?\s+bal(?:ance)?|bal(?:ance)?\s*(?:is|:|=|-|of\s+(?:₹|rs\.?|inr))|bal\.?\s+(?:₹|rs\.?|inr))\b/i;

const AMOUNT_PATTERNS = [
  /(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi,
  /\b([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:₹|rs\.?|inr)\b/gi,
];

const UTR_PATTERNS = [
  /(?:upi\s*ref(?:erence)?(?:\s*(?:no\.?|id|number))?|utr(?:\s*(?:no\.?|id|number))?|rrn(?:\s*(?:no\.?|id))?|ref(?:erence)?(?:\s*(?:no\.?|id|number))?|txn\s*(?:id|no\.?)|transaction\s*(?:id|no\.?)|imps\s*ref(?:\s*no\.?)?|neft\s*ref(?:\s*no\.?)?)\s*[:#-]?\s*([A-Za-z0-9]{8,24})/i,
  /\bUPI\/(\d{9,16})\b/i,
];

const GENERIC_COUNTERPARTIES = new Set([
  '', 'upi', 'bank', 'transfer', 'upi transfer', 'merchant', 'unknown', 'payment', 'credit', 'debit',
]);

export const AUTO_TRACK_RAW_PLACEHOLDER = '[Auto-Track text not stored]';

const KNOWN_AUTO_TRACK_PACKAGES: Record<string, string> = {
  ...UPI_APP_PACKAGES,
  ...SMS_APP_PACKAGES,
  ...BANK_APP_PACKAGES,
};

export function canonicalAutoTrackPackage(packageName: string | null | undefined): string {
  const pkg = (packageName || '').trim();
  return KNOWN_AUTO_TRACK_PACKAGES[pkg] ? pkg : 'unknown';
}

export function canonicalAutoTrackApp(
  packageName: string | null | undefined,
  sourceKind?: string | null,
): string {
  const pkg = (packageName || '').trim();
  if (KNOWN_AUTO_TRACK_PACKAGES[pkg]) return KNOWN_AUTO_TRACK_PACKAGES[pkg];
  if (sourceKind === 'sms') return 'Messages';
  if (sourceKind === 'upi_app') return 'UPI App';
  if (sourceKind === 'bank_app') return 'Bank Alert';
  return 'Notification';
}

export function classifySource(packageName: string, appName: string, title: string, text: string): [string, string] {
  const pkg = (packageName || '').trim();
  const pkgLower = pkg.toLowerCase();
  const appClean = (appName || '').trim();

  // Deny-by-default: only allowlisted packages keep their identity, and the
  // displayed app name is always our canonical label — never caller-supplied
  // text, which could itself carry an OTP.
  if (UPI_APP_PACKAGES[pkg]) return ['upi_app', UPI_APP_PACKAGES[pkg]];
  if (SMS_APP_PACKAGES[pkg]) return ['sms', SMS_APP_PACKAGES[pkg]];
  if (BANK_APP_PACKAGES[pkg]) return ['bank_app', BANK_APP_PACKAGES[pkg]];

  const hint = `${pkgLower} ${appClean.toLowerCase()}`.trim();
  if (['sms', 'messaging', 'mms', 'truecaller', 'messages'].some((k) => hint.includes(k))) {
    return ['sms', 'Messages'];
  }
  if (UPI_KEYWORDS.some((k) => hint.includes(k))) {
    return ['upi_app', 'UPI App'];
  }
  if (BANK_KEYWORDS.some((k) => hint.includes(k))) {
    return ['bank_app', 'Bank Alert'];
  }

  const combined = `${title} ${text}`.toLowerCase();
  if (['a/c', 'acct', 'account', 'avl bal', 'imps', 'neft'].some((k) => combined.includes(k))) {
    return ['bank_app', 'Bank Alert'];
  }
  return ['other', 'Notification'];
}

export function computeFingerprint(packageName: string, title: string, rawText: string): string {
  const normPkg = (packageName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const normTitle = (title || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const normText = (rawText || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return crypto.createHash('sha256').update(`${normPkg}|${normTitle}|${normText}`).digest('hex');
}

export function extractAmount(fullText: string): number | null {
  if (!fullText) return null;
  const primaryClause = fullText.split(BALANCE_CLAUSE_RE)[0];
  for (const candidateText of [primaryClause, fullText]) {
    for (const pat of AMOUNT_PATTERNS) {
      pat.lastIndex = 0;
      let match = pat.exec(candidateText);
      while (match) {
        const val = Math.round(Number(match[1].replace(/,/g, '')) * 100) / 100;
        if (Number.isFinite(val) && val > 0 && val <= 100_000_000) {
          return val;
        }
        match = pat.exec(candidateText);
      }
    }
  }
  return null;
}

export function extractUtr(fullText: string): string | null {
  if (!fullText) return null;
  for (const pat of UTR_PATTERNS) {
    const m = fullText.match(pat);
    if (m) {
      const token = m[1].trim();
      if (token.length >= 8 && /\d/.test(token)) {
        return token.slice(0, 64);
      }
    }
  }
  return null;
}

/** Store a privacy-preserving UTR token (masked suffix + hash) so 24h dedup works without storing raw UTRs. */
export function encodeStoredUtr(rawUtr: string | null): string | null {
  if (!rawUtr) return null;
  const digest = crypto.createHash('sha256').update(rawUtr).digest('hex').slice(0, 12);
  const last4 = rawUtr.slice(-4);
  return `****${last4}#${digest}`;
}

export function maskUtrForDisplay(storedUtr: string | null): string | null {
  if (!storedUtr) return null;
  const hashIdx = storedUtr.indexOf('#');
  if (hashIdx > 0) return storedUtr.slice(0, hashIdx);
  return storedUtr.length > 4 ? `****${storedUtr.slice(-4)}` : '****';
}

export function detectTxType(fullText: string): 'income' | 'expense' | null {
  const lowered = ` ${fullText.toLowerCase()} `;
  const primaryLowered = lowered.split(BALANCE_CLAUSE_RE)[0];

  if (STRONG_INCOME_PHRASES.some((p) => primaryLowered.includes(p))) return 'income';
  if (STRONG_EXPENSE_PHRASES.some((p) => primaryLowered.includes(p))) return 'expense';

  if (/\b(?:credited|received|deposited|refund|cr)\b/.test(primaryLowered)) return 'income';
  if (/\b(?:debited|paid|spent|withdrawn|sent|dr)\b/.test(primaryLowered)) return 'expense';
  return null;
}


/** Normalize Indic/fullwidth digits to ASCII for OTP detection only. */
export function normalizeOtpDigits(raw: string | null | undefined): string {
  return (raw || '').replace(/[\u0966-\u096F\u09E6-\u09EF\u0A66-\u0A6F\u0AE6-\u0AEF\u0B66-\u0B6F\u0BE6-\u0BEF\u0C66-\u0C6F\u0CE6-\u0CEF\u0D66-\u0D6F\uFF10-\uFF19]/g, (ch) => {
    const code = ch.codePointAt(0) || 48;
    const bases = [0x0966,0x09e6,0x0a66,0x0ae6,0x0b66,0x0be6,0x0c66,0x0ce6,0x0d66,0xff10];
    const base = bases.find((b) => code >= b && code <= b + 9) ?? 48;
    return String(code - base);
  });
}


// ---------------------------------------------------------------------------
// Deny-by-default digit stripping for derived/stored fields.
//
// Instead of chasing OTP phrasings ("code hai", "कोड निम्नलिखित है", ...),
// any standalone 4+ digit sequence (Latin/Devanagari, spaced, hyphenated or
// glued to letters) is removed from derived fields regardless of the words
// around it. Only clearly legitimate numeric contexts are preserved: dates,
// currency amounts, pincodes, fees, decimals, percentages, times and masked
// tails (****1234). The amount itself lives in its own numeric field, so a
// derived description/counterparty never needs a long digit sequence.
// ---------------------------------------------------------------------------
const PROTECTED_NUMERIC_PATTERNS: RegExp[] = [
  /\*{2,}\d{4}\b/g,
  /\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b/g,
  /\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/g,
  /\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b/g,
  /\b\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{4}\b/gi,
  /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{4}\b/gi,
  /\b(?:pin\s*code|pincode|postal\s*code)\s*[:#-]?\s*\d{6}\b/gi,
  /(?:₹|rs\.?|inr)\s*\d[\d,]*(?:\.\d{1,2})?(?!\d)/gi,
  /\b\d[\d,]*(?:\.\d{1,2})?(?!\d)\s*(?:₹|rs\.?|inr)\b/gi,
  /\b(?:verification\s+)?fee\s*(?:is|:|=)?\s*\d[\d,]*(?:\.\d{1,2})?(?!\d)/gi,
  /\b\d+\.\d{2}(?!\d)/g,
  /\b\d+(?:\.\d+)?%/g,
  /\b\d{1,2}:\d{2}(?::\d{2})?\b/g,
  /\b(?:order|invoice|booking|ticket)\s*#?\s*\d{4,9}\b/gi,
  /^\s*(?:19|20)\d{2}\s*$/g,
];

function protectLegitNumerics(text: string): { text: string; restore: (t: string) => string } {
  const saved: string[] = [];
  let out = text;
  for (const pat of PROTECTED_NUMERIC_PATTERNS) {
    pat.lastIndex = 0;
    out = out.replace(pat, (m) => {
      saved.push(m);
      return `\uE000${saved.length - 1}\uE001`;
    });
  }
  return {
    text: out,
    restore: (t: string) => t.replace(/\uE000(\d+)\uE001/g, (_, i: string) => saved[Number(i)] ?? ''),
  };
}

/** Remove standalone 4+ digit sequences (any script/spacing/gluing). */
export function stripStoredDigitSequences(raw: string | null | undefined): string {
  const normalized = normalizeOtpDigits(raw);
  if (!normalized) return '';
  const { text, restore } = protectLegitNumerics(normalized);
  const stripped = text
    .replace(/(?<![\d.,])\d(?:\.\d){3,}(?![\d.])/g, ' ')
    .replace(/(?<![\d.,])\d{2,4}(?:\.\d{2,4})+(?![\d.])/g, ' ')
    .replace(/(?<![\d.,])\d(?:[ -]\d){3,}(?!\d)/g, ' ')
    .replace(/(?<![\d.,])\d{2,4}(?:[ -]\d{2,4})+(?!\d)/g, ' ')
    .replace(/\d{1,3}(?:,\d{2,3})+(?:\.\d+)?/g, ' ')
    .replace(/\d{4,}/g, ' ');
  return restore(stripped)
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim();
}

/**
 * Strip an embedded bare code (6+ digits total: compact, spaced, hyphenated
 * or dot-separated, e.g. "lunch 482913" / "lunch 482.913") from manual or
 * imported free text. Legitimate numeric contexts (currency amounts, dates,
 * pincodes, order numbers, decimals) and short 4-5 digit amounts such as
 * "rent 5000" are preserved; keyword OTP/PIN text is blocked separately by
 * hasOtpLeak, and the legacy cleanup scrubber remains stricter (4+ digits).
 */
export function stripEmbeddedBareCodes(raw: string | null | undefined): string {
  const normalized = normalizeOtpDigits(raw);
  if (!normalized) return '';
  const { text, restore } = protectLegitNumerics(normalized);
  const stripped = text
    .replace(/\d(?:[ .-]\d){5,}(?![\d.])/g, ' ')
    .replace(/\d{2,4}(?:[ .-]\d{2,4})+(?![\d.])/g, (m) =>
      m.replace(/\D/g, '').length >= 6 ? ' ' : m,
    )
    .replace(/\d{6,}/g, ' ');
  return restore(stripped)
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim();
}

export function hasEmbeddedBareCode(raw: string | null | undefined): boolean {
  const normalized = normalizeOtpDigits(raw).replace(/\s+/g, ' ').trim();
  if (!normalized) return false;
  return stripEmbeddedBareCodes(normalized) !== normalized;
}

/** True when a derived/stored field still carries a 4+ digit sequence. */
export function hasStoredDigitSequence(raw: string | null | undefined): boolean {
  const normalized = normalizeOtpDigits(raw).replace(/\s+/g, ' ').trim();
  if (!normalized) return false;
  return stripStoredDigitSequences(normalized) !== normalized;
}

// Digit patterns covering 3-9 digit compact OTPs, 9-digit OTPs, and spaced/hyphenated groups
// (e.g. "123 456", "123-456", "1 2 3 4 5 6", "12 34 56", "123 456 789", "123456789").
const OTP_DIGITS_3_TO_9 = '(?:\\d{3}\\.\\d{3}|\\d{2}(?:\\.\\d{2}){2}|\\d(?:[\\s-]\\d){3,8}|\\d{2,4}(?:[\\s-]\\d{2,4}){1,2}|\\d{3,9})';
const OTP_DIGITS_4_TO_9 = '(?:\\d{3}\\.\\d{3}|\\d{2}(?:\\.\\d{2}){2}|\\d(?:[\\s-]\\d){3,8}|\\d{2,4}(?:[\\s-]\\d{2,4}){1,2}|\\d{4,9})';

// Hindi OTP keywords (कोड / सत्यापन कोड / ओटीपी / पासकोड) and bare
// "verification 123456" (no "code" word). Digits are normalized first, so
// Devanagari digits are covered. A few filler words may sit between the
// keyword and the digits ("आपका कोड है 123456", "verification number is
// 123456", "123456 आपका सत्यापन कोड है"), but the keyword must still be
// present so legitimate text like "verification fee 500" or
// "Paid Rs 123456" is safe.
const OTP_KEYWORD_HINDI = '(?:ओटीपी|पासकोड|सत्यापन(?:\\s*कोड)?|कोड)';
const OTP_KEYWORD_MIXED = `(?:${OTP_KEYWORD_HINDI}|verification(?:\\s*(?:code|number))?|code(?:\\s*number)?)`;
const OTP_FILLER_WORD = '(?:है|हैं|था|निम्नलिखित|निम्न|नीचे|दिया|गया|गयी|नंबर|number|no\\.?|is|was|your|my|the|आपका|आपकी|मेरा|मेरी|यह|ये|hai|hain|tha|aapka|apka|mera|meri|yeh|ye|following|below|given)';
const OTP_KEYWORD_PREFIX = `(?<![A-Za-z])(?:(?:आपका|आपकी|मेरा|मेरी|aapka|apka|mera|meri|your|my|the)\\s+)?${OTP_KEYWORD_MIXED}(?:\\s+${OTP_FILLER_WORD}){0,4}[\\s:=#_-]*`;
const OTP_KEYWORD_SUFFIX = `(?:\\s+${OTP_FILLER_WORD}){0,4}\\s+${OTP_KEYWORD_MIXED}(?:\\s+(?:है|हैं|hai|hain|is|was))?`;
const HINDI_OTP_SIGNAL_RE = new RegExp(
  `${OTP_KEYWORD_PREFIX}${OTP_DIGITS_3_TO_9}(?!\\d)|(?<!\\d)${OTP_DIGITS_3_TO_9}${OTP_KEYWORD_SUFFIX}`,
  'i',
);
const HINDI_OTP_REDACT_RE = new RegExp(
  `(${OTP_KEYWORD_PREFIX})${OTP_DIGITS_3_TO_9}(?!\\d)|(?<!\\d)${OTP_DIGITS_3_TO_9}(?=${OTP_KEYWORD_SUFFIX})`,
  'gi',
);
const HINDI_OTP_STRIP_RE = new RegExp(
  `${OTP_KEYWORD_PREFIX}${OTP_DIGITS_3_TO_9}(?!\\d)[^.\\n;]*|(?<!\\d)${OTP_DIGITS_3_TO_9}${OTP_KEYWORD_SUFFIX}[^.\\n;]*`,
  'gi',
);

const BARE_OTP_ONLY_RE = new RegExp(
  `^(?:<#>\\s*)?(?:G-)?${OTP_DIGITS_4_TO_9}(?:\\s+[A-Za-z0-9+/=]{11})?$`,
  'i',
);
const FOUR_DIGIT_YEAR_RE = /^(?:19|20)\d{2}$/;
const DATE_ONLY_RE = /^(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4})$/;

const DOT_SEPARATED_OTP_RE =
  /(?<![\d.,₹])(?:\d{3}\.\d{3}|\d{2}(?:\.\d{2}){2}|\d(?:\.\d){3,8})(?![\d.])/;

export function hasDotSeparatedOtp(raw: string | null | undefined): boolean {
  return DOT_SEPARATED_OTP_RE.test(normalizeOtpDigits(raw));
}

const SPACED_OTP_RE =
  /(?<![A-Za-z0-9+\-.₹])(?:\d(?:[\s-]\d){3,8}|\d{3}[\s-]\d{3}(?:[\s-]\d{3})?|\d{2}\s\d{2}\s\d{2}(?:\s\d{2})?)(?![A-Za-z0-9-])/;

const BARE_OTP_CONTEXT_RE = new RegExp(
  `(?:<#>\\s*(?:G-)?${OTP_DIGITS_4_TO_9}|(?<![A-Za-z0-9])G-\\d{4,9}\\b|\\b(?:use|enter|input|type|submit|key\\s+in|verify(?:\\s+with)?|confirm)\\s*(?:G-)?${OTP_DIGITS_4_TO_9}(?!\\d)|(?<![₹\\d.,])(?:G-)?${OTP_DIGITS_4_TO_9}\\s+(?:is\\s+)?(?:valid\\s+for|expires?\\s+in|to\\s+(?:verify|confirm|authori[sz]e|approve|complete|authenticate|proceed|login|log\\s+in|sign\\s+in)|for\\s+(?:your\\s+)?(?:verification|authentication|login|sign[\\s-]?in|payment|purchase|txn|transaction|order))\\b|^\\s*(?:G-)?${OTP_DIGITS_4_TO_9}\\s*(?:[-:|—]\\s*|is\\s+(?:for|your)\\s+))`,
  'i',
);

const VALID_FOR_WITH_CODE_RE = new RegExp(
  `(?=.*\\b(?:valid\\s+for|expires?\\s+in)\\s+\\d+\\s*(?:min|mins|minute|minutes|sec|secs|second|seconds)\\b)(?=.*(?<![₹\\d.,])${OTP_DIGITS_4_TO_9}(?!\\d))`,
  'i',
);

const OTP_SIGNAL_RE = new RegExp(
  `(?<![A-Za-z])(?:otp|o[\\s.-]*t[\\s.-]*p|one[\\s-]?time[\\s-]?password|verification[\\s-]?code|auth(?:entication)?[\\s-]?code|security[\\s-]?code|passcode|mpin|tpin|m-pin|cvv)(?![A-Za-z])|\\b(?:do\\s+not|don'?t|never)\\s+share\\b|(?<![A-Za-z])(?:code|pin)(?![A-Za-z])(?:[\\s:=#_-]*)(?:is\\s*[:=-]?\\s*)?${OTP_DIGITS_3_TO_9}(?!\\d)|(?<!\\d)${OTP_DIGITS_3_TO_9}(?:[\\s_-]*)(?:is\\s+(?:the\\s+|your\\s+|my\\s+)?|as\\s+(?:the\\s+|your\\s+|my\\s+)?|-\\s*)?(?:otp|o[\\s.-]*t[\\s.-]*p|one[\\s-]?time[\\s-]?password|verification[\\s-]?code|auth(?:entication)?[\\s-]?code|security[\\s-]?code|passcode|code|pin|mpin|tpin)\\b`,
  'i',
);

const REDACTED_MARKER_RE = /\[(?:redacted|security warning redacted)\]/i;

const UNREDACTED_OTP_IN_RAW_RE = new RegExp(
  `(?<![A-Za-z])(?:otp|o[\\s.-]*t[\\s.-]*p|one[\\s-]?time[\\s-]?password|verification[\\s-]?code|auth(?:entication)?[\\s-]?code|security[\\s-]?code|code|passcode|pin|mpin|tpin|m-pin|cvv)(?![A-Za-z])[^0-9.\\n;]{0,24}${OTP_DIGITS_3_TO_9}(?!\\d)|(?<!\\d)${OTP_DIGITS_3_TO_9}(?=(?:[\\s_-]*)(?:is\\s+(?:the\\s+|your\\s+|my\\s+)?|as\\s+(?:the\\s+|your\\s+|my\\s+)?|-\\s*)?(?:otp|verification[\\s-]?code|one[\\s-]?time[\\s-]?password|passcode|code|pin|mpin|tpin)\\b)|\\b(?:do\\s+not|don'?t|never)\\s+share\\b`,
  'i',
);

export function hasBareOtpOnly(raw: string | null | undefined): boolean {
  const trimmed = normalizeOtpDigits(raw).trim();
  if (!trimmed) return false;
  if (FOUR_DIGIT_YEAR_RE.test(trimmed) || DATE_ONLY_RE.test(trimmed)) return false;
  if (/^(?:\d{3}\.\d{3}|\d{2}(?:\.\d{2}){2}|\d(?:\.\d){3,8})$/.test(trimmed)) return true;
  return BARE_OTP_ONLY_RE.test(trimmed);
}

export function hasUnredactedOtpInRaw(raw: string | null | undefined): boolean {
  const s = normalizeOtpDigits(raw);
  if (!s.trim()) return false;
  return (
    UNREDACTED_OTP_IN_RAW_RE.test(s) ||
    HINDI_OTP_SIGNAL_RE.test(s) ||
    hasBareOtpOnly(s) ||
    DOT_SEPARATED_OTP_RE.test(s) ||
    SPACED_OTP_RE.test(s) ||
    BARE_OTP_CONTEXT_RE.test(s) ||
    VALID_FOR_WITH_CODE_RE.test(s)
  );
}

export function hasOtpSignal(raw: string): boolean {
  const s = normalizeOtpDigits(raw);
  if (!s.trim()) return false;
  return (
    OTP_SIGNAL_RE.test(s) ||
    HINDI_OTP_SIGNAL_RE.test(s) ||
    hasBareOtpOnly(s) ||
    DOT_SEPARATED_OTP_RE.test(s) ||
    SPACED_OTP_RE.test(s) ||
    BARE_OTP_CONTEXT_RE.test(s) ||
    VALID_FOR_WITH_CODE_RE.test(s)
  );
}

const AUTH_KEYWORD_RE =
  /(?<![A-Za-z])(?:otp|o[\s.-]*t[\s.-]*p|one[\s-]?time[\s-]?password|verification|auth(?:entication)?[\s-]?code|security[\s-]?code|passcode|mpin|tpin|m-pin|cvv|code|pin)(?![A-Za-z])|ओटीपी|पासकोड|सत्यापन|कोड|पिन/i;

export function hasOtpKeywordText(raw: string | null | undefined): boolean {
  return AUTH_KEYWORD_RE.test(normalizeOtpDigits(raw)) || /\b(?:do\s+not|don'?t|never)\s+share\b/i.test(raw || '');
}

export function hasOtpLeak(raw: string | null | undefined): boolean {
  const s = normalizeOtpDigits(raw);
  if (hasOtpSignal(s) || REDACTED_MARKER_RE.test(s)) return true;
  // Phrasing-independent: an auth keyword anywhere near any 3+ digit
  // sequence (legit pincode/fee/currency contexts removed first) is a leak,
  // whatever filler words sit between them.
  const { text } = protectLegitNumerics(s);
  return AUTH_KEYWORD_RE.test(text) && /\d{3,}|\d(?:[ .-]\d){2,}|\d{2,4}(?:\.\d{2,4})+/.test(text);
}

const STRIP_KEYWORD_CLAUSE_RE = new RegExp(
  `(?<![A-Za-z])(?:otp|o[\\s.-]*t[\\s.-]*p|one[\\s-]?time[\\s-]?password|verification[\\s-]?code|auth(?:entication)?[\\s-]?code|security[\\s-]?code|passcode|mpin|tpin|m-pin|cvv)(?![A-Za-z])(?:[\\s:=#_-]*)(?:(?:is|for|to|of)\\b)?[^.\\n;]{0,60}`,
  'gi',
);
const STRIP_USE_ENTER_RE = new RegExp(
  `\\b(?:use|enter|input|type|submit|key\\s+in|verify(?:\\s+with)?|confirm)\\s*(?:G-)?${OTP_DIGITS_3_TO_9}(?!\\d)(?:\\s+(?:as|to|for)\\b[^.\\n;]*)?`,
  'gi',
);
const STRIP_DIGITS_BEFORE_KW_RE = new RegExp(
  `(?<!\\d)${OTP_DIGITS_3_TO_9}(?:[\\s_-]*)(?:is\\s+(?:the\\s+|your\\s+|my\\s+)?|as\\s+(?:the\\s+|your\\s+|my\\s+)?|-\\s*)?(?:otp|o[\\s.-]*t[\\s.-]*p|one[\\s-]?time[\\s-]?password|verification[\\s-]?code|auth(?:entication)?[\\s-]?code|security[\\s-]?code|passcode|code|pin|mpin|tpin)\\b[^.\\n;]*`,
  'gi',
);
const STRIP_CODE_PIN_RE = new RegExp(
  `(?<![A-Za-z])(?:code|pin)(?![A-Za-z])(?:[\\s:=#_-]*)(?:is\\s*[:=-]?\\s*)?(?:${OTP_DIGITS_3_TO_9}(?!\\d)|\\[redacted\\])[^.\\n;]*`,
  'gi',
);
const STRIP_BARE_CONTEXT_RE = new RegExp(
  `(?:<#>\\s*(?:G-)?${OTP_DIGITS_4_TO_9}(?:\\s+[A-Za-z0-9+/=]{11})?|(?<![A-Za-z0-9])G-\\d{4,9}\\b|(?<![₹\\d.,])(?:G-)?${OTP_DIGITS_4_TO_9}\\s+(?:is\\s+)?(?:valid\\s+for|expires?\\s+in|to\\s+(?:verify|confirm|authori[sz]e|approve|complete|authenticate|proceed|login|log\\s+in|sign\\s+in)|for\\s+(?:your\\s+)?(?:verification|authentication|login|sign[\\s-]?in|payment|purchase|txn|transaction|order))[^.\\n;]*)`,
  'gi',
);
const STRIP_SPACED_OTP_RE = new RegExp(SPACED_OTP_RE.source, 'g');

/**
 * Strip OTP/verification/passcode codes and "do not share" warnings before any
 * counterparty or transaction description is constructed.
 */
export function stripOtpAndSecurityClauses(raw: string): string {
  if (hasBareOtpOnly(raw)) return '';
  const clauseStripped = normalizeOtpDigits(raw)
    // Dot-separated codes first: clause regexes stop at '.' and would
    // otherwise leave the second half ("OTP 482.913" -> ".913").
    .replace(new RegExp(DOT_SEPARATED_OTP_RE.source, 'g'), ' ')
    .replace(HINDI_OTP_STRIP_RE, ' ')
    .replace(STRIP_KEYWORD_CLAUSE_RE, ' ')
    .replace(STRIP_USE_ENTER_RE, ' ')
    .replace(STRIP_DIGITS_BEFORE_KW_RE, ' ')
    .replace(STRIP_CODE_PIN_RE, ' ')
    .replace(STRIP_BARE_CONTEXT_RE, ' ')
    .replace(STRIP_SPACED_OTP_RE, ' ')
    .replace(/\b(?:do\s+not|don'?t|never)\s+share\b[^.\n;]*/gi, ' ');
  // Deny-by-default: whatever phrasing survived, no 4+ digit sequence does.
  return stripStoredDigitSequences(clauseStripped);
}

const KNOWN_MERCHANT_BANK_NAMES: Array<[RegExp, string]> = [
  [/\bhdfc\b/i, 'HDFC Bank'],
  [/\bicici\b/i, 'ICICI Bank'],
  [/\bsbi\b|state\s+bank/i, 'SBI'],
  [/\baxis\b/i, 'Axis Bank'],
  [/\bkotak\b/i, 'Kotak Bank'],
  [/\bidfc\b/i, 'IDFC FIRST Bank'],
  [/\bindusind\b/i, 'IndusInd Bank'],
  [/\byes\s*bank\b/i, 'YES Bank'],
  [/\bpnb\b/i, 'PNB'],
  [/\bbank\s+of\s+baroda\b|\bbob\b/i, 'Bank of Baroda'],
  [/\bcanara\b/i, 'Canara Bank'],
  [/\bunion\s+bank\b/i, 'Union Bank'],
  [/\bfederal\b/i, 'Federal Bank'],
];

function extractKnownBankLabel(text: string): string {
  for (const [re, label] of KNOWN_MERCHANT_BANK_NAMES) {
    if (re.test(text || '')) return label;
  }
  return '';
}

function looksLikeSentenceFragment(candidate: string): boolean {
  const words = candidate.trim().split(/\s+/).filter(Boolean);
  if (words.length > 3 || candidate.length > 36) return true;
  return /\b(?:debited|credited|spent|paid|received|transaction|transfer|account|balance|share|anyone|requested|using|your)\b/i.test(
    candidate,
  );
}

function cleanEntity(raw: string): string {
  const stripped = stripOtpAndSecurityClauses(raw || '');
  let cleaned = stripped
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,:;\-|/\\()[\]{}]+|[\s.,:;\-|/\\()[\]{}]+$/g, '');
  cleaned = cleaned
    .replace(
      /\b(?:on|via|using|through|from|ref|utr|upi|avl|bal|a\/c|acct|date|otp|code|pin|cvv|passcode|verification|do|don'?t|never)\b.*$/i,
      '',
    )
    .replace(/^[\s.,:;-]+|[\s.,:;-]+$/g, '');
  if (cleaned.includes('@')) {
    cleaned = cleaned.split('@')[0].replace(/[._]/g, ' ').trim();
  }
  if (!cleaned || /^\d+$/.test(cleaned) || cleaned.length < 2 || hasOtpSignal(cleaned)) return '';
  return cleaned.slice(0, 100);
}

export function extractCounterparty(
  title: string,
  rawText: string,
  txType: 'income' | 'expense',
  bankOrAppFallback = '',
): string {
  const sanitizedTitle = stripOtpAndSecurityClauses(title || '');
  const sanitizedRaw = stripOtpAndSecurityClauses(rawText || '');
  const smsHasOtp = hasOtpSignal(`${title} ${rawText}`);
  const combined =
    sanitizedTitle && !sanitizedRaw.toLowerCase().includes(sanitizedTitle.toLowerCase())
      ? `${sanitizedTitle}. ${sanitizedRaw}`
      : sanitizedRaw;
  const primary = combined.split(BALANCE_CLAUSE_RE)[0];

  const patterns =
    txType === 'income'
      ? [
          /^([A-Za-z][A-Za-z0-9 .&_-]{1,50}?)\s+(?:has\s+)?(?:sent|paid)\s+you\b/i,
          /\breceived\s+(?:₹|rs\.?|inr)?\s*[0-9,]+(?:\.[0-9]{1,2})?\s+from\s+([A-Za-z][A-Za-z0-9 .&@_-]{1,60})/i,
          /\bfrom\s+([A-Za-z][A-Za-z0-9 .&@_-]{1,60})/i,
          /\bby\s+([A-Za-z][A-Za-z0-9 .&@_-]{1,60})/i,
          /\bUPI\/\d+\/([A-Za-z][A-Za-z0-9 .&_-]{2,50})/i,
        ]
      : [
          /\bpaid\s+(?:₹|rs\.?|inr)?\s*[0-9,]+(?:\.[0-9]{1,2})?\s+to\s+([A-Za-z][A-Za-z0-9 .&@_-]{1,60})/i,
          /\bsent\s+(?:₹|rs\.?|inr)?\s*[0-9,]+(?:\.[0-9]{1,2})?\s+to\s+([A-Za-z][A-Za-z0-9 .&@_-]{1,60})/i,
          /\bto\s+([A-Za-z][A-Za-z0-9 .&@_-]{1,60})/i,
          /\bat\s+([A-Za-z][A-Za-z0-9 .&@_-]{1,60})/i,
          /\bUPI\/\d+\/([A-Za-z][A-Za-z0-9 .&_-]{2,50})/i,
        ];

  const acceptCandidate = (rawCandidate: string): string => {
    const candidate = cleanEntity(rawCandidate);
    if (!candidate || GENERIC_COUNTERPARTIES.has(candidate.toLowerCase())) return '';
    if (smsHasOtp && looksLikeSentenceFragment(candidate)) return '';
    return candidate;
  };

  for (const pat of patterns) {
    const m = primary.match(pat);
    if (m) {
      const candidate = acceptCandidate(m[1]);
      if (candidate) return candidate;
    }
  }

  const slashMatch = primary.match(/\bUPI(?:\/[A-Z0-9]+){1,3}\/([A-Za-z][A-Za-z0-9 .&_-]{2,45})/i);
  if (slashMatch) {
    const candidate = acceptCandidate(slashMatch[1]);
    if (candidate) return candidate;
  }

  if (smsHasOtp) {
    return extractKnownBankLabel(`${title} ${rawText}`) || cleanEntity(bankOrAppFallback) || '';
  }
  return '';
}

export function parseNotificationPayload(
  packageName: string,
  appName: string,
  title: string,
  rawText: string,
) {
  const [sourceKind, resolvedApp] = classifySource(packageName, appName, title, rawText);
  const fullText = normalizeOtpDigits(title ? `${title} — ${rawText}`.replace(/^[\s—]+|[\s—]+$/g, '') : rawText.trim());
  const lowered = fullText.toLowerCase();

  const fingerprint = computeFingerprint(packageName, title, rawText);
  const rawUtr = extractUtr(fullText);
  const utrRef = encodeStoredUtr(rawUtr);

  // Only genuinely completed settlement phrasing (debited/credited/paid to/received/etc.)
  // may bypass OTP noise — generic "payment of" / "purchase of" appears in pre-auth
  // 3DS OTP SMSes ("Use 458912 as OTP for payment of Rs. 1,299...").
  const completedTxWithoutPaymentOf =
    STRONG_INCOME_PHRASES.some((phrase) => lowered.includes(phrase)) ||
    STRONG_EXPENSE_PHRASES.some(
      (phrase) => phrase !== 'payment of' && phrase !== 'purchase of' && lowered.includes(phrase),
    );
  const looksPreAuthOtpPrompt =
    new RegExp(
      `\\b(?:use|enter|input|type|submit|key\\s+in|verify(?:\\s+with)?|confirm)\\s*(?:otp|the\\s+otp|(?:G-)?${OTP_DIGITS_3_TO_9}(?!\\d))|(?<![A-Za-z])otp(?:[\\s:=#_-]*${OTP_DIGITS_3_TO_9})?\\s+(?:to\\s+(?:complete|verify|confirm|authori[sz]e|approve|proceed)|for\\s+(?:your\\s+)?(?:txn|transaction|payment|purchase|order))|(?<![₹\\d.,])(?:G-)?${OTP_DIGITS_4_TO_9}\\s+(?:is\\s+)?(?:valid\\s+for|expires?\\s+in|to\\s+(?:verify|confirm|authori[sz]e|approve|complete|authenticate|proceed|login|log\\s+in|sign\\s+in)|for\\s+(?:your\\s+)?(?:verification|authentication|payment|purchase|txn|transaction|order))\\b`,
      'i',
    ).test(fullText) ||
    BARE_OTP_CONTEXT_RE.test(fullText) ||
    VALID_FOR_WITH_CODE_RE.test(fullText) ||
    hasBareOtpOnly(rawText) ||
    hasBareOtpOnly(fullText);

  const hasCompletedTxSignal = completedTxWithoutPaymentOf && !looksPreAuthOtpPrompt;

  // Block pre-auth / bare-code / glued / spaced / 9-digit OTP alerts before amount parsing
  // so bare codes near an amount (e.g. "Use 458912 for payment of Rs. 1,299") never create false expenses.
  if (looksPreAuthOtpPrompt || (hasOtpSignal(fullText) && !hasCompletedTxSignal)) {
    return {
      should_record: false as const,
      ignore_reason: 'Ignored verification alert',
      source_kind: sourceKind,
      app_name: resolvedApp,
      fingerprint,
      utr_ref: null as string | null,
      tx_type: 'ignored' as const,
      amount: null as number | null,
      category: null as string | null,
      counterparty: null as string | null,
    };
  }

  for (const noise of IGNORE_ONLY_NOISE_PHRASES) {
    const isOtpNoise = noise.includes('otp') || noise.includes('password') || noise.includes('verification') || noise.includes('do not share') || ['ओटीपी','पासकोड','सत्यापन कोड','कोड'].includes(noise);
    if (lowered.includes(noise) && !(isOtpNoise && hasCompletedTxSignal)) {
      return {
        should_record: false as const,
        ignore_reason: 'Ignored non-transaction alert',
        source_kind: sourceKind,
        app_name: resolvedApp,
        fingerprint,
        utr_ref: null as string | null,
        tx_type: 'ignored' as const,
        amount: null as number | null,
        category: null as string | null,
        counterparty: null as string | null,
      };
    }
  }

  const amount = extractAmount(fullText);
  if (amount === null || amount <= 0) {
    return {
      should_record: false as const,
      ignore_reason: 'No valid transaction amount found',
      source_kind: sourceKind,
      app_name: resolvedApp,
      fingerprint,
      utr_ref: null as string | null,
      tx_type: 'ignored' as const,
      amount: null as number | null,
      category: null as string | null,
      counterparty: null as string | null,
    };
  }

  const txType = detectTxType(fullText);
  if (txType !== 'income' && txType !== 'expense') {
    return {
      should_record: false as const,
      ignore_reason: 'Could not determine debit or credit direction',
      source_kind: sourceKind,
      app_name: resolvedApp,
      fingerprint,
      utr_ref: null as string | null,
      tx_type: 'ignored' as const,
      amount: null as number | null,
      category: null as string | null,
      counterparty: null as string | null,
    };
  }

  const counterparty = extractCounterparty(title, rawText, txType, resolvedApp);
  const safeCategoryText = stripOtpAndSecurityClauses(`${title} ${rawText}`);
  const catInput = `${counterparty} ${safeCategoryText}`.trim();
  let category = categorizeNarration(catInput, txType);
  if (txType === 'income') {
    if (counterparty && category !== 'Salary' && category !== 'Gift' && counterparty.length > 1) {
      category = `UPI • ${counterparty}`.slice(0, 95);
    } else if (counterparty && category === 'Salary' && !lowered.includes('salary')) {
      category = `UPI • ${counterparty}`.slice(0, 95);
    } else if (category === 'Other') {
      category = counterparty ? `UPI • ${counterparty}`.slice(0, 95) : `UPI via ${resolvedApp}`.slice(0, 95);
    }
  }

  return {
    should_record: true as const,
    ignore_reason: null as string | null,
    source_kind: sourceKind,
    app_name: resolvedApp,
    fingerprint,
    utr_ref: utrRef,
    tx_type: txType,
    amount,
    category,
    counterparty: counterparty || resolvedApp,
  };
}

const REDACT_OTP_AFTER_KW_RE = new RegExp(
  `(?<![A-Za-z])(otp|o[\\s.-]*t[\\s.-]*p|one[\\s-]?time[\\s-]?password|verification[\\s-]?code|auth(?:entication)?[\\s-]?code|security[\\s-]?code|passcode|mpin|tpin|m-pin|pin|cvv)(?![A-Za-z])([^0-9.\\n;]{0,24})${OTP_DIGITS_3_TO_9}(?!\\d)`,
  'gi',
);
const REDACT_CODE_AFTER_KW_RE = new RegExp(
  `(?<![A-Za-z])(code)(?![A-Za-z])([\\s:=#_-]*(?:is\\s*[:=-]?\\s*)?)${OTP_DIGITS_3_TO_9}(?!\\d)`,
  'gi',
);
const REDACT_USE_ENTER_RE = new RegExp(
  `\\b(use|enter|input|type|submit|key\\s+in|verify(?:\\s+with)?|confirm)\\s*(?:G-)?${OTP_DIGITS_4_TO_9}(?!\\d)`,
  'gi',
);
const REDACT_OTP_BEFORE_KW_RE = new RegExp(
  `(?<!\\d)${OTP_DIGITS_3_TO_9}(?=(?:[\\s_-]*)(?:is\\s+(?:the\\s+|your\\s+|my\\s+)?|as\\s+(?:the\\s+|your\\s+|my\\s+)?|-\\s*)?(?:otp|verification[\\s-]?code|one[\\s-]?time[\\s-]?password|passcode|code|pin|mpin|tpin)\\b)`,
  'gi',
);
const REDACT_BARE_PREFIX_RE = new RegExp(
  `(<#>\\s*(?:G-)?)${OTP_DIGITS_4_TO_9}(?!\\d)|(?<![A-Za-z0-9])G-\\d{4,9}\\b`,
  'gi',
);
const REDACT_BARE_VALID_RE = new RegExp(
  `(?<![₹\\d.,])(?:G-)?${OTP_DIGITS_4_TO_9}(?=\\s+(?:is\\s+)?(?:valid\\s+for|expires?\\s+in|to\\s+(?:verify|confirm|authori[sz]e|approve|complete|authenticate|proceed|login|log\\s+in|sign\\s+in)|for\\s+(?:your\\s+)?(?:verification|authentication|login|sign[\\s-]?in|payment|purchase|txn|transaction|order))\\b)`,
  'gi',
);
const REDACT_BARE_LEADING_RE = new RegExp(
  `^(\\s*)(?:G-)?${OTP_DIGITS_4_TO_9}(?=\\s*(?:[-:|—]\\s*|is\\s+(?:for|your)\\s+))`,
  'i',
);

export function redactSensitiveNotificationText(raw: string): string {
  const input = normalizeOtpDigits(raw);
  if (hasBareOtpOnly(input)) {
    return '[redacted]';
  }
  let out = input
    // OTP / PIN / CVV / code phrases in either order, glued, spaced, or up to 9 digits
    .replace(HINDI_OTP_REDACT_RE, (_, kw?: string) => (kw ? `${kw}[redacted]` : '[redacted]'))
    .replace(REDACT_OTP_AFTER_KW_RE, (_, kw: string, sep: string) => `${kw}${sep || ' '}[redacted]`)
    .replace(REDACT_CODE_AFTER_KW_RE, (_, kw: string, sep: string) => `${kw}${sep || ' '}[redacted]`)
    .replace(REDACT_USE_ENTER_RE, '$1 [redacted]')
    .replace(REDACT_OTP_BEFORE_KW_RE, '[redacted]')
    .replace(REDACT_BARE_PREFIX_RE, (_, prefix?: string) => (prefix ? `${prefix}[redacted]` : 'G-[redacted]'))
    .replace(REDACT_BARE_VALID_RE, '[redacted]')
    .replace(REDACT_BARE_LEADING_RE, '$1[redacted]')
    .replace(STRIP_SPACED_OTP_RE, '[redacted]')
    .replace(/\b(?:do\s+not|don'?t|never)\s+share\b[^.\n;]{0,80}/gi, '[security warning redacted]');

  if (VALID_FOR_WITH_CODE_RE.test(out)) {
    out = out.replace(new RegExp(`(?<![₹\\d.,])${OTP_DIGITS_4_TO_9}(?!\\d)`, 'g'), '[redacted]');
  }

  return stripStoredDigitSequences(out
    // Full card numbers, then masked card/account tails ("card XX1234", "a/c ending 1234")
    .replace(/\b(?:\d{4}[\s-]?){3}(\d{4})\b/g, '****-****-****-$1')
    .replace(
      /\b(a\/c|acct\.?|account|card)\s*(?:no\.?|number|#|:|ending(?:\s+in)?|ends\s+in)?\s*[Xx*•·-]*(\d{4,16})/gi,
      (_, lbl: string, digits: string) => `${lbl} ****${digits.slice(-4)}`,
    )
    .replace(/\b[Xx*]{2,}(\d{4})\b/g, '****$1')
    // UTR / reference numbers keep only the last 4 for reconciliation
    .replace(
      /\b(upi\s*ref(?:erence)?(?:\s*(?:no\.?|id|number))?|utr(?:\s*(?:no\.?|id|number))?|rrn(?:\s*(?:no\.?|id))?|ref(?:erence)?(?:\s*(?:no\.?|id|number))?|txn\s*(?:id|no\.?)|transaction\s*(?:id|no\.?)|imps\s*ref(?:\s*no\.?)?|neft\s*ref(?:\s*no\.?)?)\s*([:#-]?)\s*([A-Za-z0-9]{8,24})/gi,
      (_, lbl: string, sep: string, token: string) => `${lbl}${sep ? ` ${sep}` : ''} ****${token.slice(-4)}`,
    )
    .replace(/\bUPI\/(\d{9,16})\b/gi, (_, digits: string) => `UPI/****${digits.slice(-4)}`)
    // Running balance in all common bank-SMS phrasings:
    // "Avl Bal Rs.25,000", "Bal: INR 1,234.56", "Balance is Rs 500", "Your balance Rs.9,999",
    // "Closing Bal- Rs.100", "A/c Bal Rs 42", "Ledger Balance: 1,00,000", "Bal Rs.25,000.00"
    .replace(
      /\b(?:avl\.?\s*bal(?:ance)?|available\s+bal(?:ance)?|clear\s+bal(?:ance)?|closing\s+bal(?:ance)?|opening\s+bal(?:ance)?|curr(?:ent)?\s+bal(?:ance)?|total\s+bal(?:ance)?|ledger\s+bal(?:ance)?|effective\s+bal(?:ance)?|your\s+bal(?:ance)?|a\/c\s+bal(?:ance)?|acct?\.?\s+bal(?:ance)?|bal(?:ance)?)\s*(?:is|:|=|-|of)?\s*(?:₹|rs\.?|inr)?\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?(?:\s(?:cr|dr)\b)?/gi,
      'Bal [redacted]',
    )
    // UPI VPAs / emails keep only a masked local part
    .replace(/\b([A-Za-z0-9._-]{2})[A-Za-z0-9._-]*@([A-Za-z]{2,}[A-Za-z0-9]*)/g, '$1***@$2')
    // Indian mobile numbers
    .replace(/(?:\+91[\s-]?)?\b[6-9]\d{4}[\s-]?\d{5}\b/g, '******$&'.slice(0, 6) + '****')).slice(0, 600);
}

export function redactNotificationTitle(title: string): string | null {
  const cleaned = redactSensitiveNotificationText(title || '').trim();
  return cleaned ? cleaned.slice(0, 120) : null;
}

export function sanitizeStoredOtpText(raw: string | null | undefined, fallback = ''): string {
  const text = (raw || '').trim();
  if (!text) return fallback;
  const cleaned = stripOtpAndSecurityClauses(
    redactSensitiveNotificationText(stripOtpAndSecurityClauses(text)),
  )
    .replace(/\[(?:redacted|security warning redacted)\]/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,:;\-|/\\]+|[\s.,:;\-|/\\]+$/g, '')
    .trim();
  const digitStripped = stripStoredDigitSequences(cleaned);
  if (!digitStripped || hasOtpLeak(digitStripped) || hasStoredDigitSequence(digitStripped)) return fallback;
  return digitStripped;
}

/**
 * A dedup/ignore reason is only a leak when it actually carries a code:
 * canonical reasons such as "Ignored OTP/verification alert" (legacy rows)
 * contain the word OTP but no digits, and flagging them made every cleanup
 * scan dirty forever as new ignored alerts recreated the same reason.
 */
export function hasDedupReasonLeak(raw: string | null | undefined): boolean {
  if (!raw) return false;
  if (hasStoredDigitSequence(raw)) return true;
  return /\d/.test(normalizeOtpDigits(raw)) && hasOtpLeak(raw);
}

export function sanitizeDedupReason(raw: string | null | undefined): string | null {
  if (!raw) return null;
  if (!hasDedupReasonLeak(raw)) return raw.trim().slice(0, 255) || null;
  return sanitizeStoredOtpText(raw, 'Deduplicated alert').slice(0, 255);
}

export interface OtpScrubReport {
  usersUpdated: number;
  notificationsUpdated: number;
  expensesUpdated: number;
  expenseCategoriesUpdated: number;
  expenseDescriptionsUpdated: number;
  incomesUpdated: number;
  budgetsUpdated: number;
  budgetCategoriesCleaned: number;
  budgetLimitsCleaned: number;
  holdingsUpdated: number;
  watchlistUpdated: number;
}

/**
 * Repeatable scrubber for legacy stored rows in notifications, expenses
 * (both category and description), incomes (source and note), budgets
 * (`custom_categories` and `category_limits`), holdings, and watchlist
 * (both `asset_name` and `asset_symbol`) so previously saved OTPs/codes/
 * "do not share" strings cannot appear in UI or CSV/JSON exports.
 */
export function scrubOtpLeaksInStore(
  db: Pick<InMemoryStore, 'notifications' | 'expenses' | 'incomes' | 'budgets'> &
    Partial<Pick<InMemoryStore, 'holdings' | 'watchlist' | 'users'>>,
): OtpScrubReport {
  let usersUpdated = 0;
  let notificationsUpdated = 0;
  let expensesUpdated = 0;
  let expenseCategoriesUpdated = 0;
  let expenseDescriptionsUpdated = 0;
  let incomesUpdated = 0;
  let budgetsUpdated = 0;
  let budgetCategoriesCleaned = 0;
  let budgetLimitsCleaned = 0;
  let holdingsUpdated = 0;
  let watchlistUpdated = 0;

  for (const u of db.users || []) {
    if (u.name && (hasOtpLeak(u.name) || hasStoredDigitSequence(u.name))) {
      u.name = sanitizeStoredOtpText(u.name, 'User').slice(0, 100) || 'User';
      usersUpdated += 1;
    }
  }

  for (const n of db.notifications) {
    let changed = false;
    // Allowlist identity only; caller-supplied app/package text is dropped.
    const canonicalPkg = canonicalAutoTrackPackage(n.package_name);
    const canonicalApp = canonicalAutoTrackApp(n.package_name, n.source_kind);
    if (n.package_name !== canonicalPkg) { n.package_name = canonicalPkg; changed = true; }
    if (n.app_name !== canonicalApp) { n.app_name = canonicalApp; changed = true; }
    // Raw notification text/title are never retained.
    if (n.raw_text !== AUTO_TRACK_RAW_PLACEHOLDER) { n.raw_text = AUTO_TRACK_RAW_PLACEHOLDER; changed = true; }
    if (n.title !== null) { n.title = null; changed = true; }
    if (n.dedup_reason && hasDedupReasonLeak(n.dedup_reason)) {
      n.dedup_reason = sanitizeDedupReason(n.dedup_reason);
      changed = true;
    }
    if (n.counterparty) {
      const safeCp = sanitizeStoredOtpText(n.counterparty, n.app_name || 'Bank Alert').slice(0, 150);
      if (safeCp !== n.counterparty) { n.counterparty = safeCp; changed = true; }
    }
    if (n.category && (hasOtpLeak(n.category) || hasStoredDigitSequence(n.category))) {
      const safeCat = hasOtpLeak(n.category)
        ? (n.tx_type === 'income' ? 'Other' : 'other')
        : sanitizeStoredOtpText(n.category, n.tx_type === 'income' ? 'Other' : 'other').slice(0, 100);
      if (safeCat !== n.category) { n.category = safeCat; changed = true; }
    }
    if (changed) notificationsUpdated += 1;
  }

  const autoSuffixRe = /(\s*\(via [^)]+\)(?:\s*\[Auto\])?)$/i;
  for (const exp of db.expenses) {
    let expChanged = false;
    if (exp.category && (hasOtpLeak(exp.category) || hasStoredDigitSequence(exp.category))) {
      exp.category = hasOtpLeak(exp.category) ? 'other' : sanitizeStoredOtpText(exp.category, 'other').slice(0, 100);
      expChanged = true;
      expenseCategoriesUpdated += 1;
    }
    const desc = exp.description || '';
    if (desc && (hasOtpLeak(desc) || hasStoredDigitSequence(desc))) {
      const suffixMatch = desc.match(autoSuffixRe);
      const suffix = suffixMatch ? suffixMatch[1] : '';
      const head = suffix ? desc.slice(0, desc.length - suffix.length) : desc;
      const bankFallback = extractKnownBankLabel(head) || 'Payment Alert';
      const safeHead = sanitizeStoredOtpText(head, bankFallback);
      const safeDesc = `${safeHead || bankFallback}${suffix}`.trim().slice(0, 250);
      if (safeDesc !== exp.description) {
        exp.description = safeDesc;
        expChanged = true;
        expenseDescriptionsUpdated += 1;
      }
    }
    if (expChanged) expensesUpdated += 1;
  }

  for (const inc of db.incomes) {
    let changed = false;
    if (inc.source && (hasOtpLeak(inc.source) || hasStoredDigitSequence(inc.source))) {
      inc.source = hasOtpLeak(inc.source) ? 'Other' : sanitizeStoredOtpText(inc.source, 'Other').slice(0, 100);
      changed = true;
    }
    if (inc.note && (hasOtpLeak(inc.note) || hasStoredDigitSequence(inc.note))) {
      inc.note = sanitizeStoredOtpText(inc.note, 'Auto-tracked payment').slice(0, 255);
      changed = true;
    }
    if (changed) incomesUpdated += 1;
  }

  for (const b of db.budgets) {
    let changed = false;
    if (Array.isArray(b.custom_categories)) {
      const nextCustom: string[] = [];
      for (const cat of b.custom_categories) {
        if (hasOtpLeak(cat) || hasStoredDigitSequence(cat)) {
          changed = true;
          budgetCategoriesCleaned += 1;
          continue;
        }
        if (hasStoredDigitSequence(cat)) {
          const cleaned = sanitizeStoredOtpText(cat, '');
          changed = true;
          budgetCategoriesCleaned += 1;
          if (cleaned && !nextCustom.includes(cleaned)) nextCustom.push(cleaned.slice(0, 100));
          continue;
        }
        nextCustom.push(cat);
      }
      if (changed) {
        b.custom_categories = nextCustom;
      }
    }

    if (b.category_limits && typeof b.category_limits === 'object') {
      const nextLimits: Record<string, number | null> = { ...b.category_limits };
      for (const [key, val] of Object.entries(b.category_limits)) {
        if (!hasOtpLeak(key) && hasStoredDigitSequence(key)) {
          const cleaned = sanitizeStoredOtpText(key, 'other').slice(0, 100) || 'other';
          delete nextLimits[key];
          if (nextLimits[cleaned] === undefined) nextLimits[cleaned] = val;
          changed = true;
          budgetLimitsCleaned += 1;
        } else if (hasOtpLeak(key) || hasStoredDigitSequence(key)) {
          if (val !== null && val !== undefined && nextLimits.other === undefined) {
            nextLimits.other = val;
          }
          delete nextLimits[key];
          changed = true;
          budgetLimitsCleaned += 1;
        }
      }
      if (changed) {
        b.category_limits = nextLimits;
      }
    }

    if (changed) {
      b.updated_at = new Date().toISOString();
      budgetsUpdated += 1;
    }
  }

  for (const h of db.holdings || []) {
    let changed = false;
    if (h.asset_symbol && (hasOtpLeak(h.asset_symbol) || hasStoredDigitSequence(h.asset_symbol))) {
      const cleanedSym = sanitizeStoredOtpText(h.asset_symbol, 'ASSET')
        .replace(/[^A-Za-z0-9._-]/g, '')
        .slice(0, 30);
      h.asset_symbol = cleanedSym && !hasOtpLeak(cleanedSym) ? cleanedSym : 'ASSET';
      changed = true;
    }
    if (h.asset_name && (hasOtpLeak(h.asset_name) || hasStoredDigitSequence(h.asset_name))) {
      const safeFallback = h.asset_symbol && !hasOtpLeak(h.asset_symbol) ? h.asset_symbol : 'Asset';
      h.asset_name = sanitizeStoredOtpText(h.asset_name, safeFallback).slice(0, 150);
      changed = true;
    }
    if (changed) holdingsUpdated += 1;
  }
  for (const w of db.watchlist || []) {
    let changed = false;
    if (w.asset_symbol && (hasOtpLeak(w.asset_symbol) || hasStoredDigitSequence(w.asset_symbol))) {
      const cleanedSym = sanitizeStoredOtpText(w.asset_symbol, '')
        .replace(/[^A-Za-z0-9._-]/g, '')
        .slice(0, 30);
      w.asset_symbol = cleanedSym && !hasOtpLeak(cleanedSym) ? cleanedSym : null;
      changed = true;
    }
    if (w.asset_name && (hasOtpLeak(w.asset_name) || hasStoredDigitSequence(w.asset_name))) {
      const safeFallback = w.asset_symbol && !hasOtpLeak(w.asset_symbol) ? w.asset_symbol : 'Asset';
      w.asset_name = sanitizeStoredOtpText(w.asset_name, safeFallback).slice(0, 100);
      changed = true;
    }
    if (changed) watchlistUpdated += 1;
  }

  return {
    usersUpdated,
    notificationsUpdated,
    expensesUpdated,
    expenseCategoriesUpdated,
    expenseDescriptionsUpdated,
    incomesUpdated,
    budgetsUpdated,
    budgetCategoriesCleaned,
    budgetLimitsCleaned,
    holdingsUpdated,
    watchlistUpdated,
  };
}

export interface ExportOtpFinding {
  table: 'users' | 'expenses' | 'incomes' | 'budgets' | 'notifications' | 'holdings' | 'watchlist';
  field: string;
  id: string;
}

/**
 * Verify exported ledger & backup fields (CSV + JSON exports) contain zero
 * remaining OTP/code/"do not share" leaks without printing sensitive data.
 */
export function scanOtpLeaksInExports(
  snap: Pick<StoreSnapshot, 'expenses' | 'incomes' | 'budgets' | 'notifications' | 'holdings' | 'watchlist'> &
    Partial<Pick<StoreSnapshot, 'users'>>,
): { clean: boolean; findings: ExportOtpFinding[] } {
  const findings: ExportOtpFinding[] = [];

  for (const u of snap.users || []) {
    if (hasOtpLeak(u.name) || hasStoredDigitSequence(u.name)) findings.push({ table: 'users', field: 'name', id: String(u.id) });
  }
  for (const exp of snap.expenses) {
    const id = String(exp.id);
    if (hasOtpLeak(exp.category) || hasStoredDigitSequence(exp.category)) findings.push({ table: 'expenses', field: 'category', id });
    if (hasOtpLeak(exp.description) || hasStoredDigitSequence(exp.description)) findings.push({ table: 'expenses', field: 'description', id });
  }
  for (const inc of snap.incomes) {
    const id = String(inc.id);
    if (hasOtpLeak(inc.source) || hasStoredDigitSequence(inc.source)) findings.push({ table: 'incomes', field: 'source', id });
    if (hasOtpLeak(inc.note) || hasStoredDigitSequence(inc.note)) findings.push({ table: 'incomes', field: 'note', id });
  }
  for (const b of snap.budgets) {
    const id = String(b.id);
    for (const cat of b.custom_categories || []) {
      if (hasOtpLeak(cat) || hasStoredDigitSequence(cat)) {
        findings.push({ table: 'budgets', field: 'custom_categories', id });
        break;
      }
    }
    for (const key of Object.keys(b.category_limits || {})) {
      if (hasOtpLeak(key) || hasStoredDigitSequence(key)) {
        findings.push({ table: 'budgets', field: 'category_limits', id });
        break;
      }
    }
  }
  for (const n of snap.notifications) {
    const id = String(n.id);
    // Any retained raw text/title is a finding: neither is stored any more.
    if (n.raw_text && n.raw_text !== AUTO_TRACK_RAW_PLACEHOLDER) {
      findings.push({ table: 'notifications', field: 'stored_raw_text', id });
    }
    if (n.title) findings.push({ table: 'notifications', field: 'title', id });
    if (hasOtpLeak(n.counterparty) || hasStoredDigitSequence(n.counterparty)) {
      findings.push({ table: 'notifications', field: 'counterparty', id });
    }
    if (hasOtpLeak(n.category) || hasStoredDigitSequence(n.category)) {
      findings.push({ table: 'notifications', field: 'category', id });
    }
    if (n.app_name !== canonicalAutoTrackApp(n.package_name, n.source_kind)) {
      findings.push({ table: 'notifications', field: 'app_name', id });
    }
    if (n.package_name !== canonicalAutoTrackPackage(n.package_name)) {
      findings.push({ table: 'notifications', field: 'package_name', id });
    }
    if (hasDedupReasonLeak(n.dedup_reason)) {
      findings.push({ table: 'notifications', field: 'dedup_reason', id });
    }
  }
  for (const h of snap.holdings) {
    const id = String(h.id);
    if (hasOtpLeak(h.asset_name) || hasStoredDigitSequence(h.asset_name)) {
      findings.push({ table: 'holdings', field: 'asset_name', id });
    }
    if (hasOtpLeak(h.asset_symbol) || hasStoredDigitSequence(h.asset_symbol)) {
      findings.push({ table: 'holdings', field: 'asset_symbol', id });
    }
  }
  for (const w of snap.watchlist) {
    const id = String(w.id);
    if (hasOtpLeak(w.asset_name) || hasStoredDigitSequence(w.asset_name)) {
      findings.push({ table: 'watchlist', field: 'asset_name', id });
    }
    if (hasOtpLeak(w.asset_symbol) || hasStoredDigitSequence(w.asset_symbol)) {
      findings.push({ table: 'watchlist', field: 'asset_symbol', id });
    }
  }

  return { clean: findings.length === 0, findings };
}

function enrichExistingTransaction(
  db: InMemoryStore,
  existingCapture: CapturedNotificationRecord,
  counterparty: string,
  appName: string,
): void {
  const newCp = sanitizeStoredOtpText(counterparty).trim();
  const oldCp = sanitizeStoredOtpText(existingCapture.counterparty || '').trim();
  if (!newCp || GENERIC_COUNTERPARTIES.has(newCp.toLowerCase())) return;
  if (oldCp && !GENERIC_COUNTERPARTIES.has(oldCp.toLowerCase()) && oldCp.length >= newCp.length) return;

  existingCapture.counterparty = newCp.slice(0, 150);
  if (existingCapture.linked_tx_id === null) return;

  if (existingCapture.tx_type === 'income') {
    const inc = db.incomes.find(
      (i) => String(i.id) === String(existingCapture.linked_tx_id) && i.user_id === existingCapture.user_id,
    );
    if (inc && (!inc.source || inc.source.startsWith('UPI via') || ['Other', 'Transfer', 'Gift'].includes(inc.source))) {
      inc.source = `UPI • ${newCp}`.slice(0, 95);
    }
  } else if (existingCapture.tx_type === 'expense') {
    const exp = db.expenses.find(
      (e) => String(e.id) === String(existingCapture.linked_tx_id) && e.user_id === existingCapture.user_id,
    );
    if (exp) {
      exp.description = `${newCp} (via ${appName}) [Auto]`.slice(0, 250);
    }
  }
}

export function processAndIngestNotification(
  db: InMemoryStore,
  userId: string,
  packageName: string,
  appName: string,
  title: string,
  rawText: string,
  nowMs = Date.now(),
  options: { dryRun?: boolean } = {},
) {
  const dryRun = options.dryRun === true;
  const wallNowMs = Date.now();
  // Accept backfilled alerts up to 90 days old; clamp future timestamps to now.
  const safeEventMs =
    Number.isFinite(nowMs) && nowMs <= wallNowMs + 5 * 60 * 1000 && nowMs >= wallNowMs - 90 * 24 * 60 * 60 * 1000
      ? Math.min(nowMs, wallNowMs)
      : wallNowMs;
  if (!dryRun) {
    // Retention: ignored alerts 7 days, everything else 90 days, max 300 rows/user.
    const ignoredCutoff = wallNowMs - 7 * 24 * 60 * 60 * 1000;
    const cutoff = wallNowMs - 90 * 24 * 60 * 60 * 1000;
    const mine = db.notifications
      .filter((n) => n.user_id === userId)
      .sort((a, b) => b.received_at.localeCompare(a.received_at) || String(b.id).localeCompare(String(a.id)));
    const dropIds = new Set<string>();
    mine.forEach((row, idx) => {
      const recMs = new Date(row.received_at).getTime();
      if (idx >= 300) dropIds.add(String(row.id));
      else if (!Number.isNaN(recMs) && recMs < cutoff) dropIds.add(String(row.id));
      else if (row.status === 'ignored' && !Number.isNaN(recMs) && recMs < ignoredCutoff) dropIds.add(String(row.id));
    });
    if (dropIds.size > 0) {
      db.notifications = db.notifications.filter(
        (n) => !(n.user_id === userId && dropIds.has(String(n.id))),
      );
    }
  }
  const parsed = parseNotificationPayload(packageName, appName, title, rawText);
  // Deny-by-default storage: raw notification text and title are used only
  // in-memory for parsing and are never persisted or returned.
  const storedPackage = canonicalAutoTrackPackage(packageName);
  const safeCategory = parsed.category ? sanitizeStoredOtpText(parsed.category, 'other').slice(0, 100) : parsed.category;
  const nowIso = new Date(safeEventMs).toISOString();

  const userNotifications = db.notifications
    .filter((n) => n.user_id === userId)
    .sort((a, b) => b.received_at.localeCompare(a.received_at) || String(b.id).localeCompare(String(a.id)));
  const recentOsCandidates = userNotifications.slice(0, 25);
  // Filter to completed/dedup records BEFORE capping so >40 ignored spam alerts
  // cannot evict 24h UTR or 5m dual-alert deduplication history.
  const recentCandidates = userNotifications
    .filter((n) => n.status === 'created' || n.status === 'deduplicated')
    .slice(0, 40);

  // 1. Exact duplicate OS re-post guard within 10 minutes
  const window10m = safeEventMs - 10 * 60 * 1000;
  for (const prev of recentOsCandidates) {
    const prevMs = new Date(prev.received_at).getTime();
    if (prev.fingerprint === parsed.fingerprint && prevMs >= window10m) {
      return {
        status: 'deduplicated',
        dry_run: dryRun,
        notification_title: 'Duplicate Notification Skipped',
        notification_body: `Already processed alert from ${parsed.app_name}.`,
        dedup_reason: 'Duplicate OS notification re-post within 10 min',
        capture_id: prev.id,
        transaction: null,
      };
    }
  }

  if (!parsed.should_record) {
    if (dryRun) {
      return {
        status: 'ignored',
        dry_run: true,
        notification_title: 'Simulation: Notification Ignored',
        notification_body: parsed.ignore_reason || 'Not a financial transaction.',
        dedup_reason: parsed.ignore_reason,
        capture_id: null,
        transaction: null,
      };
    }
    const capture: CapturedNotificationRecord = {
      id: db.nextId('notification'),
      user_id: userId,
      package_name: storedPackage,
      app_name: parsed.app_name.slice(0, 100),
      source_kind: parsed.source_kind.slice(0, 30),
      title: null,
      raw_text: AUTO_TRACK_RAW_PLACEHOLDER,
      fingerprint: parsed.fingerprint,
      utr_ref: null,
      tx_type: 'ignored',
      amount: null,
      category: null,
      counterparty: null,
      status: 'ignored',
      dedup_reason: parsed.ignore_reason,
      linked_tx_id: null,
      linked_capture_id: null,
      received_at: nowIso,
    };
    db.notifications.push(capture);
    return {
      status: 'ignored',
      dry_run: false,
      notification_title: 'Notification Ignored',
      notification_body: parsed.ignore_reason || 'Not a financial transaction.',
      dedup_reason: parsed.ignore_reason,
      capture_id: capture.id,
      transaction: null,
    };
  }

  // 2. UTR match (24h) or cross-channel dual-notification match (5m)
  const window5m = safeEventMs - 5 * 60 * 1000;
  const window24h = safeEventMs - 24 * 60 * 60 * 1000;
  let matchedPrimary: CapturedNotificationRecord | null = null;
  let dedupReason: string | null = null;

  for (const prev of recentCandidates) {
    if (prev.status !== 'created') continue;
    const prevMs = new Date(prev.received_at).getTime();

    if (parsed.utr_ref && prev.utr_ref && prev.utr_ref === parsed.utr_ref && prevMs >= window24h) {
      matchedPrimary = prev;
      dedupReason = `Matched existing UTR/Ref ${maskUtrForDisplay(parsed.utr_ref)} (${prev.app_name})`;
      break;
    }

    const sameDirAndAmount =
      prev.tx_type === parsed.tx_type &&
      prev.amount !== null &&
      Math.abs(prev.amount - parsed.amount) <= 0.01 &&
      prevMs >= window5m;

    if (sameDirAndAmount) {
      if (parsed.utr_ref && prev.utr_ref && parsed.utr_ref !== prev.utr_ref) {
        continue;
      }
      const crossChannel =
        prev.source_kind !== parsed.source_kind || prev.package_name !== storedPackage;
      if (crossChannel) {
        matchedPrimary = prev;
        dedupReason = `Merged dual notification (${prev.app_name} + ${parsed.app_name})`;
        break;
      }
    }
  }

  if (matchedPrimary) {
    if (dryRun) {
      return {
        status: 'deduplicated',
        dry_run: true,
        notification_title: 'Simulation: Dual Notification Would Merge',
        notification_body: dedupReason,
        dedup_reason: dedupReason,
        capture_id: matchedPrimary.id,
        transaction: {
          id: matchedPrimary.linked_tx_id,
          type: matchedPrimary.tx_type,
          amount: matchedPrimary.amount ?? parsed.amount,
          category: matchedPrimary.category ?? parsed.category,
        },
      };
    }
    dedupReason = dedupReason ? sanitizeStoredOtpText(dedupReason, 'Deduplicated alert').slice(0, 255) : dedupReason;
    enrichExistingTransaction(db, matchedPrimary, parsed.counterparty, parsed.app_name);
    const dedupLog: CapturedNotificationRecord = {
      id: db.nextId('notification'),
      user_id: userId,
      package_name: storedPackage,
      app_name: parsed.app_name.slice(0, 100),
      source_kind: parsed.source_kind.slice(0, 30),
      title: null,
      raw_text: AUTO_TRACK_RAW_PLACEHOLDER,
      fingerprint: parsed.fingerprint,
      utr_ref: parsed.utr_ref,
      tx_type: parsed.tx_type,
      amount: parsed.amount,
      category: safeCategory,
      counterparty: sanitizeStoredOtpText(parsed.counterparty, parsed.app_name).slice(0, 150),
      status: 'deduplicated',
      dedup_reason: dedupReason,
      linked_tx_id: matchedPrimary.linked_tx_id,
      linked_capture_id: matchedPrimary.id,
      received_at: nowIso,
    };
    db.notifications.push(dedupLog);
    return {
      status: 'deduplicated',
      dry_run: false,
      notification_title: 'Dual Notification Merged',
      notification_body: dedupReason,
      dedup_reason: dedupReason,
      capture_id: dedupLog.id,
      transaction: {
        id: matchedPrimary.linked_tx_id,
        type: matchedPrimary.tx_type,
        amount: matchedPrimary.amount ?? parsed.amount,
        category: matchedPrimary.category ?? parsed.category,
      },
    };
  }

  // 3. Create Income or Expense record (or preview in dryRun mode)
  const amt = parsed.amount;
  const amtLabel =
    Math.abs(amt - Math.round(amt)) < 0.01
      ? `₹${Math.round(amt).toLocaleString('en-IN')}`
      : `₹${amt.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const cp = sanitizeStoredOtpText(parsed.counterparty, parsed.app_name) || parsed.app_name;

  if (dryRun) {
    return {
      status: 'simulated',
      dry_run: true,
      notification_title: `Simulation: Would Add ${parsed.tx_type === 'income' ? 'Income' : 'Expense'}`,
      notification_body: `Parsed ${parsed.tx_type} (${parsed.category} — ${cp} via ${parsed.app_name}). Nothing was added to your real ledger.`,
      dedup_reason: null,
      capture_id: null,
      transaction: {
        id: null,
        type: parsed.tx_type,
        amount: amt,
        category: parsed.category,
        description: parsed.tx_type === 'income' ? parsed.category : `${cp} (via ${parsed.app_name}) [Simulated]`,
        date: nowIso,
      },
    };
  }

  let createdTxId: number | string;
  let notifTitle: string;
  let notifBody: string;
  let txDescription: string;

  if (parsed.tx_type === 'income') {
    const existingCount = db.incomes.filter((i) => i.user_id === userId).length;
    if (existingCount >= 20_000) {
      return {
        status: 'ignored',
        dry_run: dryRun,
        notification_title: 'Auto-Track Limit Reached',
        notification_body: 'Income record limit reached for this account.',
        dedup_reason: 'Account income quota reached',
        capture_id: null,
        transaction: null,
      };
    }
    const rec = {
      id: db.nextId('income'),
      user_id: userId,
      amount: amt,
      source: (safeCategory || 'Other').slice(0, 100),
      note: `Auto-tracked via ${parsed.app_name}`.slice(0, 255),
      created_at: nowIso,
    };
    db.incomes.push(rec);
    createdTxId = rec.id;
    txDescription = rec.source;
    notifTitle = `Income ${amtLabel} Auto-Added`;
    notifBody = `${amtLabel} received (${cp} via ${parsed.app_name}) added to Kuberix.`;
  } else {
    const existingCount = db.expenses.filter((e) => e.user_id === userId).length;
    if (existingCount >= 20_000) {
      return {
        status: 'ignored',
        dry_run: dryRun,
        notification_title: 'Auto-Track Limit Reached',
        notification_body: 'Expense record limit reached for this account.',
        dedup_reason: 'Account expense quota reached',
        capture_id: null,
        transaction: null,
      };
    }
    const desc = `${cp} (via ${parsed.app_name}) [Auto]`.slice(0, 250);
    const rec = {
      id: db.nextId('expense'),
      user_id: userId,
      amount: amt,
      category: (safeCategory || 'other').slice(0, 100),
      description: desc,
      created_at: nowIso,
    };
    db.expenses.push(rec);
    createdTxId = rec.id;
    txDescription = desc;
    notifTitle = `Expense ${amtLabel} Auto-Added`;
    notifBody = `${amtLabel} (${parsed.category[0].toUpperCase() + parsed.category.slice(1)} — ${cp}) added to Kuberix.`;
  }

  const capture: CapturedNotificationRecord = {
    id: db.nextId('notification'),
    user_id: userId,
    package_name: storedPackage,
    app_name: parsed.app_name.slice(0, 100),
    source_kind: parsed.source_kind.slice(0, 30),
    title: null,
    raw_text: AUTO_TRACK_RAW_PLACEHOLDER,
    fingerprint: parsed.fingerprint,
    utr_ref: parsed.utr_ref,
    tx_type: parsed.tx_type,
    amount: amt,
    category: safeCategory,
    counterparty: cp.slice(0, 150),
    status: 'created',
    dedup_reason: null,
    linked_tx_id: createdTxId,
    linked_capture_id: null,
    received_at: nowIso,
  };
  db.notifications.push(capture);

  return {
    status: 'created',
    dry_run: false,
    notification_title: notifTitle,
    notification_body: notifBody,
    dedup_reason: null,
    capture_id: capture.id,
    transaction: {
      id: createdTxId,
      type: parsed.tx_type,
      amount: amt,
      category: parsed.category,
      description: txDescription,
      date: nowIso,
    },
  };
}
