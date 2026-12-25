# Kuberix 🪙

**Kuberix** is a full-stack personal finance, automated UPI ledger, receipt scanner, and wealth management platform built with **React 19 + TypeScript + Chart.js**, a **Node.js + Express (TypeScript)** server, **TiDB Cloud Serverless (MySQL)** persistence, **Google Gemini** AI integration, **Brevo** transactional OTP email delivery, and a native **Capacitor 8 Android app** (APK built locally / via Releases, not committed).

- **Deploy:** Vercel (`vercel.json` + Build Output API v3 via `npm run build:vercel`)
- **Android Build:** build locally (below) or download from GitHub Releases when published — APKs are gitignored, not committed.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend / PWA | React 19 + TypeScript + Vite 8 (`frontend-react/`), Chart.js, PWA Service Worker (`public/sw.js`) |
| Mobile (Android) | Capacitor 8 + `KuberixNotificationListenerService` (real-time UPI & bank SMS capture + 5-min dedup) |
| Backend | Node.js 22 + Express 5 + TypeScript (`tsx`), entry point `server.ts`, API in `server/` |
| Auth & Security | Email/phone + password (`bcryptjs`), JWT (`HS256`, 60-min access + rotating HttpOnly refresh cookie, 30-day remember-me cap), Brevo 6-digit OTP reset, per-IP + per-account rate limiting |
| Database | TiDB Cloud Serverless MySQL (`mysql2` over TLS `port 4000`), with JSON file (`data/kuberix-data.json`) and in-memory fallback |
| AI & Imports | Google Gemini (`x-goog-api-key`) for financial chat, UPI/receipt OCR, and PDF/CSV/TXT statement parsing + deterministic fallback engine |
| Market Data | Yahoo Finance quotes & symbol search |
| Deploy | Vercel (static `frontend-react/dist` + Node 22 serverless Express function via `vercel.json`) |

---

## Repository Layout

```text
.
├── server.ts                         # Express 5 entrypoint (API + Vite dev / built frontend + TiDB init)
├── server/
│   ├── routes.ts                     # All /api endpoints
│   ├── store.ts                      # TiDB Cloud MySQL sync + JSON file / in-memory store
│   ├── security.ts                   # JWT, bcryptjs password hashing, auth guards
│   ├── advisor.ts                    # Gemini advisor + deterministic fallback rules engine
│   ├── imports.ts                    # Gemini Vision receipt OCR & CSV/TXT/PDF statement parser
│   ├── notifications.ts              # UPI & Bank SMS parser + 5-minute dual-alert deduplication
│   ├── email.ts                      # Brevo transactional OTP emails
│   └── logic.test.ts                 # Node unit + HTTP integration tests
├── frontend-react/                   # React 19 + Vite + Capacitor 8 Android app
│   ├── src/
│   │   ├── App.tsx                   # Warm Paper Ledger workspace & views
│   │   ├── components/AuthScreen.tsx # Sunset Peach authentication & OTP UI
│   │   └── services/autoTrack.ts     # Native Android bridge & API origin resolver
│   └── android/                      # Capacitor 8 native Android project
├── scripts/build-vercel.mjs          # Generates Vercel Build Output API v3 (.vercel/output)
├── vercel.json                       # Vercel deployment configuration
└── .env.example                      # Environment variable template
```

---

## Quick Start

### Prerequisites
- **Node.js 20+** (`.nvmrc` pins Node `22`)
- **npm**

> **Database note:** TiDB persistence is row-level — mutations journal only touched rows and commit them in one version-checked transaction with a `store_changes` change-log append; other instances replay changed rows (including delete tombstones) and writes serialize on a MySQL advisory lock, so a stale instance cannot overwrite or resurrect rows. On Vercel serverless, rate limiters, the idempotency cache, and the global AI quota ceiling reset on cold starts and are process-local per instance; the per-user daily AI cap is persisted in TiDB.

### Run Locally
```bash
npm install
cp .env.example .env   # Copy and configure SECRET_KEY, DATABASE_URL, GEMINI_API_KEY, BREVO_*
npm run dev            # Runs Express API + Vite dev server on http://localhost:3000
```

### Build & Run Production
```bash
npm run build          # Runs tsc -b && vite build -> frontend-react/dist
npm start              # Cross-platform production server (cross-env NODE_ENV=production tsx server.ts)
```

### Run Tests & Lint
```bash
npm test               # Runs server/logic.test.ts (unit + Express HTTP E2E tests)
npm run lint           # Runs oxlint across frontend-react and server.ts / server/
```

### Build & Deploy to Vercel
```bash
npm run build:vercel   # Builds frontend-react/dist + bundles server/vercel-entry.ts -> .vercel/output
```
Import the repo in Vercel and configure your environment variables (`DATABASE_URL`, `SECRET_KEY`, `GEMINI_API_KEY`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME`, `ACCESS_TOKEN_EXPIRE_MINUTES=60`, `AI_DAILY_USER_LIMIT=40`, `AI_DAILY_GLOBAL_LIMIT=500`, and optional `ALLOWED_ORIGINS`). Vercel's exact project host (`VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL`) is automatically allowlisted for CORS.

Note: Vercel Hobby has a `4.5 MB` request body limit, so statement uploads are capped at `3 MB` client-side.

### Build Android APK (not committed)
```bash
cd frontend-react
VITE_API_BASE_URL=https://<your-project>.vercel.app npm run build
npx cap sync android
cd android && ./gradlew assembleRelease  # sign with your release keystore; never commit it
```

---

## Configuration

Create `.env` in the repository root (see [`.env.example`](./.env.example)):

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | Recommended | TiDB Cloud / MySQL URL (`mysql://...`). Loads and persists all 9 application tables (plus `schema_migrations`) over TLS. Falls back to `KUBERIX_DATA_FILE` (`data/kuberix-data.json`) or RAM if unset (unless `ALLOW_DB_FALLBACK=0`). |
| `SECRET_KEY` | Yes (production) | Long random string for JWT signing. Server refuses to start in production without it. |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | No | Default JWT lifetime (`60`). Access tokens last 60 minutes; `remember_me: true` extends the refresh-session cap and scoped Auto-Track ingestion token to 30 days. |
| `GEMINI_API_KEY` | No | Enables Gemini financial advisor, UPI/receipt image OCR, and PDF bank statement parsing. |
| `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` | No | Enables 6-digit password-reset and email-verification OTP emails via Brevo. |
| `ALLOWED_ORIGINS` | No | Explicit comma-separated CORS origins alongside Capacitor WebView and exact Vercel deployment origins (`VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL`; shared public suffixes like `.vercel.app` or `.onrender.com` are rejected). |

---

## API Overview

Base URL: `/api`

| Endpoint | Method | Auth | Description |
|---|---|---|---|
| `/api/health` | GET / HEAD | — | Health check (`{"status":"healthy"}`; 503 degraded when persistence is not TiDB in production) |
| `/api/auth/register` | POST | — | Create account (`201`, returns access JWT & `kuberix_rt` cookie) |
| `/api/auth/login` | POST | — | Sign in with email or phone (`remember_me` extends refresh cap to 30 days) |
| `/api/auth/refresh` | POST | Cookie | Rotate `HttpOnly` refresh cookie and mint a fresh access JWT |
| `/api/auth/logout`, `/logout-all`, `/revoke-sessions` | POST | — / JWT | Revoke current device family/token (+ optional Auto-Track token) or bump `token_version` globally |
| `/api/auth/autotrack-token` | POST / DELETE | JWT | Mint or revoke a 30-day (`remember_me`) token scoped strictly to `/api/notifications/ingest` |
| `/api/auth/me` | GET / DELETE | JWT | Current user profile (`GET`) or permanent account + ledger erasure (`DELETE`) |
| `/api/auth/export` | GET | JWT | Full JSON account backup download |
| `/api/auth/profile` | PUT | JWT | Update name, email (`pending_email` until verified), and phone |
| `/api/auth/verify-contact/request`, `/confirm` | POST | JWT | Send and confirm 6-digit email verification OTP |
| `/api/auth/password` | PUT | JWT | Change password |
| `/api/auth/profile-photo` | PUT / DELETE | JWT | Upload or remove base64 avatar |
| `/api/auth/forgot-password` | POST | — | Request 6-digit OTP reset code via Brevo email |
| `/api/auth/reset-password` | POST | — | Verify OTP and set new password |
| `/api/budgets` | GET / PUT | JWT | Sync monthly overall/category budget caps and custom categories |
| `/api/income/` | GET / POST / PUT / DELETE | JWT | Manage income records |
| `/api/expenses/` | GET / POST / PUT / DELETE | JWT | Manage expense records |
| `/api/transactions/` | GET | JWT | Unified chronological income + expense ledger (`?q=`, `?type=`, `?month=`) |
| `/api/transactions/export.csv` | GET | JWT | Export full-history or monthly CSV with formula-injection neutralization |
| `/api/dashboard/`, `/api/analytics/` | GET | JWT | Monthly/all-time totals, category breakdowns, trends |
| `/api/insights/`, `/api/insights/advisor/chat` | GET / POST | JWT | Insights & Gemini/rules-based AI financial advisor (with conversation history) |
| `/api/imports/scan-receipt`, `/parse-statement`, `/commit` | POST | JWT | Gemini Vision UPI scan, CSV/TXT/PDF parse, bulk import |
| `/api/notifications/ingest`, `/logs` | POST / GET / DELETE | JWT / Scoped | Android UPI/bank auto-track ingestion (supports scoped Auto-Track token) & 5-min deduplication |
| `/api/holdings/`, `/api/watchlist/` | GET / POST / PUT / DELETE | JWT | Investment portfolio & watchlist |
| `/api/market/search`, `/api/market/quote` | GET | JWT | Live Yahoo Finance asset search & quotes |
