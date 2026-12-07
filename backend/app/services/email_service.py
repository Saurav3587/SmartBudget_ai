import html
import http.client
import json
import logging
import os
import socket
import ssl
import urllib.parse
from pathlib import Path

from dotenv import load_dotenv

_BACKEND_ENV = Path(__file__).resolve().parents[2] / ".env"
if _BACKEND_ENV.exists():
    load_dotenv(_BACKEND_ENV)
else:
    load_dotenv()

logger = logging.getLogger(__name__)

BREVO_API_URL = "https://api.brevo.com/v3/smtp/email"


def _refresh_env() -> None:
    if _BACKEND_ENV.exists():
        load_dotenv(_BACKEND_ENV, override=True)


def _open_ipv4_first_connection(host: str, port: int, is_https: bool, timeout: int) -> http.client.HTTPConnection:
    sock = None
    last_err: Exception | None = None
    for family in (socket.AF_INET, socket.AF_UNSPEC):
        try:
            infos = socket.getaddrinfo(host, port, family, socket.SOCK_STREAM)
        except socket.gaierror as exc:
            last_err = exc
            continue
        for fam, socktype, proto, _, sockaddr in infos:
            s = socket.socket(fam, socktype, proto)
            s.settimeout(timeout)
            try:
                s.connect(sockaddr)
                sock = s
                break
            except OSError as exc:
                last_err = exc
                s.close()
        if sock is not None:
            break

    if sock is None:
        raise RuntimeError(f"Could not connect to email host: {last_err}")

    if is_https:
        ctx = ssl.create_default_context()
        wrapped = ctx.wrap_socket(sock, server_hostname=host)
        conn = http.client.HTTPSConnection(host, port, timeout=timeout, context=ctx)
        conn.sock = wrapped
        return conn

    conn = http.client.HTTPConnection(host, port, timeout=timeout)
    conn.sock = sock
    return conn


def _post_json(url: str, headers: dict[str, str], payload: dict, timeout: int = 15) -> tuple[int, str]:
    parsed = urllib.parse.urlsplit(url)
    host = parsed.hostname or ""
    is_https = parsed.scheme == "https"
    port = parsed.port or (443 if is_https else 80)
    path = parsed.path or "/"
    if parsed.query:
        path = f"{path}?{parsed.query}"

    conn = _open_ipv4_first_connection(host, port, is_https, timeout)
    try:
        conn.request("POST", path, body=json.dumps(payload).encode("utf-8"), headers=headers)
        resp = conn.getresponse()
        body = resp.read().decode("utf-8", errors="ignore")
        if resp.status in (301, 302, 303, 307, 308) and resp.getheader("Location"):
            loc = resp.getheader("Location")
            red_parsed = urllib.parse.urlsplit(loc)
            r_host = red_parsed.hostname or host
            r_https = (red_parsed.scheme or parsed.scheme) == "https"
            r_port = red_parsed.port or (443 if r_https else 80)
            r_path = red_parsed.path or "/"
            if red_parsed.query:
                r_path = f"{r_path}?{red_parsed.query}"
            r_conn = _open_ipv4_first_connection(r_host, r_port, r_https, timeout)
            try:
                r_conn.request("GET", r_path)
                r_resp = r_conn.getresponse()
                return r_resp.status, r_resp.read().decode("utf-8", errors="ignore")
            finally:
                r_conn.close()
        return resp.status, body
    finally:
        conn.close()


def is_brevo_configured() -> bool:
    _refresh_env()
    api_key = os.getenv("BREVO_API_KEY", "").strip()
    sender_email = os.getenv("BREVO_SENDER_EMAIL", "").strip()
    script_url = os.getenv("GMAIL_SCRIPT_URL", "").strip()
    return bool((api_key and sender_email) or script_url)


def send_password_reset_email(recipient_email: str, recipient_name: str, otp_code: str) -> None:
    _refresh_env()
    api_key = os.getenv("BREVO_API_KEY", "").strip()
    sender_email = os.getenv("BREVO_SENDER_EMAIL", "").strip()
    sender_name = os.getenv("BREVO_SENDER_NAME", "Kuberix").strip() or "Kuberix"
    script_url = os.getenv("GMAIL_SCRIPT_URL", "").strip()
    script_token = os.getenv("GMAIL_SCRIPT_TOKEN", "").strip()

    if not ((api_key and sender_email) or script_url):
        raise RuntimeError(
            "Password reset email service is not configured. Set BREVO_API_KEY + BREVO_SENDER_EMAIL or GMAIL_SCRIPT_URL."
        )

    safe_name = html.escape(recipient_name or "there")
    safe_otp = html.escape(otp_code)
    subject = f"{otp_code} is your Kuberix password reset code"

    html_body = f"""
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 480px; margin: 0 auto; background: #faf8f5; padding: 24px; border-radius: 16px; border: 1px solid #e5e0d8; color: #1c1917;">
      <div style="text-align: center; margin-bottom: 18px;">
        <h2 style="margin: 0; font-size: 20px; color: #1c1917;">Kuberix Password Reset</h2>
      </div>
      <p style="font-size: 14px; line-height: 1.5; margin: 0 0 14px;">Hi {safe_name},</p>
      <p style="font-size: 14px; line-height: 1.5; margin: 0 0 18px;">
        Use the 6-digit verification code below to set a new password for your Kuberix account:
      </p>
      <div style="background: #ffffff; border: 1px dashed #d4a017; border-radius: 12px; padding: 16px; text-align: center; margin-bottom: 18px;">
        <span style="font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #b45309;">{safe_otp}</span>
      </div>
      <p style="font-size: 12.5px; color: #57534e; line-height: 1.5; margin: 0;">
        This code expires in <strong>10 minutes</strong>. If you did not request a password reset, you can safely ignore this email.
      </p>
    </div>
    """

    # Option 1: Brevo Free Transactional API (300 emails/day free)
    if api_key and sender_email:
        payload = {
            "sender": {"name": sender_name, "email": sender_email},
            "to": [{"email": recipient_email, "name": recipient_name or recipient_email}],
            "subject": subject,
            "htmlContent": html_body,
        }
        status_code, resp_text = _post_json(
            BREVO_API_URL,
            headers={
                "accept": "application/json",
                "api-key": api_key,
                "content-type": "application/json",
            },
            payload=payload,
            timeout=15,
        )
        if status_code not in (200, 201, 202):
            logger.error("Brevo email failed (%s): %s", status_code, resp_text[:300])
            raise RuntimeError("Failed to send password reset email via Brevo")
        return

    # Option 2: Free Google Apps Script + Gmail Web App
    script_payload = {
        "token": script_token,
        "to": recipient_email,
        "subject": subject,
        "body": f"Hi {recipient_name or 'there'}, your Kuberix password reset code is {otp_code} (expires in 10 minutes).",
        "html": html_body,
        "senderName": sender_name,
    }
    status_code, resp_text = _post_json(
        script_url,
        headers={"content-type": "application/json"},
        payload=script_payload,
        timeout=15,
    )
    parsed = json.loads(resp_text) if resp_text.strip().startswith("{") else {}
    if status_code >= 400 or parsed.get("error"):
        logger.error("Gmail script failed (%s): %s", status_code, resp_text[:300])
        raise RuntimeError(parsed.get("error") or "Failed to send password reset email via Gmail Web App")
