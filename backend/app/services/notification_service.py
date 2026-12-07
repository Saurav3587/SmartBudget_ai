import hashlib
import re
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy.orm import Session

from ..models import CapturedNotification, Expense, Income
from .import_service import categorize_narration

UPI_APP_PACKAGES = {
    "com.phonepe.app": "PhonePe",
    "com.google.android.apps.nbu.paisa.user": "Google Pay",
    "net.one97.paytm": "Paytm",
    "in.org.npci.upiapp": "BHIM UPI",
    "in.amazon.mShop.android.shopping": "Amazon Pay",
    "com.dreamplug.androidapp": "CRED",
    "money.super.payments": "super.money",
    "com.whatsapp": "WhatsApp Pay",
    "com.slice": "slice",
    "com.freecharge.android": "Freecharge",
    "com.mobikwik_new": "MobiKwik",
    "com.myairtelapp": "Airtel Thanks",
    "com.jio.myjio": "JioPay",
}

SMS_APP_PACKAGES = {
    "com.google.android.apps.messaging": "Messages",
    "com.samsung.android.messaging": "Samsung Messages",
    "com.android.mms": "Messages",
    "com.oneplus.mms": "Messages",
    "com.miui.mms": "Messages",
    "com.truecaller": "Truecaller",
    "com.microsoft.android.smsorganizer": "SMS Organizer",
}

BANK_APP_PACKAGES = {
    "com.snapwork.hdfc": "HDFC Bank",
    "com.hdfc.payzapp": "PayZapp",
    "com.csam.icici.bank.imobile": "iMobile Pay",
    "com.sbi.lotusintouch": "YONO SBI",
    "com.sbi.SBIFreedomPlus": "YONO Lite SBI",
    "com.axis.mobile": "Axis Mobile",
    "com.msf.kbank.mobile": "Kotak Mahindra Bank",
    "com.kotak811mobilebankingapp": "Kotak 811",
    "com.bankofbaroda.mconnect": "bob World",
    "com.infrasofttech.CentralBank": "Cent Mobile",
    "com.canarabank.mobility": "Canara ai1",
    "com.Version1": "PNB ONE",
    "com.fss.indus": "IndusMobile",
    "com.idfcfirstbank.optimus": "IDFC FIRST Bank",
    "com.fedmobile": "FedMobile",
    "money.jupiter": "Jupiter",
    "com.epifi.paisa": "Fi Money",
    "com.yesbank": "IRIS by YES BANK",
    "com.infrasoft.uboi": "Vyom Union Bank",
}

BANK_KEYWORDS = (
    "hdfc", "icici", "sbi", "axis", "kotak", "baroda", "pnb", "canara",
    "indusind", "idfc", "federal", "yes bank", "union bank", "imobile",
    "yono", "jupiter", "bank", "payzapp",
)

UPI_KEYWORDS = ("phonepe", "gpay", "google pay", "paytm", "bhim", "cred", "upi", "amazon pay")

STRONG_INCOME_PHRASES = (
    "sent you",
    "paid you",
    "has sent you",
    "money received",
    "received from",
    "credited to",
    "credited with",
    "credited by",
    "is credited",
    "has been credited",
    "was credited",
    "deposited in",
    "deposited to",
    "refund of",
    "refunded",
    "cashback received",
    "cashback credited",
)

STRONG_EXPENSE_PHRASES = (
    "debited from",
    "debited by",
    "debited with",
    "debited for",
    "is debited",
    "has been debited",
    "was debited",
    "you paid",
    "paid to",
    "sent to",
    "payment of",
    "paid via",
    "spent on",
    "spent at",
    "withdrawn",
    "transferred to",
    "auto-debited",
    "autodebited",
    "mandate executed",
    "purchase of",
)

IGNORE_ONLY_NOISE_PHRASES = (
    "otp",
    "one time password",
    "one-time password",
    "verification code",
    "do not share",
    "has requested",
    "requested money",
    "collect request",
    "payment request",
    "accept request",
    "decline request",
    "approve request",
    "due date",
    "bill is due",
    "payment due",
    "reminder to pay",
    "scratch card",
    "cashback offer",
    "win up to",
    "win upto",
    "pre-approved",
    "apply now",
    "increase limit",
    "transaction failed",
    "payment failed",
    "has failed",
    "declined",
    "unsuccessful",
)

BALANCE_CLAUSE_RE = re.compile(
    r"\b(?:avl\.?\s*bal(?:ance)?|available\s+bal(?:ance)?|clear\s+bal(?:ance)?|closing\s+bal(?:ance)?|curr(?:ent)?\s+bal(?:ance)?|total\s+bal(?:ance)?|bal(?:ance)?\s*(?:is|:))\b",
    re.IGNORECASE,
)

AMOUNT_PATTERNS = (
    re.compile(r"(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)", re.IGNORECASE),
    re.compile(r"\b([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:₹|rs\.?|inr)\b", re.IGNORECASE),
)

UTR_PATTERNS = (
    re.compile(r"(?:upi\s*ref(?:\s*no\.?|\s*id)?|utr(?:\s*no\.?)?|rrn|ref(?:erence)?\s*(?:no\.?|id)|txn\s*id)\s*[:#\-]?\s*([A-Za-z0-9]{8,24})", re.IGNORECASE),
    re.compile(r"\bUPI/(\d{9,16})\b", re.IGNORECASE),
)

GENERIC_COUNTERPARTIES = {"", "upi", "bank", "transfer", "upi transfer", "merchant", "unknown", "payment", "credit", "debit"}


def classify_source(package_name: str, app_name: str, title: str, text: str) -> tuple[str, str]:
    pkg = (package_name or "").strip()
    pkg_lower = pkg.lower()
    app_clean = (app_name or "").strip()

    if pkg in UPI_APP_PACKAGES:
        return "upi_app", app_clean or UPI_APP_PACKAGES[pkg]
    if pkg in SMS_APP_PACKAGES:
        return "sms", app_clean or SMS_APP_PACKAGES[pkg]
    if pkg in BANK_APP_PACKAGES:
        return "bank_app", app_clean or BANK_APP_PACKAGES[pkg]

    hint = f"{pkg_lower} {app_clean.lower()}".strip()
    if any(k in hint for k in ("sms", "messaging", "mms", "truecaller", "messages")):
        return "sms", app_clean or "SMS"
    if any(k in hint for k in UPI_KEYWORDS):
        return "upi_app", app_clean or "UPI App"
    if any(k in hint for k in BANK_KEYWORDS):
        return "bank_app", app_clean or "Bank App"

    combined = f"{title} {text}".lower()
    if any(k in combined for k in ("a/c", "acct", "account", "avl bal", "imps", "neft")):
        return "bank_app", app_clean or "Bank Alert"
    return "other", app_clean or (pkg.split(".")[-1].title() if pkg else "Notification")


def compute_fingerprint(package_name: str, title: str, raw_text: str) -> str:
    norm_pkg = re.sub(r"\s+", " ", (package_name or "").strip().lower())
    norm_title = re.sub(r"\s+", " ", (title or "").strip().lower())
    norm_text = re.sub(r"\s+", " ", (raw_text or "").strip().lower())
    payload = f"{norm_pkg}|{norm_title}|{norm_text}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def extract_amount(full_text: str) -> Optional[float]:
    if not full_text:
        return None
    # Strip trailing balance clause first so "credited INR 500 ... Avl Bal INR 25000" extracts 500
    primary_clause = BALANCE_CLAUSE_RE.split(full_text, maxsplit=1)[0]
    for candidate_text in (primary_clause, full_text):
        for pat in AMOUNT_PATTERNS:
            for match in pat.finditer(candidate_text):
                raw_num = match.group(1).replace(",", "")
                try:
                    val = round(float(raw_num), 2)
                except ValueError:
                    continue
                if 0 < val <= 100_000_000:
                    return val
    return None


def extract_utr(full_text: str) -> Optional[str]:
    if not full_text:
        return None
    for pat in UTR_PATTERNS:
        m = pat.search(full_text)
        if m:
            token = m.group(1).strip()
            if len(token) >= 8 and any(ch.isdigit() for ch in token):
                return token[:64]
    return None


def detect_tx_type(full_text: str) -> Optional[str]:
    lowered = f" {full_text.lower()} "

    # Check exact multi-word phrases before trailing Avl Bal noise
    primary_lowered = BALANCE_CLAUSE_RE.split(lowered, maxsplit=1)[0]

    for phrase in STRONG_INCOME_PHRASES:
        if phrase in primary_lowered:
            return "income"

    for phrase in STRONG_EXPENSE_PHRASES:
        if phrase in primary_lowered:
            return "expense"

    if re.search(r"\b(?:credited|received|deposited|refund|cr)\b", primary_lowered):
        return "income"
    if re.search(r"\b(?:debited|paid|spent|withdrawn|sent|dr)\b", primary_lowered):
        return "expense"
    return None


def _clean_entity(raw: str) -> str:
    cleaned = re.sub(r"\s+", " ", raw or "").strip(" .,:;-|/\\()[]{}")
    cleaned = re.sub(r"\b(?:on|via|using|through|from|ref|utr|upi|avl|bal|a/c|acct|date)\b.*$", "", cleaned, flags=re.IGNORECASE).strip(" .,:;-")
    if "@" in cleaned:
        cleaned = cleaned.split("@", 1)[0].replace(".", " ").replace("_", " ").strip()
    if cleaned.isdigit() or len(cleaned) < 2:
        return ""
    return cleaned[:100]


def extract_counterparty(title: str, raw_text: str, tx_type: str) -> str:
    combined = f"{title}. {raw_text}" if title and title.lower() not in raw_text.lower() else raw_text
    primary = BALANCE_CLAUSE_RE.split(combined, maxsplit=1)[0]

    if tx_type == "income":
        patterns = (
            re.compile(r"^([A-Za-z][A-Za-z0-9 .&_-]{1,50}?)\s+(?:has\s+)?(?:sent|paid)\s+you\b", re.IGNORECASE),
            re.compile(r"\breceived\s+(?:₹|rs\.?|inr)?\s*[0-9,]+(?:\.[0-9]{1,2})?\s+from\s+([A-Za-z][A-Za-z0-9 .&@_-]{1,60})", re.IGNORECASE),
            re.compile(r"\bfrom\s+([A-Za-z][A-Za-z0-9 .&@_-]{1,60})", re.IGNORECASE),
            re.compile(r"\bby\s+([A-Za-z][A-Za-z0-9 .&@_-]{1,60})", re.IGNORECASE),
            re.compile(r"\bUPI/\d+/([A-Za-z][A-Za-z0-9 .&_-]{2,50})", re.IGNORECASE),
        )
    else:
        patterns = (
            re.compile(r"\bpaid\s+(?:₹|rs\.?|inr)?\s*[0-9,]+(?:\.[0-9]{1,2})?\s+to\s+([A-Za-z][A-Za-z0-9 .&@_-]{1,60})", re.IGNORECASE),
            re.compile(r"\bsent\s+(?:₹|rs\.?|inr)?\s*[0-9,]+(?:\.[0-9]{1,2})?\s+to\s+([A-Za-z][A-Za-z0-9 .&@_-]{1,60})", re.IGNORECASE),
            re.compile(r"\bto\s+([A-Za-z][A-Za-z0-9 .&@_-]{1,60})", re.IGNORECASE),
            re.compile(r"\bat\s+([A-Za-z][A-Za-z0-9 .&_-]{1,60})", re.IGNORECASE),
            re.compile(r"\bUPI/\d+/([A-Za-z][A-Za-z0-9 .&_-]{2,50})", re.IGNORECASE),
        )

    for pat in patterns:
        m = pat.search(primary)
        if m:
            candidate = _clean_entity(m.group(1))
            if candidate and candidate.lower() not in GENERIC_COUNTERPARTIES:
                return candidate

    # Try slash-separated Info: UPI/P2M/123456/SWIGGY
    slash_match = re.search(r"\bUPI(?:/[A-Z0-9]+){1,3}/([A-Za-z][A-Za-z0-9 .&_-]{2,45})", primary, re.IGNORECASE)
    if slash_match:
        candidate = _clean_entity(slash_match.group(1))
        if candidate and candidate.lower() not in GENERIC_COUNTERPARTIES:
            return candidate

    return ""


def parse_notification_payload(
    package_name: str,
    app_name: str,
    title: str,
    raw_text: str,
) -> dict:
    source_kind, resolved_app = classify_source(package_name, app_name, title, raw_text)
    full_text = f"{title} — {raw_text}".strip(" —") if title else raw_text.strip()
    lowered = full_text.lower()

    fingerprint = compute_fingerprint(package_name, title, raw_text)
    utr_ref = extract_utr(full_text)

    for noise in IGNORE_ONLY_NOISE_PHRASES:
        if noise in lowered:
            return {
                "should_record": False,
                "ignore_reason": f"Ignored non-completed/noise alert ({noise})",
                "source_kind": source_kind,
                "app_name": resolved_app,
                "fingerprint": fingerprint,
                "utr_ref": utr_ref,
                "tx_type": "ignored",
                "amount": None,
                "category": None,
                "counterparty": None,
            }

    amount = extract_amount(full_text)
    if amount is None or amount <= 0:
        return {
            "should_record": False,
            "ignore_reason": "No valid transaction amount found",
            "source_kind": source_kind,
            "app_name": resolved_app,
            "fingerprint": fingerprint,
            "utr_ref": utr_ref,
            "tx_type": "ignored",
            "amount": None,
            "category": None,
            "counterparty": None,
        }

    tx_type = detect_tx_type(full_text)
    if tx_type not in ("income", "expense"):
        return {
            "should_record": False,
            "ignore_reason": "Could not determine debit or credit direction",
            "source_kind": source_kind,
            "app_name": resolved_app,
            "fingerprint": fingerprint,
            "utr_ref": utr_ref,
            "tx_type": "ignored",
            "amount": amount,
            "category": None,
            "counterparty": None,
        }

    counterparty = extract_counterparty(title, raw_text, tx_type)
    cat_input = f"{counterparty} {full_text}".strip()
    category = categorize_narration(cat_input, tx_type)
    if tx_type == "income":
        if category == "Other Income" and counterparty:
            category = f"UPI • {counterparty}"[:95]
        elif counterparty and category == "Salary" and "salary" not in lowered:
            category = f"UPI • {counterparty}"[:95]
        elif counterparty and category not in ("Salary", "Refund", "Interest", "Dividend") and len(counterparty) > 1:
            category = f"UPI • {counterparty}"[:95]
        elif category == "Other Income":
            category = f"UPI via {resolved_app}"[:95]

    return {
        "should_record": True,
        "ignore_reason": None,
        "source_kind": source_kind,
        "app_name": resolved_app,
        "fingerprint": fingerprint,
        "utr_ref": utr_ref,
        "tx_type": tx_type,
        "amount": amount,
        "category": category,
        "counterparty": counterparty or resolved_app,
    }


def _naive_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is not None:
        return dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


def _enrich_existing_transaction(
    db: Session,
    existing_capture: CapturedNotification,
    parsed: dict,
) -> None:
    new_cp = (parsed.get("counterparty") or "").strip()
    old_cp = (existing_capture.counterparty or "").strip()
    if not new_cp or new_cp.lower() in GENERIC_COUNTERPARTIES:
        return
    if old_cp and old_cp.lower() not in GENERIC_COUNTERPARTIES and len(old_cp) >= len(new_cp):
        return

    existing_capture.counterparty = new_cp[:150]
    if existing_capture.linked_tx_id is None:
        return

    if existing_capture.tx_type == "income":
        inc = db.query(Income).filter(Income.id == existing_capture.linked_tx_id).first()
        if inc and (not inc.source or inc.source.startswith("UPI via") or inc.source in ("Other Income", "Transfer", "Bonus")):
            inc.source = f"UPI • {new_cp}"[:95]
    elif existing_capture.tx_type == "expense":
        exp = db.query(Expense).filter(Expense.id == existing_capture.linked_tx_id).first()
        if exp:
            exp.description = f"{new_cp} (via {parsed['app_name']}) [Auto]"[:250]


def process_and_ingest_notification(
    db: Session,
    user_id: str,
    package_name: str,
    app_name: str,
    title: str,
    raw_text: str,
) -> dict:
    parsed = parse_notification_payload(package_name, app_name, title, raw_text)
    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)

    # 1. Exact duplicate OS re-post guard (within 10 minutes, regardless of status)
    recent_window_10m = now_utc - timedelta(minutes=10)
    recent_candidates = (
        db.query(CapturedNotification)
        .filter(CapturedNotification.user_id == user_id)
        .order_by(CapturedNotification.id.desc())
        .limit(40)
        .all()
    )

    for prev in recent_candidates:
        prev_time = _naive_utc(prev.received_at) or now_utc
        if prev.fingerprint == parsed["fingerprint"] and prev_time >= recent_window_10m:
            return {
                "status": "deduplicated",
                "notification_title": "Duplicate Notification Skipped",
                "notification_body": f"Already processed alert from {parsed['app_name']}.",
                "dedup_reason": "Duplicate OS notification re-post within 10 min",
                "capture_id": prev.id,
                "transaction": None,
            }

    if not parsed["should_record"]:
        capture = CapturedNotification(
            user_id=user_id,
            package_name=(package_name or "unknown")[:150],
            app_name=parsed["app_name"][:100],
            source_kind=parsed["source_kind"][:30],
            title=(title or "")[:255],
            raw_text=raw_text[:2000],
            fingerprint=parsed["fingerprint"],
            utr_ref=parsed["utr_ref"],
            tx_type="ignored",
            amount=parsed["amount"],
            category=None,
            counterparty=None,
            status="ignored",
            dedup_reason=parsed["ignore_reason"],
        )
        db.add(capture)
        db.commit()
        db.refresh(capture)
        return {
            "status": "ignored",
            "notification_title": "Notification Ignored",
            "notification_body": parsed["ignore_reason"] or "Not a financial transaction.",
            "dedup_reason": parsed["ignore_reason"],
            "capture_id": capture.id,
            "transaction": None,
        }

    # 2. UTR match within 24 hours OR Dual-Notification (UPI App + Bank/SMS) within 5 minutes
    window_5m = now_utc - timedelta(minutes=5)
    window_24h = now_utc - timedelta(hours=24)
    matched_primary: Optional[CapturedNotification] = None
    dedup_reason: Optional[str] = None

    for prev in recent_candidates:
        if prev.status != "created":
            continue
        prev_time = _naive_utc(prev.received_at) or now_utc

        if parsed["utr_ref"] and prev.utr_ref and prev.utr_ref == parsed["utr_ref"] and prev_time >= window_24h:
            matched_primary = prev
            dedup_reason = f"Matched existing UTR/Ref {parsed['utr_ref']} ({prev.app_name})"
            break

        same_dir_and_amount = (
            prev.tx_type == parsed["tx_type"]
            and prev.amount is not None
            and abs(float(prev.amount) - float(parsed["amount"])) <= 0.01
            and prev_time >= window_5m
        )
        if same_dir_and_amount:
            # If both carry DIFFERENT non-empty UTRs, they are two distinct real payments
            if parsed["utr_ref"] and prev.utr_ref and parsed["utr_ref"] != prev.utr_ref:
                continue

            prev_kind = prev.source_kind
            curr_kind = parsed["source_kind"]
            cross_channel = (prev_kind != curr_kind) or (prev.package_name != (package_name or "unknown"))
            if cross_channel:
                matched_primary = prev
                dedup_reason = (
                    f"Merged dual notification ({prev.app_name} + {parsed['app_name']}) "
                    f"for ₹{parsed['amount']:,.0f}"
                )
                break

    if matched_primary is not None:
        _enrich_existing_transaction(db, matched_primary, parsed)
        dedup_log = CapturedNotification(
            user_id=user_id,
            package_name=(package_name or "unknown")[:150],
            app_name=parsed["app_name"][:100],
            source_kind=parsed["source_kind"][:30],
            title=(title or "")[:255],
            raw_text=raw_text[:2000],
            fingerprint=parsed["fingerprint"],
            utr_ref=parsed["utr_ref"],
            tx_type=parsed["tx_type"],
            amount=parsed["amount"],
            category=parsed["category"],
            counterparty=parsed["counterparty"],
            status="deduplicated",
            dedup_reason=dedup_reason,
            linked_tx_id=matched_primary.linked_tx_id,
            linked_capture_id=matched_primary.id,
        )
        db.add(dedup_log)
        db.commit()
        db.refresh(dedup_log)
        return {
            "status": "deduplicated",
            "notification_title": "Dual Notification Merged",
            "notification_body": dedup_reason,
            "dedup_reason": dedup_reason,
            "capture_id": dedup_log.id,
            "transaction": {
                "id": matched_primary.linked_tx_id,
                "type": matched_primary.tx_type,
                "amount": float(matched_primary.amount or parsed["amount"]),
                "category": matched_primary.category or parsed["category"],
            },
        }

    # 3. Create actual Income or Expense record
    amt = float(parsed["amount"])
    amt_label = f"₹{int(round(amt)):,}" if abs(amt - round(amt)) < 0.01 else f"₹{amt:,.2f}"
    cp = parsed["counterparty"] or parsed["app_name"]

    if parsed["tx_type"] == "income":
        record = Income(
            user_id=user_id,
            amount=amt,
            source=parsed["category"][:100],
        )
        db.add(record)
        db.flush()
        created_tx_id = record.id
        notif_title = f"Income {amt_label} Auto-Added"
        notif_body = f"{amt_label} received ({cp} via {parsed['app_name']}) added to Kuberix."
    else:
        desc = f"{cp} (via {parsed['app_name']}) [Auto]"[:250]
        record = Expense(
            user_id=user_id,
            amount=amt,
            category=parsed["category"][:100],
            description=desc,
        )
        db.add(record)
        db.flush()
        created_tx_id = record.id
        notif_title = f"Expense {amt_label} Auto-Added"
        notif_body = f"{amt_label} ({parsed['category'].title()} — {cp}) added to Kuberix."

    capture = CapturedNotification(
        user_id=user_id,
        package_name=(package_name or "unknown")[:150],
        app_name=parsed["app_name"][:100],
        source_kind=parsed["source_kind"][:30],
        title=(title or "")[:255],
        raw_text=raw_text[:2000],
        fingerprint=parsed["fingerprint"],
        utr_ref=parsed["utr_ref"],
        tx_type=parsed["tx_type"],
        amount=amt,
        category=parsed["category"],
        counterparty=cp[:150],
        status="created",
        dedup_reason=None,
        linked_tx_id=created_tx_id,
    )
    db.add(capture)
    db.commit()
    db.refresh(capture)
    db.refresh(record)

    return {
        "status": "created",
        "notification_title": notif_title,
        "notification_body": notif_body,
        "dedup_reason": None,
        "capture_id": capture.id,
        "transaction": {
            "id": record.id,
            "type": parsed["tx_type"],
            "amount": amt,
            "category": parsed["category"],
            "description": getattr(record, "description", None) or getattr(record, "source", None),
            "date": record.created_at.isoformat() if record.created_at is not None else None,
        },
    }
