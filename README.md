# SmartBudget AI (Kuberix) 🪙
### Intelligent Personal Wealth Intelligence & Financial Management Platform

[![Python](https://img.shields.io/badge/Python-3.11+-3776AB?style=flat-square&logo=python&logoColor=white)](https://python.org)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![React](https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev)
[![Vite](https://img.shields.io/badge/Vite-5.0+-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vitejs.dev)
[![React Native](https://img.shields.io/badge/React_Native-Expo_51-000020?style=flat-square&logo=expo&logoColor=white)](https://expo.dev)
[![Gemini](https://img.shields.io/badge/AI-Google_Gemini-8E75C2?style=flat-square&logo=google&logoColor=white)](https://ai.google.dev)
[![License](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](LICENSE)

**SmartBudget AI (Kuberix)** is a production-ready, full-stack personal finance and wealth management intelligence platform. Built with a **FastAPI** backend, high-performance **React Vite** web frontend, and an **Expo React Native** mobile client, SmartBudget AI empowers users with real-time budget pacing, voice-activated transactions, market portfolio intelligence, and personalized financial advice powered by **Google Gemini**.

---

## 🌟 Key Features

### 1. 🧠 AI Financial Advisor (Google Gemini & Heuristic Engine)
- **Natural Language Financial Advice**: Chat directly with your embedded AI wealth mentor to evaluate spending habits, compute 50/30/20 budget allocations, and forecast runway.
- **Context-Aware Recommendations**: Automatically digests your real-time income, category concentrations, and savings rate to deliver bespoke suggestions.
- **Fail-Safe Offline Mode**: Gracefully transitions to a localized rule-based intelligence engine if network is absent or API limits are reached.

### 2. 🎙️ Voice-Activated Transaction Logging
- **Speech-to-Ledger**: Simply tap the microphone or speak commands (e.g., *"Spent ₹850 on groceries"* or *"Received ₹15,000 freelance bonus"*).
- Instant entity extraction tags the transaction category, amount, and timestamp without manual form entry.

### 3. 📊 Visual Analytics & Budget Guardrails
- **Dynamic Cashflow Doughnut & Polar Charts**: Live breakdowns powered by Chart.js.
- **Category Thresholds**: Visual progress indicators alert when discretionary spending approaches your budget ceilings.
- **One-Click Privacy Mask**: Mask or unmask sensitive account balances with a single click.

### 4. 📈 Market Intelligence & Portfolio Tracking
- **NSE/BSE & Global Stock Quotes**: Real-time ticker and market search backed by `yfinance`.
- **Holdings Ledger**: Track purchase price, total allocation, and profit/loss across stocks, mutual funds, and ETFs.
- **Interactive Watchlist**: Monitor favorite stocks and assets.

### 5. 🔐 Multi-Platform Authentication & Instant Demo
- Secure JWT bearer token authentication with bcrypt password hashing.
- Instant 1-Click **"Live Preview / Demo Mode"** allowing evaluators to explore without registration.

---

## 🏗️ System Architecture

```mermaid
graph TD
    subgraph Clients
        Web["React Vite Web (Browser / Desktop)"]
        Mobile["Expo React Native (Android / iOS)"]
    end

    subgraph Backend ["FastAPI REST Service (Python)"]
        Router["FastAPI Application (Port 8000)"]
        Auth["JWT & Security Engine"]
        Advisor["AI Financial Advisor Service"]
        Market["Market Data Engine (yfinance)"]
    end

    subgraph External ["External Services & Storage"]
        Gemini["Google Gemini LLM"]
        DB[("MySQL / SQLite Database")]
        Static["Served React Dist"]
    end

    Web -->|HTTP / REST| Router
    Mobile -->|HTTP / REST| Router
    Router --> Auth
    Router --> Advisor
    Router --> Market
    Advisor --> Gemini
    Router --> DB
    Router -.->|Serves UI at /| Static
```

---

## 📁 Repository Structure

```
SmartBudget_ai/
├── backend/                  # FastAPI Application
│   ├── app/
│   │   ├── main.py           # FastAPI entrypoint, CORS & static mounting
│   │   ├── database.py       # SQLAlchemy engine (MySQL + SQLite fallback)
│   │   ├── models.py         # User, Income, Expense, Holdings, Watchlist models
│   │   ├── schemas.py        # Pydantic v2 validation schemas
│   │   ├── security.py       # JWT creation, bcrypt hashing & optional auth
│   │   ├── routes/           # REST endpoints
│   │   │   ├── auth.py       # Registration & login
│   │   │   ├── dashboard.py  # Summary metrics
│   │   │   ├── income.py     # Income tracking
│   │   │   ├── expense.py    # Expense tracking
│   │   │   ├── transactions.py # Full unified ledger
│   │   │   ├── insights.py   # AI Advisor & analytics
│   │   │   ├── holdings.py   # Investment holdings
│   │   │   ├── watchlist.py  # Asset watchlist
│   │   │   └── market.py     # yfinance market quotes & search
│   │   └── services/
│   │       └── advisor_service.py # Gemini API + fallback rules engine
│   ├── requirements.txt      # Python dependencies
│   ├── .env                  # Environment configuration
│   └── .env.example          # Environment variables template
├── frontend-react/           # Modern React + Vite Dashboard
│   ├── src/
│   │   ├── App.tsx           # Main application logic & views
│   │   ├── style.css         # Styling system & dark/light accents
│   │   ├── components/       # Modular UI components
│   │   ├── services/api.ts   # API integration layer with demo fallbacks
│   │   └── types/            # TypeScript interfaces
│   ├── package.json
│   └── vite.config.ts
├── mobile/                   # React Native (Expo) Mobile Application
│   ├── App.tsx               # Root tab navigation & screens
│   ├── src/
│   │   ├── screens/          # Dashboard, Ledger, Advisor, Investments
│   │   ├── services/api.ts   # Auto-detecting host API client
│   │   └── components/       # Custom modals & widgets
│   ├── package.json
│   └── app.json
├── start_server.bat          # 1-Click launcher for backend (Windows batch)
├── start_server.ps1          # 1-Click launcher for backend (PowerShell)
├── start_mobile.bat          # 1-Click launcher for mobile app
└── package.json              # Workspace root scripts
```

---

## 🚀 Quick Start Guide

### Prerequisites
- **Python 3.10+**
- **Node.js 18+ & npm**
- **Expo Go App** (optional, for running mobile app on physical phone)

---

### Step 1: Launch Backend (FastAPI)

#### Option A: 1-Click Launcher (Windows)
Double-click `start_server.bat` or run:
```powershell
.\start_server.ps1
```

#### Option B: Manual Setup
```bash
cd backend
python -m venv .venv

# On Windows:
.venv\Scripts\activate
# On macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

> **Database Note**: If a MySQL server is not running locally, SmartBudget automatically falls back to a portable `sqlite:///./smartbudget.db` database without requiring manual configuration.

The server starts at `http://localhost:8000`.
- **Interactive Swagger Docs**: `http://localhost:8000/docs`
- **ReDoc API Documentation**: `http://localhost:8000/redoc`
- **Web App (auto-served)**: `http://localhost:8000/`

---

### Step 2: Launch Web Frontend (React + Vite)

The frontend is already built into `backend/app/dist` and served automatically by FastAPI. To run Vite's hot-reloading dev server:
```bash
cd frontend-react
npm install
npm run dev
```
Open `http://localhost:5173` in your browser.

---

### Step 3: Launch Mobile App (Expo React Native)

```bash
cd mobile
npm install
npx expo start
```
- Press **`a`** for Android Emulator.
- Press **`w`** for Web preview.
- Scan the QR code using the **Expo Go** app on your physical Android or iPhone.

---

## 🔑 Environment Configuration

Create a `.env` file in the `backend/` folder (or copy from `backend/.env.example`):

```ini
# Database Connection (MySQL or SQLite)
DATABASE_URL=mysql+pymysql://root:password@localhost:3306/smartbudget_db
# For zero-config SQLite:
# DATABASE_URL=sqlite:///./smartbudget.db

# JWT Security
SECRET_KEY=smartbudget_kuberix_secure_jwt_token_key_2026
ALGORITHM=HS256
ACCESS_TOKEN_EXPIRE_MINUTES=60

# Optional API Keys
GEMINI_API_KEY=your_gemini_api_key_here
ALPHA_VANTAGE_API_KEY=your_alpha_vantage_key
```

> *Tip: An embedded Gemini API key and offline fallback are included out of the box.*

---

## 📡 API Endpoint Overview

| Method | Endpoint | Description |
|:-------|:---------|:------------|
| `POST` | `/api/auth/register` | Register new user account |
| `POST` | `/api/auth/login` | Authenticate user & receive JWT |
| `GET`  | `/api/dashboard/` | Retrieve financial summary & category sums |
| `GET`  | `/api/income/` | List all income entries |
| `POST` | `/api/income/` | Add an income transaction |
| `GET`  | `/api/expenses/` | List all expense entries |
| `POST` | `/api/expenses/` | Add an expense transaction |
| `DELETE`| `/api/expenses/{id}` | Delete an expense |
| `GET`  | `/api/transactions/` | Unified sorted income & expense ledger |
| `POST` | `/api/insights/advisor/chat` | AI Advisor prompt & recommendation |
| `GET`  | `/api/holdings/` | Retrieve investment portfolio |
| `POST` | `/api/holdings/` | Add a new asset holding |
| `GET`  | `/api/watchlist/` | Retrieve user watchlist items |
| `GET`  | `/api/market/search?q={query}` | Search stocks & ETFs via yfinance |
| `GET`  | `/api/market/quote?symbol={symbol}` | Live real-time market quote |
| `GET`  | `/api/health` | Service health status check |

---

## 👨‍💻 Project Submission Info
- **Project Name**: SmartBudget AI (Kuberix)
- **Author**: Saurav Kumar
- **Submission Date**: 2026-10-17
- **License**: MIT