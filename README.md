# SmartBudget AI — Kuberix

Kuberix is a personal finance and expense-tracking app: track income and expenses, see a monthly dashboard and analytics, get AI-powered insights, and manage a small investment watchlist/holdings list.

**Live app:** https://smartbudget-ai-9fjl.onrender.com/

## Tech Stack

| Layer | Tech |
|---|---|
| Frontend | React 19 + TypeScript + Vite (`frontend-react/`), Capacitor for Android |
| Backend | Node.js + Express (TypeScript via `tsx`), entry point `server.ts`, API in `server/` |
| Auth | Email/phone + password (bcrypt), JWT (`kuberix_token`), Brevo OTP for password reset |
| Data | File-backed JSON store (`server/store.ts`, `data/kuberix-data.json` in production) |
| Deploy | Render web service (`render.yaml`) — one Node service that builds the frontend and serves it |
| AI Advisor | Google Gemini (optional, `GEMINI_API_KEY`) |

## Repository Layout

```text
.
├── server.ts                 # Express entry point (API + serves the built frontend)
├── server/
│   ├── routes.ts             # All /api endpoints
│   ├── store.ts              # Data store (in-memory API + file persistence)
│   ├── security.ts           # JWT, password hashing, auth guards
│   ├── advisor.ts            # Gemini advisor + rules-based fallback advice
│   ├── email.ts              # Brevo email sending (password-reset OTP)
│   └── logic.test.ts         # Node unit tests
├── frontend-react/           # React + Vite app (src/App.tsx is the main app)
├── backend/
│   └── .env.example          # Environment variable template
└── render.yaml               # Render deploy configuration
```

## Quick Start

### Prerequisites

- Node.js 20+ (the repo pins 22 in `.nvmrc`)
- npm

### Run locally

```bash
# Install dependencies (root + frontend workspace)
npm install

# Start the backend + frontend dev server on http://localhost:3000
npm run dev
```

### Build

```bash
# Build the frontend (tsc + vite build)
npm run build

# Start the production server (serves the built frontend + API)
npm start
```

### Tests

```bash
# Node's built-in test runner (server logic tests)
node --test server/logic.test.ts
```

## Data persistence

The server keeps users, incomes, expenses, watchlist, holdings, notifications, and password-reset OTPs in a store (`server/store.ts`). In production the store is persisted to a JSON file (`KUBERIX_DATA_FILE`, default `data/kuberix-data.json`): it is loaded on boot, auto-saved every 2 seconds when changed (atomic write via temp file + rename), and flushed on SIGTERM/SIGINT. Local development and tests keep the old in-memory-only behaviour unless `KUBERIX_DATA_FILE` is set.

**Honest limitation: on Render's free tier the filesystem is ephemeral.** The file survives process restarts and graceful spin-downs, but **not redeploys** — a new deploy wipes the data file. For durable storage, use a Render Postgres database (paid) or a Render persistent disk and point the app at it; `DATABASE_URL` is reserved in `render.yaml` / `.env.example` for that future Postgres support. Do not treat the file store as a real database.

## Configuration

Copy `backend/.env.example` to `.env` and fill in values. The important ones:

| Variable | Required | Notes |
|---|---|---|
| `SECRET_KEY` | Yes (production) | Long random string for JWT signing. The server refuses to start in production without it. Render generates one via `render.yaml`. |
| `GEMINI_API_KEY` | No | Enables the Gemini-powered AI Advisor. Without it the advisor uses a rules-based fallback computed from your real ledger totals. |
| `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` | No | Enables forgot-password emails (Brevo, free tier 300 emails/day). Without them, password reset cannot send codes. |
| `KUBERIX_DATA_FILE` | No | Path of the persisted ledger file (default `data/kuberix-data.json` in production). |
| `KUBERIX_PERSIST` | No | Set to `0` to force in-memory-only mode. |
| `DATABASE_URL` | No | Reserved for future Postgres support; not used yet. |
| `ALLOWED_ORIGINS` | No | Comma-separated extra CORS origins. |

## API Overview

Base URL: `/api` (same origin as the frontend in production).

| Endpoint | Method | Auth | Description |
|---|---|---|---|
| `/api/health` | GET | — | Health check (`{"status":"ok"}`) |
| `/api/auth/register` | POST | — | Create an account (email or phone + password) |
| `/api/auth/login` | POST | — | Sign in, returns JWT |
| `/api/auth/me` | GET | JWT | Current user profile |
| `/api/auth/change-password` | POST | JWT | Change password |
| `/api/auth/forgot-password` | POST | — | Request a 6-digit reset OTP by email |
| `/api/auth/reset-password` | POST | — | Reset password with the OTP |
| `/api/profile` | GET/PUT | JWT | View/update profile |
| `/api/income`, `/api/expenses` | GET/POST | JWT | Add/list income and expenses |
| `/api/transactions` | GET | JWT | Unified income + expense list |
| `/api/dashboard`, `/api/analytics` | GET | JWT | Monthly totals, breakdowns, trends |
| `/api/insights/advisor` | POST | JWT | AI Advisor chat (Gemini or rules-based fallback) |
| `/api/holdings`, `/api/watchlist` | GET/POST | JWT | Investment holdings and watchlist |
| `/api/market/search`, `/api/market/quote` | GET | JWT | Yahoo Finance market search/quotes |

Auth endpoints are rate-limited (login 5/15 min per IP, register 5/15 min, forgot-password 3/15 min, reset-password 5/15 min, all `/api/auth/*` 30/15 min), and reset-password OTP guesses are additionally capped per account (10 failed guesses/hour across code generations, 10 codes/day).

## Deployment

The app deploys to Render from `render.yaml` as a single Node web service:

1. `npm install && npm run build` — installs dependencies and builds the React frontend.
2. `npm start` — runs the Express server with `tsx`, which serves the API and the built frontend from `frontend-react/dist`.
3. `SECRET_KEY` is generated by Render (`generateValue`); `GEMINI_API_KEY` and Brevo variables are set manually in the Render dashboard (`sync: false`).

The `frontend-react/dist/` build output is **not** committed — deployments build it fresh, so the served bundle always matches the current source.

## Security notes

- Passwords are hashed with bcrypt; JWTs are signed HS256 with `SECRET_KEY`.
- There is no demo mode and no demo token: every data route requires a valid JWT. `ENABLE_DEMO_MODE` is accepted as a no-op for backwards compatibility only.
- The AI Advisor never invents numbers: on failure it returns an honest error instead of fabricated advice.
