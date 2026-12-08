import base64
import csv
import io
import json
import logging
import os
import re
import urllib.error
import urllib.request
from datetime import datetime
from typing import Any, Optional

from dotenv import load_dotenv

load_dotenv()
logger = logging.getLogger(__name__)

VALID_EXPENSE_CATEGORIES = (
    "food",
    "bills",
    "travel",
    "shopping",
    "entertainment",
    "health",
    "education",
    "other",
)

VALID_INCOME_SOURCES = (
    "Salary",
    "Freelance",
    "Investment",
    "Rental",
    "Gift",
    "Other",
)

MULTIMODAL_MODELS = [
    "gemini-3.5-flash-lite",
    "gemini-3-flash-preview",
    "gemini-flash-lite-latest",
]


def _get_api_key() -> str:
    return os.getenv("GEMINI_API_KEY", "").strip()


def split_data_url(data_url: str) -> tuple[str, str]:
    """Split a base64 data URL into (mime_type, raw_base64)."""
    match = re.match(r"^data:([^;]+);base64,([A-Za-z0-9+/=\s]+)$", data_url.strip())
    if not match:
        raise ValueError("Invalid base64 data URL format")
    mime_type = match.group(1).strip().lower()
    b64_data = re.sub(r"\s+", "", match.group(2))
    return mime_type, b64_data


def _parse_json_response(raw_text: str) -> Any:
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    return json.loads(cleaned)


def _call_gemini_multimodal(prompt: str, mime_type: str, b64_data: str, max_tokens: int = 2048) -> Any:
    """Invoke Gemini multimodal API with inline image or PDF data and return parsed JSON."""
    api_key = _get_api_key()
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured")

    payload = {
        "contents": [
            {
                "role": "user",
                "parts": [
                    {"text": prompt},
                    {"inlineData": {"mimeType": mime_type, "data": b64_data}},
                ],
            }
        ],
        "generationConfig": {
            "temperature": 0.1,
            "maxOutputTokens": max_tokens,
            "responseMimeType": "application/json",
        },
    }

    last_error: Optional[str] = None
    for model_name in MULTIMODAL_MODELS:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
        try:
            req = urllib.request.Request(
                url,
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=25) as response:
                if response.status == 200:
                    body = json.loads(response.read().decode("utf-8"))
                    candidates = body.get("candidates", [])
                    if candidates and "content" in candidates[0]:
                        parts = candidates[0]["content"].get("parts", [])
                        if parts and "text" in parts[0]:
                            return _parse_json_response(parts[0]["text"])
        except urllib.error.HTTPError as http_err:
            last_error = f"HTTP {http_err.code}: {http_err.reason}"
            logger.warning("Gemini multimodal error on %s: %s", model_name, last_error)
            if http_err.code in (400, 401, 403):
                break
        except Exception as exc:
            last_error = str(exc)
            logger.warning("Gemini multimodal failed on %s: %s", model_name, last_error)

    raise RuntimeError(last_error or "Gemini extraction failed")


def normalize_category(raw: Optional[str], tx_type: str) -> str:
    val = (raw or "").strip()
    if tx_type == "income":
        for src in VALID_INCOME_SOURCES:
            if src.lower() == val.lower():
                return src
        return categorize_narration(val, "income")
    lower = val.lower()
    if lower in VALID_EXPENSE_CATEGORIES:
        return lower
    return categorize_narration(val, "expense")


def categorize_narration(text: str, tx_type: str) -> str:
    """Rule-based Indian merchant & bank narration categorizer."""
    lower = (text or "").lower()
    if tx_type == "income":
        if any(k in lower for k in ("salary", "payroll", "wages", "stipend")):
            return "Salary"
        if any(k in lower for k in ("dividend", "interest", "int.pd", "mf ", "mutual fund", "zerodha", "groww")):
            return "Investment"
        if any(k in lower for k in ("rent", "rental", "lease")):
            return "Rental"
        if any(k in lower for k in ("bonus", "gift", "cashback", "refund")):
            return "Gift"
        if any(k in lower for k in ("freelance", "consult", "upwork", "fiverr", "invoice")):
            return "Freelance"
        return "Other"

    if any(k in lower for k in ("swiggy", "zomato", "food", "grocery", "groceries", "bigbasket", "blinkit", "zepto", "instamart", "cafe", "coffee", "starbucks", "restaurant", "dining", "dmart", "bakery", "tea")):
        return "food"
    if any(k in lower for k in ("electricity", "bescom", "tata power", "water", "gas", "bill", "airtel", "jio", "vi ", "broadband", "fiber", "act ", "wifi", "recharge", "rent", "maintenance", "emi", "loan", "insurance")):
        return "bills"
    if any(k in lower for k in ("uber", "ola", "rapido", "metro", "irctc", "flight", "indigo", "air india", "petrol", "diesel", "hpcl", "bpcl", "iocl", "shell", "fuel", "fastag", "toll", "train", "bus")):
        return "travel"
    if any(k in lower for k in ("amazon", "flipkart", "myntra", "ajio", "nykaa", "meesho", "mall", "store", "shopping", "decathlon", "croma", "reliance digital", "apple")):
        return "shopping"
    if any(k in lower for k in ("netflix", "spotify", "prime", "hotstar", "bookmyshow", "pvr", "inox", "movie", "cinema", "steam", "playstation", "gaming")):
        return "entertainment"
    if any(k in lower for k in ("apollo", "pharmeasy", "1mg", "netmeds", "hospital", "clinic", "pharmacy", "medical", "doctor", "lab", "diagnostic", "gym", "cult")):
        return "health"
    if any(k in lower for k in ("udemy", "coursera", "school", "college", "tuition", "fees", "book", "stationery", "exam", "byju", "unacademy")):
        return "education"
    return "other"


def _parse_amount(raw: Any) -> Optional[float]:
    if raw is None:
        return None
    if isinstance(raw, (int, float)):
        val = float(raw)
        return round(val, 2) if val > 0 else None
    text = str(raw).strip()
    if not text:
        return None
    cleaned = re.sub(r"[₹$,\s]|rs\.?|inr", "", text, flags=re.IGNORECASE)
    # Handle trailing Cr/Dr markers
    cleaned = re.sub(r"(cr|dr)$", "", cleaned, flags=re.IGNORECASE).strip()
    try:
        val = abs(float(cleaned))
        return round(val, 2) if val > 0 else None
    except ValueError:
        return None


def normalize_date_str(raw: Optional[str]) -> Optional[str]:
    """Normalize common date strings (DD/MM/YYYY, DD-MM-YYYY, YYYY-MM-DD, etc.) to YYYY-MM-DD."""
    if not raw:
        return None
    text = str(raw).strip().split("T")[0].split(" ")[0]
    if not text:
        return None
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d/%m/%y", "%d-%m-%y", "%d-%b-%Y", "%d-%b-%y", "%m/%d/%Y"):
        try:
            return datetime.strptime(text, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def extract_upi_or_receipt(image_data: str) -> dict[str, Any]:
    """Use Gemini Vision to extract structured transaction data from a UPI screenshot or receipt."""
    mime_type, b64_data = split_data_url(image_data)
    if not mime_type.startswith("image/"):
        raise ValueError("Uploaded file must be an image")

    prompt = (
        "You are a financial OCR engine for an Indian personal finance app (Kuberix). "
        "Analyze this UPI payment screenshot (Google Pay, PhonePe, Paytm, BHIM, bank transfer) or paper/digital receipt. "
        "Return a single JSON object with these exact keys:\n"
        "- amount: number (positive amount in INR; 0 if unreadable)\n"
        "- type: 'expense' or 'income' (use 'income' only if money was clearly received/credited; otherwise 'expense')\n"
        "- merchant: string (payee or merchant name, e.g. 'Swiggy', 'BigBasket', 'Amit Verma')\n"
        "- category: for expense pick one of ['food','bills','travel','shopping','entertainment','health','education','other']; "
        "for income pick one of ['Salary','Freelance','Investment','Rental','Gift','Other']\n"
        "- description: short clean description (max 80 chars, e.g. 'UPI to Swiggy' or 'Grocery bill at DMart')\n"
        "- payment_app: string (e.g. 'Google Pay', 'PhonePe', 'Paytm', 'UPI', 'Receipt', or '')\n"
        "- transaction_date: 'YYYY-MM-DD' string if visible, else null\n"
        "- confidence: 'high', 'medium', or 'low'\n"
        "- warning: string or null (set a helpful note if the screenshot is blurry or missing an amount)\n"
    )

    raw = _call_gemini_multimodal(prompt, mime_type, b64_data, max_tokens=512)
    if isinstance(raw, list) and raw:
        raw = raw[0]
    if not isinstance(raw, dict):
        raise RuntimeError("Unexpected response format from AI scanner")

    tx_type = "income" if str(raw.get("type", "")).lower() == "income" else "expense"
    amount = _parse_amount(raw.get("amount")) or 0.0
    merchant = str(raw.get("merchant") or "").strip()[:100]
    description = str(raw.get("description") or "").strip()[:200]
    if not description:
        description = f"UPI: {merchant}" if merchant else "Scanned receipt"

    category = normalize_category(raw.get("category") or f"{merchant} {description}", tx_type)
    confidence = str(raw.get("confidence") or "medium").lower()
    if confidence not in ("high", "medium", "low"):
        confidence = "medium"

    warning = raw.get("warning")
    if amount <= 0 and not warning:
        warning = "Could not clearly read the amount. Please enter or verify it before saving."

    return {
        "amount": amount,
        "type": tx_type,
        "merchant": merchant or "Unknown",
        "category": category,
        "description": description,
        "payment_app": str(raw.get("payment_app") or "").strip()[:40],
        "transaction_date": normalize_date_str(raw.get("transaction_date")),
        "confidence": confidence,
        "warning": str(warning) if warning else None,
    }


def _find_header_index(rows: list[list[str]]) -> tuple[int, dict[str, int]]:
    """Locate the transaction table header row inside a CSV bank statement."""
    for idx, row in enumerate(rows[:40]):
        cols = [c.strip().lower() for c in row]
        if len(cols) < 2:
            continue
        col_map: dict[str, int] = {}
        for i, col in enumerate(cols):
            if not col:
                continue
            if "date" in col and "value" not in col and "date" not in col_map:
                col_map["date"] = i
            elif "value" in col and "date" in col and "date" not in col_map:
                col_map["date"] = i
            elif any(k in col for k in ("narration", "description", "particulars", "remark", "details")) and "description" not in col_map:
                col_map["description"] = i
            elif col in ("category/source", "category", "source", "title") and "category" not in col_map:
                col_map["category"] = i
            elif col == "type" and "type" not in col_map:
                col_map["type"] = i
            elif any(k in col for k in ("debit", "withdrawal", "dr amt", "paid out")) and "debit" not in col_map:
                col_map["debit"] = i
            elif any(k in col for k in ("credit", "deposit", "cr amt", "paid in")) and "credit" not in col_map:
                col_map["credit"] = i
            elif "amount" in col and "amount" not in col_map:
                col_map["amount"] = i
            elif col in ("dr/cr", "cr/dr", "drcr") and "drcr" not in col_map:
                col_map["drcr"] = i

        has_desc = "description" in col_map or "category" in col_map
        has_money = "amount" in col_map or ("debit" in col_map or "credit" in col_map)
        if has_desc and has_money:
            return idx, col_map
    return -1, {}


def parse_csv_statement_text(text: str) -> list[dict[str, Any]]:
    """Parse CSV/TSV bank statement text deterministically across common Indian/global formats."""
    sample = "\n".join(text.splitlines()[:15])
    delimiter = "\t" if sample.count("\t") > sample.count(",") else ","
    reader = csv.reader(io.StringIO(text), delimiter=delimiter)
    rows = [row for row in reader if any(cell.strip() for cell in row)]
    if not rows:
        return []

    header_idx, col_map = _find_header_index(rows)
    if header_idx < 0:
        return []

    parsed: list[dict[str, Any]] = []
    for row in rows[header_idx + 1 :]:
        if len(row) < 2:
            continue
        desc_raw = row[col_map["description"]].strip() if "description" in col_map and col_map["description"] < len(row) else ""
        cat_raw = row[col_map["category"]].strip() if "category" in col_map and col_map["category"] < len(row) else ""
        date_raw = row[col_map["date"]].strip() if "date" in col_map and col_map["date"] < len(row) else ""

        description = desc_raw or cat_raw
        if not description:
            continue
        lower_desc = description.lower()
        if any(skip in lower_desc for skip in ("opening balance", "closing balance", "statement summary", "total debit", "total credit")):
            continue

        tx_type: Optional[str] = None
        amount: Optional[float] = None

        if "debit" in col_map or "credit" in col_map:
            debit_val = _parse_amount(row[col_map["debit"]]) if "debit" in col_map and col_map["debit"] < len(row) else None
            credit_val = _parse_amount(row[col_map["credit"]]) if "credit" in col_map and col_map["credit"] < len(row) else None
            if credit_val and not debit_val:
                tx_type = "income"
                amount = credit_val
            elif debit_val:
                tx_type = "expense"
                amount = debit_val
        elif "amount" in col_map and col_map["amount"] < len(row):
            raw_amt = row[col_map["amount"]].strip()
            amount = _parse_amount(raw_amt)
            type_hint = ""
            if "type" in col_map and col_map["type"] < len(row):
                type_hint = row[col_map["type"]].strip().lower()
            elif "drcr" in col_map and col_map["drcr"] < len(row):
                type_hint = row[col_map["drcr"]].strip().lower()

            if type_hint in ("income", "credit", "cr") or raw_amt.lower().endswith("cr"):
                tx_type = "income"
            elif type_hint in ("expense", "debit", "dr") or raw_amt.startswith("-") or raw_amt.lower().endswith("dr"):
                tx_type = "expense"
            elif raw_amt.startswith("+"):
                tx_type = "income"
            else:
                tx_type = "expense"

        if not amount or not tx_type:
            continue

        category = normalize_category(cat_raw or description, tx_type)
        parsed.append(
            {
                "type": tx_type,
                "amount": amount,
                "category": category,
                "description": description[:200],
                "date": normalize_date_str(date_raw),
            }
        )
        if len(parsed) >= 150:
            break

    return parsed


def parse_bank_statement(file_name: str, file_data: str) -> dict[str, Any]:
    """Parse CSV, TXT, or PDF bank statement into reviewable transactions."""
    mime_type, b64_data = split_data_url(file_data)
    ext = os.path.splitext(file_name or "")[1].lower()

    if ext in (".csv", ".txt") or mime_type in ("text/csv", "text/plain", "application/vnd.ms-excel"):
        raw_bytes = base64.b64decode(b64_data)
        try:
            text = raw_bytes.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = raw_bytes.decode("latin-1", errors="replace")

        items = parse_csv_statement_text(text)
        source = "csv_parser"
        if not items and _get_api_key():
            # Fall back to Gemini for non-standard text statements
            prompt = (
                "Extract bank statement transactions from this text. Return a JSON array of objects, each with:\n"
                "- date: 'YYYY-MM-DD' or null\n"
                "- type: 'income' (credit/deposit) or 'expense' (debit/withdrawal)\n"
                "- amount: positive number\n"
                "- category: for expense one of ['food','bills','travel','shopping','entertainment','health','education','other']; "
                "for income one of ['Salary','Freelance','Investment','Rental','Gift','Other']\n"
                "- description: concise merchant/narration (max 120 chars)\n"
                "Ignore opening/closing balance lines."
            )
            b64_txt = base64.b64encode(text[:60000].encode("utf-8")).decode("ascii")
            ai_items = _call_gemini_multimodal(prompt, "text/plain", b64_txt, max_tokens=4096)
            items = _normalize_ai_statement_items(ai_items)
            source = "gemini_statement"
    elif ext == ".pdf" or mime_type == "application/pdf":
        prompt = (
            "Extract all debit and credit transactions from this bank statement PDF. "
            "Return a JSON array of objects (up to 100 transactions), each with exact keys:\n"
            "- date: 'YYYY-MM-DD' or null\n"
            "- type: 'income' (deposits/credits) or 'expense' (withdrawals/debits)\n"
            "- amount: positive number\n"
            "- category: for expense one of ['food','bills','travel','shopping','entertainment','health','education','other']; "
            "for income one of ['Salary','Freelance','Investment','Rental','Gift','Other']\n"
            "- description: concise merchant or narration string (max 120 chars)\n"
            "Skip summary rows, opening/closing balances, and headers."
        )
        ai_items = _call_gemini_multimodal(prompt, "application/pdf", b64_data, max_tokens=4096)
        items = _normalize_ai_statement_items(ai_items)
        source = "gemini_pdf"
    else:
        raise ValueError("Unsupported file type. Please upload a .csv, .txt, or .pdf bank statement.")

    total_income = round(sum(t["amount"] for t in items if t["type"] == "income"), 2)
    total_expenses = round(sum(t["amount"] for t in items if t["type"] == "expense"), 2)

    return {
        "file_name": file_name,
        "parser_source": source,
        "total_found": len(items),
        "total_income": total_income,
        "total_expenses": total_expenses,
        "transactions": items,
    }


def _normalize_ai_statement_items(raw: Any) -> list[dict[str, Any]]:
    if isinstance(raw, dict) and isinstance(raw.get("transactions"), list):
        raw = raw["transactions"]
    if not isinstance(raw, list):
        return []

    normalized: list[dict[str, Any]] = []
    for entry in raw:
        if not isinstance(entry, dict):
            continue
        tx_type = "income" if str(entry.get("type", "")).lower() == "income" else "expense"
        amount = _parse_amount(entry.get("amount"))
        if not amount:
            continue
        description = str(entry.get("description") or "").strip()[:200] or "Bank transaction"
        category = normalize_category(entry.get("category") or description, tx_type)
        normalized.append(
            {
                "type": tx_type,
                "amount": amount,
                "category": category,
                "description": description,
                "date": normalize_date_str(entry.get("date")),
            }
        )
        if len(normalized) >= 150:
            break
    return normalized
