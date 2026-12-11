# Kuberix — Frontend Workspace

React + TypeScript + Vite frontend for **Kuberix (SmartBudget AI)**, paired with the Node.js + Express backend in the repository root and Capacitor Android wrapper in `android/`.

## Core Modules

- **Auth (`src/components/AuthScreen.tsx`)**: Email/phone sign-in, account creation (`8–64` char password rules), and Brevo email OTP password reset.
- **Ledger & Budgets (`src/App.tsx`)**: Income/expense CRUD, monthly category budgets, analytics charts, voice entry, receipt OCR (Gemini Vision), bank statement CSV/TXT/PDF importer, CSV & JSON export, account deletion, and Auto-Track notification simulator/logs.
- **Portfolio & Watchlist (`src/components/PortfolioSection.tsx`)**: Real holdings and watchlist backed by TiDB Cloud / Express API and live NSE/BSE/global quote lookup.

## Commands

Run from the repository root (`d:\SmartBudget_ai`) unless running Android tasks:

```bash
# Development (Vite dev server at http://localhost:5173 proxying /api -> http://127.0.0.1:3000)
npm run web:dev

# Lint & Typecheck + Production Bundle (dist/)
npm run lint
npm run build
```

Set `VITE_API_BASE_URL=https://smartbudget-ai-c8sf.onrender.com` before `npm run build` when bundling for the Android Capacitor APK.
