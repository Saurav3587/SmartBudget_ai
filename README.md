# SmartBudget AI (Kuberix) 🪙

### Intelligent Personal Finance, Automated UPI Ledger & Wealth Intelligence Platform

[![Live App](https://img.shields.io/badge/Live-Render_Deployment-46E3B7?style=flat-square&logo=render&logoColor=black)](https://smartbudget-ai-9fjl.onrender.com)
[![Python](https://img.shields.io/badge/Python-3.11+-3776AB?style=flat-square&logo=python&logoColor=white)](https://python.org)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vitejs.dev)
[![Capacitor](https://img.shields.io/badge/Android-Capacitor_8-119EFF?style=flat-square&logo=capacitor&logoColor=white)](https://capacitorjs.com)
[![TiDB](https://img.shields.io/badge/Database-TiDB_Cloud-E30C34?style=flat-square&logo=mysql&logoColor=white)](https://www.pingcap.com/tidb-cloud/)
[![Gemini](https://img.shields.io/badge/AI-Google_Gemini-8E75C2?style=flat-square&logo=google&logoColor=white)](https://ai.google.dev)

**SmartBudget AI (Kuberix)** is a full-stack personal finance and wealth management platform built with a **FastAPI** backend, **TiDB Cloud** (MySQL-compatible serverless TLS database with automatic local SQLite fallback), a **React 19 + TypeScript + Chart.js** Warm Paper Ledger web UI, and a native **Capacitor 8 Android APK** (`Kuberix.apk`).

- **Live Web App:** https://smartbudget-ai-9fjl.onrender.com
- **Pre-built Android APK:** [`Kuberix.apk`](./Kuberix.apk)
- **Project Documentation:** [`SmartBudget_ai_Report.pdf`](./SmartBudget_ai_Report.pdf) | [`SmartBudget_ai_Presentation.pptx`](./SmartBudget_ai_Presentation.pptx)

---

## 🌟 Key Features

### 1. 🤖 AI Financial Advisor & Hybrid Fallback Engine
- **Conversational Financial Insights:** Chat with the embedded Gemini advisor for spending breakdowns, savings rate diagnostics, fixed-vs-variable expense analysis, and budget allocation suggestions.
- **Deterministic Offline Fallback:** Gracefully switches to an internal rule-based diagnostic engine whenever external LLM quotas or network connectivity are unavailable.

### 2. 📸 UPI Receipt OCR & Bank Statement Importer
- **Gemini Vision Receipt Scanner:** Upload UPI screenshots or paper receipts (`/api/imports/scan-receipt`) to automatically extract merchant, amount, category, and timestamp into reviewable drafts.
- **CSV / TXT / PDF Statement Parser:** Parse bank statements (`/api/imports/parse-statement`) and bulk-commit reviewed transactions directly to your ledger (`/api/imports/commit`).

### 3. 🔔 Android Notification Auto-Track (`Kuberix.apk`)
- **Background Payment Capture:** Native Android `NotificationListenerService` and `KuberixAutoTrackPlugin` capture real-time UPI and banking debit/credit alerts automatically.
- **Dual-Alert Deduplication:** Applies a 5-minute deduplication window across simultaneous UPI app and bank SMS alerts with confirmation notifications before syncing to your cloud ledger (`/api/notifications/ingest`).

### 4. 🎙️ Voice-Activated Ledger & Visual Analytics
- **Voice Entry:** Log income or expenses hands-free using Web Speech voice dictation.
- **Chart.js Dashboards:** Interactive monthly cashflow trends, category breakdowns, recurring transaction tracking, and quick privacy masking.

### 5. 📈 Market Intelligence & Portfolio Tracking
- **Live Equity & ETF Quotes:** Powered by `yfinance` (`/api/market/search`, `/api/market/quote`, `/api/market/quotes`, `/api/market/history`).
- **Holdings & Watchlist:** Track asset allocations, buy prices, unrealized P&L, and watched market symbols in real time.

### 6. 🔐 Security, Cloud Persistence & Email OTP Recovery
- **Auth & Profiles:** `bcrypt` password hashing, stateless JWT bearer sessions, profile editing, and base64 avatar upload.
- **Brevo 6-Digit OTP Password Reset:** Secure password recovery via `/api/auth/forgot-password` and `/api/auth/reset-password` using the Brevo transactional email API.
- **Auto-Provisioning Database:** Connects to TiDB Cloud over TLS (`port 4000`) and automatically creates the target database and 7 relational tables on startup if missing, with zero-config SQLite fallback locally.

---

## 🏗️ System Architecture

```mermaid
graph TD
    subgraph Clients
        Web["React 19 + Vite + Chart.js Web UI"]
        APK["Capacitor 8 Android APK (Kuberix.apk)"]
        Listener["Android NotificationListenerService"]
    end

    subgraph Backend ["FastAPI REST Service (12 Routers)"]
        API["FastAPI Entrypoint (main.py)"]
        Auth["JWT, bcrypt & Brevo OTP"]
        Import["Receipt OCR & CSV/TXT/PDF Parser"]
        AutoTrack["5-Min Dual-Alert Deduplicator"]
        Advisor["Gemini AI + Heuristic Fallback"]
        Market["Market Engine (yfinance)"]
    end

    subgraph External ["External Services & Storage"]
        Gemini["Google Gemini Multimodal API"]
        Brevo["Brevo Transactional Email API"]
        DB[("TiDB Cloud (TLS 4000) / SQLite Fallback")]
    end

    Web -->|HTTPS / REST| API
    APK -->|HTTPS / REST| API
    Listener --> APK
    API --> Auth
    API --> Import
    API --> AutoTrack
    API --> Advisor
    API --> Market
    Auth --> Brevo
    Import --> Gemini
    Advisor --> Gemini
    API --> DB
```

---

## 📁 Repository Structure

```text
SmartBudget_ai/
├── backend/                          # FastAPI Application
│   ├── app/
│   │   ├── main.py                   # Entrypoint, 12 routers, /api/health & static SPA mount
│   │   ├── database.py               # SQLAlchemy engine (TiDB Cloud TLS / MySQL / PostgreSQL / SQLite)
│   │   ├── models.py                 # 7 tables: users, incomes, expenses, watchlist_items, holdings,
│   │   │                             #           captured_notifications, password_reset_otps
│   │   ├── schemas.py                # Pydantic v2 validation schemas
│   │   ├── security.py               # JWT auth & bcrypt hashing
│   │   ├── routes/                   # auth, income, expense, dashboard, analytics, transactions,
│   │   │                             # watchlist, market, holdings, imports, notifications, insights
│   │   └── services/
│   │       ├── advisor_service.py    # Gemini chat/insights + deterministic fallback rules
│   │       ├── email_service.py      # Brevo 6-digit OTP email delivery
│   │       ├── import_service.py     # Gemini Vision receipt OCR & CSV/TXT/PDF statement parser
│   │       └── notification_service.py # Android UPI/bank alert parsing & 5-min deduplication
│   ├── .env.example                  # Backend environment variable template
│   └── requirements.txt
├── frontend-react/                   # React 19 + TypeScript + Vite 8 + Capacitor 8
│   ├── src/
│   │   ├── App.tsx                   # Warm Paper Ledger workspace & views
│   │   ├── autoTrack.ts              # Capacitor Android notification bridge & API URL resolution
│   │   └── style.css                 # Responsive design tokens & styling
│   ├── android/                      # Native Capacitor 8 Android project (KuberixNotificationListenerService)
│   ├── capacitor.config.ts
│   └── package.json
├── Kuberix.apk                       # Pre-built Android APK targeting production Render backend
├── SmartBudget_ai_Report.pdf         # Updated academic project report (VGU format)
├── SmartBudget_ai_Presentation.pptx  # Updated 6-slide VGU presentation with architecture flowcharts
├── render.yaml                       # Render Web Service deployment blueprint
├── requirements.txt                  # Root Python requirements for Render builds
├── start_server.bat                  # Windows 1-click backend launcher
├── start_server.ps1                  # PowerShell backend launcher
└── package.json                      # Workspace npm scripts (web:dev, web:build)
```

---

## 🚀 Quick Start Guide

### Prerequisites
- **Python 3.11+**
- **Node.js 20+ & npm**
- **Android Studio / JDK 17+** *(only required if rebuilding `Kuberix.apk` from `frontend-react/android`)*

### 1. Run Backend (FastAPI)

**Windows 1-Click:**
```powershell
.\start_server.ps1
```
Or run manually:
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r ../requirements.txt
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```
- **App / Served UI:** `http://localhost:8000/`
- **Swagger API Docs:** `http://localhost:8000/docs`
- **Health Endpoint:** `http://localhost:8000/api/health`

### 2. Develop or Rebuild Web UI (React + Vite)

```bash
npm run web:dev    # Hot-reloading Vite server (http://localhost:5173)
npm run web:build  # Compiles production bundle into frontend-react/dist
```

### 3. Install or Build Android App (`Kuberix.apk`)
- **Quick Install:** Download [`Kuberix.apk`](./Kuberix.apk) onto your Android device, tap to install (allowing unknown sources if prompted), and enable **Notification access** for **Kuberix** to use Auto-Track.
- **Rebuild APK with Production API URL:**
  ```bash
  cd frontend-react
  VITE_API_BASE_URL=https://smartbudget-ai-9fjl.onrender.com npm run build
  npx cap sync android
  cd android && ./gradlew assembleDebug
  ```

---

## 🔑 Environment Configuration

Configure `backend/.env` (or Render Environment Variables matching [`render.yaml`](./render.yaml) and [`backend/.env.example`](./backend/.env.example)):

```ini
# TiDB Cloud Serverless (recommended) or local MySQL / SQLite fallback
DATABASE_URL=mysql+pymysql://<user>:<password>@<tidb-host>:4000/kuberix?ssl_ca=/etc/ssl/certs/ca-certificates.crt
# Zero-config local SQLite fallback:
# DATABASE_URL=sqlite:///./smartbudget.db

# JWT Security
SECRET_KEY=your_long_random_secret_key_here
ALGORITHM=HS256
ACCESS_TOKEN_EXPIRE_MINUTES=60

# Google Gemini (AI Insights & Receipt OCR)
GEMINI_API_KEY=your_gemini_api_key_here

# Brevo Transactional Email (Forgot Password OTP)
BREVO_API_KEY=your_brevo_api_key_here
BREVO_SENDER_EMAIL=your_verified_sender@gmail.com
BREVO_SENDER_NAME=Kuberix
```

> **Tip for Free Render Hosting:** Configure an **UptimeRobot Keyword monitor** checking `https://smartbudget-ai-9fjl.onrender.com/api/health` for the keyword `healthy` every 5 minutes to prevent cold starts without consuming TiDB database request units.

---

## 📡 API Endpoint Overview

| Method | Endpoint | Description |
|:-------|:---------|:------------|
| `POST` | `/api/auth/register` | Register account & receive JWT |
| `POST` | `/api/auth/login` | Login with email or phone number |
| `POST` | `/api/auth/forgot-password` | Send 6-digit OTP via Brevo email |
| `POST` | `/api/auth/reset-password` | Verify OTP and reset password |
| `GET`  | `/api/dashboard/` | Financial summary KPIs & category totals |
| `GET` / `POST` | `/api/income/` | List or create income entries |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/expenses/` | Manage expense records |
| `GET`  | `/api/transactions/` | Unified chronological ledger |
| `GET`  | `/api/analytics/` | Cashflow trends & recurring payment analytics |
| `POST` | `/api/imports/scan-receipt` | Gemini Vision UPI/receipt image scan |
| `POST` | `/api/imports/parse-statement` | Parse CSV, TXT, or PDF bank statements |
| `POST` | `/api/imports/commit` | Bulk-commit reviewed transactions |
| `POST` | `/api/notifications/ingest` | Ingest Android UPI/bank alerts with 5-min dedup |
| `GET`  | `/api/notifications/logs` | View captured notification history |
| `POST` | `/api/insights/advisor/chat` | Gemini AI chat & heuristic fallback advice |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/holdings/` | Manage investment holdings & P&L |
| `GET` / `POST` / `DELETE` | `/api/watchlist/` | Manage stock/ETF watchlist |
| `GET`  | `/api/market/search`, `/api/market/quote` | Live quotes & search via `yfinance` |
| `GET`  | `/api/health` | Service health check |

---

## 👨‍💻 Project Team (Vivekananda Global University, Jaipur)

- **Team Members:** Saurav Kumar, Karan Godhwani, Aditya Soni, Putta Bhaskar Teja, Kajal Kumari
- **Supervisor:** Ms. Pooja Tak (VGU, Jaipur – ABM)
- **License:** MIT
