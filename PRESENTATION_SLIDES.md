# SMARTBUDGET AI : 8-SLIDE EXECUTIVE PRESENTATION
### AI Management Tool for Financial Assistance & Wealth Intelligence

**Institution:** Vivekananda Global University, Jaipur *(NAAC Grade A+ Accredited)*  
**Submitted to:** Ms. Pooja Tak *(Department of ABM / Management Studies)*  
**Submitted by:**
- **Saurav Kumar** (B.Tech CSE)
- **Karan Godhwani** (B.Tech CSE)
- **Aditya Soni** (BBA)
- **Putta Bhaskar Teja** (BCA AI & DS)
- **Kajal Kumari** (BBA)

**Live Demo URL:** [https://stay-worldwide-equivalent-phrase.trycloudflare.com](https://stay-worldwide-equivalent-phrase.trycloudflare.com)  
**GitHub Repository:** `https://github.com/Saurav3587/SmartBudget_ai`

---

## SLIDE 1: Title & Project Overview

### **SMARTBUDGET AI (KUBERIX)**
#### *From Reactive Expense Tracking to Autonomous Personal CFO*

- **Domain:** FinTech, Artificial Intelligence (LLMs), Natural Language Processing, Full-Stack Architecture
- **Core Vision:** Democratizing institutional-grade financial intelligence and automated wealth management for everyday individuals through multimodal artificial intelligence.
- **Key Realizations:**
  - Full-stack deployed solution with **FastAPI** backend, **React 18 Vite** web client, and **Expo React Native** mobile client.
  - Generative AI wealth advisor powered by **Google Gemini** with offline rule-based heuristic fallbacks.
  - Sub-second equity market data indexing across **NSE / BSE** via `yfinance`.

> 🎙️ **Speaker Note (30 sec):**  
> *"Good morning respected faculty and Ms. Pooja Tak Ma'am. Today, our team presents SmartBudget AI—an end-to-end artificial intelligence management platform that transforms personal financial assistance from backward-looking, reactive tracking into proactive, anticipative wealth building."*

---

## SLIDE 2: Problem Statement & The AI Paradigm Shift

### **The Failure of Legacy Trackers vs. The Proactive AI CFO**

```
   TRADITIONAL REACTIVE TOOLS                     SMARTBUDGET PROACTIVE AI
┌───────────────────────────────┐              ┌───────────────────────────────┐
│ "You spent ₹14,500 on dining  │              │ "You are pacing ₹3,000 over   │
│ last month."                  │  ─────────►  │ budget. Swapping 1 weekend    │
│ (Retrospective Fact of Loss)  │              │ dinner saves ₹2,800 to fund   │
└───────────────────────────────┘              │ your Nifty 50 SIP on Monday!" │
                                               └───────────────────────────────┘
```

- **Historical "Autopsy" Model:** Legacy tools (Excel, Quicken, standard budgeting apps) only show where money vanished after the damage is done.
- **High Cognitive Fatigue:** Over 70% of individuals abandon budgeting within 30 days due to tedious manual data entry friction.
- **Cost Barrier to Financial Advice:** Certified financial planners charge ₹5,000–₹15,000/hour or 1% AUM, excluding students and young professionals.
- **The SmartBudget Shift:** An active co-pilot that forecasts cashflow shortfalls, recommends actionable spending cuts, and automates savings into wealth-building assets.

> 🎙️ **Speaker Note (45 sec):**  
> *"Traditional budgeting has failed because looking backward doesn't change tomorrow's habits. SmartBudget acts as your digital Chief Financial Officer—anticipating your spending velocity and giving you proactive, actionable guidance before you exceed your limits."*

---

## SLIDE 3: System Architecture & Data Pipeline Flowchart

```mermaid
graph TD
    subgraph Client Layer (Cross-Platform)
        Web["Web Application (React 18 + Vite + Chart.js)"]
        Mobile["Mobile App (React Native / Expo SDK 51)"]
    end

    subgraph Backend Engine (FastAPI Python)
        Gateway["API Gateway & CORS Controller"]
        Auth["JWT Bearer Security + Bcrypt Hashing"]
        ORM["SQLAlchemy ORM (MySQL + Zero-Config SQLite Fallback)"]
    end

    subgraph Intelligence & Market Core
        Gemini["Google Gemini LLM (Dynamic Budget Prompting)"]
        Rules["Deterministic Rules Engine (Zero-Latency Fallback)"]
        Market["yfinance Real-Time Stream (NSE & BSE Equities)"]
    end

    Web -->|REST / JSON| Gateway
    Mobile -->|REST / JSON| Gateway
    Gateway --> Auth
    Gateway --> ORM
    Gateway --> Gemini
    Gateway --> Rules
    Gateway --> Market
```

- **High Throughput Backend:** Asynchronous Python FastAPI handling sub-50ms REST transactions.
- **Zero-Downtime Resilience:** Dual-engine architecture automatically cascades from Google Gemini to the localized Heuristic Financial Engine during network dropouts.
- **Multi-Database Portability:** Seamless automatic fallback to embedded SQLite if local MySQL server is offline.

> 🎙️ **Speaker Note (45 sec):**  
> *"Our architecture connects modern React and React Native clients to an asynchronous FastAPI backend. The intelligence layer combines cloud-scale Google Gemini reasoning with an on-premise deterministic rule engine to ensure 100% continuous uptime."*

---

## SLIDE 4: Live In-App Showcase — The Smart Financial Command Center

![SmartBudget AI Dashboard](file:///d:/SmartBudget_ai/assets/dashboard_screenshot.png)

### **Key Core Capabilities Built into the Live Interface:**
- **Good Morning, Saurav Header:** Real-time financial command center with instant voice mic and user profile.
- **Net Runway & Balance Display:** Live tracking of Net Balance (₹65,320), Total Inflow (₹75,000), Outflow (₹9,680), and Total Savings with 1-click privacy masking.
- **Monthly Budget & Guardrail Limits:** Category pacing bars (Food 35%, Shopping 43%) warning users before limits are reached.
- **AI Spending Insights Banner:** Contextual praise and savings velocity analysis (e.g. *"You are saving 87% of your income"*).

> 🎙️ **Speaker Note (45 sec):**  
> *"Here is the genuine live interface of our SmartBudget application. Users see their real-time net balance, monthly budget progress bars, proactive AI spending insights, and instant transaction action buttons without manual friction."*

---

## SLIDE 5: Live In-App Showcase — The Conversational AI Wealth Advisor

![AI Advisor Chat Interface](file:///d:/SmartBudget_ai/assets/ai_advisor_screenshot.png)

### **Google Gemini + Context-Aware Mathematical Reasoning:**
- **Real-Time Context Extraction:** Directly digests active balance and cashflow metrics into Google Gemini prompt.
- **Interactive Conversational Modal:**
  - One-tap quick prompts (*"How can I save ₹5,000 more?"*, *"Am I overspending on dining?"*).
  - Delivers actionable, personalized step-by-step financial strategies.
  - Fail-safe fallback to local heuristic engine if network is absent.

> 🎙️ **Speaker Note (45 sec):**  
> *"This is the real AI Advisor modal embedded directly in the app. Users can tap quick question chips or type queries in natural language, receiving contextual, actionable advice powered by Google Gemini."*

---

## SLIDE 6: Financial Analytics & Market Intelligence

![Financial Analytics Distribution](file:///d:/SmartBudget_ai/assets/real_analytics.png)

### **Interactive Visuals & Equity Portfolio Tracking:**
- **Inflow vs Outflow Cashflow Chart:** Visual bar graphs comparing total incoming salary against monthly outflows.
- **Spending Category Distribution:** Interactive doughnut chart displaying category share in real time.
- **Live Equity Market Tracking (NSE / BSE):** Real-time stock quotes via `yfinance` (`RELIANCE.NS`, `TCS.NS`, `NIFTYBEES.NS`).
- **Speech-to-Ledger Voice Logging:** Natural language voice command transcription in under 200 milliseconds.
- **Live Equity Market Tracking:**
  - Integrated via `yfinance` for real-time tickers (`RELIANCE.NS`, `TCS.NS`, `NIFTYBEES.NS`).
  - Tracks average buy price, quantity, current market valuation, and unearned profit/loss.
  - Interactive watchlist for monitoring market dip entry points.

> 🎙️ **Speaker Note (45 sec):**  
> *"SmartBudget bridges daily expense management with active wealth generation. Users can log expenses hands-free via voice, while simultaneously monitoring their Indian equity holdings and ETF portfolios in real-time."*

---

## SLIDE 7: Next Phase Architecture & Upcoming Modules

```mermaid
graph LR
    subgraph 1. Notification Parser
        A[Bank SMS / UPI Push] --> B[On-Device Regex & NLP]
        B --> C[Instant Auto-Debit Entry]
    end

    subgraph 2. Bank Statement OCR
        D[Bank e-Statement PDF] --> E[PyMuPDF & Tesseract OCR]
        E --> F[LLM Normalization to Ledger]
    end

    subgraph 3. Autonomous AI Investing
        G[Surplus Savings Sweeper] --> H[Algorithmic Risk Profiler]
        H --> I[Automated Index ETF Micro-SIP]
    end
```

### **The Next Generation Upgrades:**
1. **Background Notification Ingestion:** An on-device listener parses incoming bank SMS (HDFC, SBI, ICICI) and UPI push alerts (Google Pay, PhonePe) with 100% privacy preservation.
2. **Bank Statement PDF Parser:** Multi-page PDF extraction using `pdfplumber` and OCR to import and categorize 12 months of historical transactions in 5 seconds.
3. **AI-Driven Automated Share Market Investing:** Dynamically sweeps leftover monthly budget surplus into low-cost index ETFs through systematic dollar-cost averaging (DCA).

> 🎙️ **Speaker Note (45 sec):**  
> *"In our upcoming phase, manual tracking is eliminated entirely. SmartBudget will silently detect transactions from bank SMS and UPI push alerts, ingest complete PDF bank statements in seconds, and automatically route surplus savings into equity markets."*

---

## SLIDE 8: Security, Explainable AI (XAI) & Conclusion

### **Responsible AI & Project Milestones Summary**

- **Explainable AI (XAI):** Eliminating black-box distrust. Every financial suggestion is accompanied by its underlying mathematical formula.
- **Human-in-the-Loop (HITL):** The AI proposes and guides, but significant financial changes require explicit user authorization to prevent automation bias.
- **Enterprise-Grade Security:** Salted `bcrypt` password hashing, stateless JWT tokens, and multi-platform biometric privacy masking.

| Milestone | Status | Details |
| :--- | :---: | :--- |
| **Backend Engine** | ✅ Ready | FastAPI, SQLAlchemy, SQLite/MySQL, Swagger Docs at `/docs` |
| **Cross-Platform UI** | ✅ Ready | React Vite Web + Expo React Native Mobile |
| **AI Advisor & Voice** | ✅ Ready | Google Gemini API + Local Heuristic Engine + Web Speech |
| **Cloud Deployment** | ✅ Live | Public URL: `https://stay-worldwide-equivalent-phrase.trycloudflare.com` |

---

### **Thank You!**
**Ms. Pooja Tak Ma'am & Evaluation Committee**  
*Vivekananda Global University, Jaipur*  
**Q&A and Live Demonstration**

> 🎙️ **Speaker Note (30 sec):**  
> *"SmartBudget AI proves that modern artificial intelligence can democratize institutional-grade financial intelligence for everyone. Thank you, Pooja Ma'am, and we would now love to walk you through our live demonstration and answer any questions."*
