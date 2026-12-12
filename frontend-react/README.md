# Kuberix — Frontend Workspace

React + TypeScript + Vite frontend for **Kuberix (SmartBudget AI)**, paired with the Node.js + Express backend in the repository root and Capacitor Android wrapper in `android/`.

## Core Modules

- **Auth (`src/components/AuthScreen.tsx`)**: Email/phone sign-in, account creation (`8–64` char password rules), and Brevo email OTP password reset.
- **Ledger & Budgets (`src/App.tsx`)**: Income/expense CRUD, monthly category budgets, analytics charts, voice entry, receipt OCR (Gemini Vision), bank statement CSV/TXT/PDF importer, CSV & JSON export, account deletion, and Auto-Track notification simulator/logs.
- **Portfolio & Watchlist (`src/components/PortfolioSection.tsx`)**: Real holdings and watchlist backed by TiDB Cloud / Express API and live NSE/BSE/global quote lookup.

## Commands

Run from the repository root unless running Android tasks:

```bash
# Development (Vite dev server at http://localhost:5173 proxying /api -> http://127.0.0.1:3000)
npm run web:dev

# Lint & Typecheck + Production Bundle (dist/)
npm run lint
npm run build
```

Set `VITE_API_BASE_URL=https://smartbudget-ai-c8sf.onrender.com` before `npm run build` when bundling for the Android Capacitor APK.

## Frontend invariants

- **Months/dates are IST** (`Asia/Kolkata`) regardless of device timezone; invalid month keys are rejected in the UI instead of silently meaning all-time.
- **Idempotency**: write forms generate one key per logical submit intent (`authFetch(..., { idempotencyKey })`) and reuse it across retries; a new intent gets a fresh key.
- **Timeouts**: every API request combines any caller `AbortSignal` with a timeout (`combineWithTimeout`), including through the Android API-base interceptor.
- **Pagination**: holdings/watchlist fetch all pages (`fetchAllPages`, `envelope=1`); Activity search is server-side (`q`/`type` params); Auto-Track logs page with `limit`/`offset`. Partial lists are labelled partial.
- **Android Auto-Track**: the token is stored AES-256-GCM-encrypted with an Android Keystore key (`AutoTrackPrefs`), never plaintext; `allowBackup`/cleartext are off (cleartext only for localhost dev hosts). Trusted-origin rules in `src/services/autoTrack.ts` and `AutoTrackPrefs.java` must stay identical. The background listener uses the short-lived access token, which the web layer re-syncs on every rotation and on foreground resume; after long background periods it may need the app opened once to refresh.
- **PWA**: system font stack (no external fonts), theme colour `#FFF6EE` in both `index.html` and `manifest.json`, update prompt reloads only on `controllerchange`.
