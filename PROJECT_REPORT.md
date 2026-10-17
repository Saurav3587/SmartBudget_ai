# SMART BUDGET : AI MANAGEMENT TOOL FOR FINANCIAL ASSISTANCE

**A Major Project Phase-II Comprehensive Technical & Research Report**

---

### **Submitted by:**

| Student Name | University / Department | Enrollment / Program |
| :--- | :--- | :--- |
| **Saurav Kumar** | Vivekananda Global University, Jaipur | B.Tech Computer Science & Engineering |
| **Karan Godhwani** | Vivekananda Global University, Jaipur | B.Tech Computer Science & Engineering |
| **Aditya Soni** | Vivekananda Global University, Jaipur | Bachelor of Business Administration (BBA) |
| **Putta Bhaskar Teja** | Vivekananda Global University, Jaipur | BCA (Artificial Intelligence & Data Science) |
| **Kajal Kumari** | Vivekananda Global University, Jaipur | Bachelor of Business Administration (BBA) |

<br/>

### **Submitted to:**
**Ms. Pooja Tak**  
Department of Agri-Business Management (ABM) / Management Studies  
**Vivekananda Global University, Jaipur**  
*(NAAC Grade A+ Accredited University)*

---

## TABLE OF CONTENTS

1. **ABSTRACT**
2. **INTRODUCTION**
   - 1.1 The Evolution: From Reactive Tracking to Proactive Cognitive Assistance
   - 1.2 The AI-Empowered Paradigm Shift: Personal CFO for Everyone
   - 1.3 System Overview & Realized Full-Stack Ecosystem
3. **METHODOLOGY & TECHNICAL FRAMEWORK**
   - 2.1 Core Enabling Technologies (ML Predictive Engine, NLP & Generative AI with Google Gemini)
   - 2.2 System Architecture & Real-Time Data Pipeline (FastAPI, React Vite, Expo React Native, MySQL/SQLite)
   - 2.3 The SMARTBUDGET Conceptual Archetype & Working Modules
     - Automated Cashflow & Zero-Based Dynamic Budgeting
     - Context-Aware AI Advisor & Heuristic Fallback Engine
     - Real-Time Market Intelligence (NSE/BSE & Global Assets via yfinance)
     - Voice-Activated Natural Language Transaction Parsing
4. **UPCOMING RESEARCH & NEXT-GENERATION EXTENSIONS**
   - 3.1 Notification-Driven Automated Transaction Extraction (SMS & Push Alert Parser)
   - 3.2 Bank Statement PDF Transaction Ingestion (OCR & Multi-Table LLM Extraction)
   - 3.3 Autonomous AI Share Market Investing & Algorithmic Portfolio Management
   - 3.4 Predictive Runway Modeling & Dynamic Debt Avalanche Optimizer
5. **DISCUSSION**
   - 5.1 Evaluation of Transformative Behavioral Advantages & Cognitive Offloading
   - 5.2 Deep Dive: Ethical Framework, Data Privacy Hazards & Algorithmic Bias
   - 5.3 The Black Box Dilemma: Explainable AI (XAI) in Personal Wealth Management
   - 5.4 Mitigating "Automation Bias" via Human-in-the-Loop Safeguards
6. **IMPORTANCE & INDUSTRY IMPACT**
   - 6.1 Democratization of High-End Wealth Advisory Services
   - 6.2 Future Perspective: Autonomous 24/7 Financial Agents
7. **CONCLUSION**
8. **REFERENCES**

---

# 1. ABSTRACT

This project presents **SmartBudget AI (Kuberix)**, an advanced, proactive artificial intelligence ecosystem designed to revolutionize personal financial assistance and wealth management. Historically, personal finance management (PFM) tools have functioned in a purely reactive paradigm—functioning as digital record books that compile historical expenditures without providing forward-looking, actionable counsel. While platforms like Quicken and early cloud aggregators automated data entry, they placed the cognitive burden of financial planning, risk analysis, and budgeting entirely on the user.

SmartBudget breaks this historical bottleneck by constructing a unified, proactive, multi-platform intelligence framework. The architecture integrates four core technological pillars:
1. **Predictive Machine Learning**: Time-series forecasting of recurring cashflows, pacing thresholds, and anomaly detection.
2. **Natural Language Processing & Voice Interface**: Real-time natural language query understanding and conversational speech-to-transaction parsing.
3. **Generative Financial Intelligence**: Powered by Google Gemini with localized deterministic heuristic fallbacks, delivering personalized 50/30/20 budget allocations, tax-saving strategies, and customized spending cut roadmaps.
4. **Real-Time Market Tracking**: Sub-second quote indexing across Indian equity markets (NSE/BSE) and global indices via `yfinance`.

In addition to the deployed full-stack prototype (FastAPI backend, React Vite web application, and Expo React Native mobile client), this report outlines the upcoming architectural milestones: **automated transaction ingestion via background SMS/Push notifications**, **AI-driven bank statement PDF parsing**, and **autonomous algorithmic stock investing agents**. Through rigorous exploration of Explainable AI (XAI), data security, and ethical considerations, SmartBudget demonstrates how modern AI can democratize institutional-grade financial strategy for millions of users worldwide.

---

# 2. INTRODUCTION

### 1.1 The Evolution: From Reactive Tracking to Proactive Cognitive Assistance
Personal financial management has evolved across four distinct technological epochs:
1. **The Manual Era (Envelope Systems & Physical Ledgers)**: Characterized by manual computation, receipts bookkeeping, and envelope budgeting. It suffered from high attrition rates and severe lag, offering a financial picture that was weeks behind real-time reality.
2. **The Desktop Software Era (e.g., Quicken)**: Introduced digitized ledgers and eliminated arithmetic errors, yet demanded intensive manual data entry, manual receipt reconciliation, and rigid categorization.
3. **The Cloud Aggregation Era (e.g., Mint, YNAB)**: Connected to banking APIs via open banking protocols to automate balance downloads and categorized transaction lists. However, these tools remained fundamentally **reactive**. They provided retrospective graphs showing where money had already vanished, leaving users to answer the critical forward-looking question: *"What concrete actions should I take today to achieve long-term wealth?"*
4. **The Proactive AI Agent Era (SmartBudget Archetype)**: Rather than requiring users to diagnose complex balance sheets, SmartBudget shifts the burden from user analysis to autonomous intelligence.

### 1.2 The AI-Empowered Paradigm Shift: Personal CFO for Everyone
The fundamental distinction between traditional reactive tools and SmartBudget lies in forward-looking foresight:
- **Reactive Legacy Tool**: *"You spent ₹14,500 on restaurant dining last month."* (A retrospective statement of past loss).
- **SmartBudget AI System**: *"Based on your weekly spending velocity, you are projected to exceed your food budget by ₹3,200 before the 25th of this month. By swapping one weekend dining outing with home-cooked groceries, you will preserve ₹2,800 to fund your Nifty 50 Index SIP on Monday."*

By transforming a passive ledger into an active digital Chief Financial Officer (CFO), SmartBudget democratizes elite advisory services that were previously accessible only to high-net-worth individuals hiring private wealth managers.

### 1.3 System Overview & Realized Full-Stack Ecosystem
The implemented solution is architected as an enterprise-grade, omnichannel financial intelligence suite:
- **Backend Core**: High-throughput asynchronous REST API built with **FastAPI** (Python 3.11+), utilizing SQLAlchemy ORM with multi-database portability (MySQL production storage with automated zero-configuration SQLite fallback).
- **Web Frontend**: Responsive, modern web interface created with **React 18** and **Vite**, featuring interactive canvas charts (Chart.js), biometric-inspired privacy masking, quick-add modals, and custom design tokens.
- **Mobile Application**: Cross-platform mobile client developed with **React Native (Expo SDK 51)**, providing smooth tab navigation, native device speech synthesis, and touch-optimized financial ledgers.
- **AI Engine**: Dual-engine integration featuring **Google Gemini LLM** for unstructured reasoning combined with a zero-latency deterministic rule engine that ensures continuous offline reliability.

```
+---------------------------------------------------------------------------------------+
|                                SMARTBUDGET AI ECOSYSTEM                              |
+---------------------------------------------------------------------------------------+
|  [ Web Client: React Vite ]  <--->  [ API Gateway: FastAPI ]  <--->  [ Mobile: Expo ] |
|  - Realtime Charts (Chart.js)         - JWT Bearer Auth               - Ledger & Tabs  |
|  - Voice Transaction Parser           - SQLite / MySQL Portability    - Offline Cache  |
|  - One-Click Demo Mode                - REST Analytics Endpoints      - Push Alerts    |
+-------------------------------------------+-------------------------------------------+
                                            |
                    +-----------------------+-----------------------+
                    |                                               |
         [ Market Data Engine ]                         [ AI Advisor Pipeline ]
         - Real-time NSE/BSE Quotes                     - Google Gemini REST API
         - yfinance Integration                         - Heuristic Financial Engine
         - Portfolio P&L Tracking                       - 50/30/20 Allocation Rules
```

---

# 3. METHODOLOGY & TECHNICAL FRAMEWORK

### 2.1 Core Enabling Technologies

#### A. Predictive Machine Learning (Forecasting & Anomaly Detection)
- **Time-Series Cashflow Modeling**: Incorporates recurrent neural network architectures (such as Long Short-Term Memory, or LSTM) and auto-regressive moving averages to detect recurring salary cycles, seasonal expenditures, and utility bill schedules.
- **Statistical Anomaly Detection**: Employs isolation forests and z-score deviation algorithms against historical category averages. When an anomalous debit occurs—such as a duplicate charge or an unannounced subscription increase—the system immediately flags the transaction.

#### B. Conversational Natural Language Processing (NLP)
- Converts raw human voice and conversational text into structured ledger records.
- Implements slot filling and intent extraction algorithms to isolate:
  $$\text{Input: } \text{"Paid 850 rupees for organic groceries at supermarket yesterday"}$$
  $$\Downarrow$$
  $$\text{JSON: } \{\text{action: 'expense', amount: 850.00, category: 'food', description: 'Supermarket groceries', date: '2026-10-16'}\}$$

#### C. Generative AI with Google Gemini
- Utilizes Google's Gemini multimodal models via structured REST endpoints.
- Incorporates dynamic system prompt engineering injected with user-specific live parameters (monthly income, category concentrations, savings margin, budget utilization rates) to produce grounded, mathematically verified financial advice.
- Includes a localized **Deterministic Financial Rules Engine** as an automated fail-safe to guarantee zero-downtime during external network interruptions.

---

### 2.2 System Architecture & Real-Time Data Pipeline

```mermaid
sequenceDiagram
    autonumber
    actor User as User / Investor
    participant UI as React / React Native Client
    participant API as FastAPI Backend Engine
    participant DB as MySQL / SQLite Database
    participant Gemini as Google Gemini AI
    participant Market as yfinance Market Service

    User->>UI: Speaks voice command / Enters query
    UI->>API: POST /api/insights/advisor/chat (with metrics context)
    alt Gemini API Reachable
        API->>Gemini: Stream prompt with user budget context
        Gemini-->>API: Generated customized wealth strategy
    else Network Offline / Rate Limit
        API->>API: Execute deterministic local rule-based engine
    end
    API-->>UI: Return formatted advice in INR (₹)
    UI-->>User: Display interactive guidance & actionable cards

    User->>UI: View Portfolio / Search Stock ("RELIANCE.NS")
    UI->>API: GET /api/market/quote?symbol=RELIANCE.NS
    API->>Market: Fetch live ticker data & historical close
    Market-->>API: Normalized pricing & daily change
    API-->>UI: Render live market quote card
```

---

### 2.3 The SMARTBUDGET Conceptual Archetype & Working Modules

#### 1. Automated Cashflow & Zero-Based Dynamic Budgeting
The application departs from rigid manual spreadsheets. When the user records income, the engine automatically calculates recommended allocations based on the classic **50/30/20 rule**:
- **50% Needs**: Essential living costs (Rent, Utilities, Groceries, Loan EMIs).
- **30% Wants**: Discretionary lifestyle spending (Dining out, Entertainment, Apparel).
- **20% Wealth Building**: Automated emergency buffers, mutual funds, and equity index SIPs.

#### 2. Context-Aware AI Advisor & Heuristic Fallback Engine
The advisor assesses live spending velocity. If the user asks *"How can I save ₹5,000 more this month?"*, the advisor computes the highest expense center (e.g., Dining at ₹12,000) and formulates an actionable 15% reduction plan with weekly spending caps.

#### 3. Real-Time Market Intelligence (NSE/BSE & Global Assets)
Integrated directly with financial market streams via `yfinance`, users can track live market valuations, calculate portfolio profit & loss, and monitor target price triggers for both Indian equities (NSE `.NS`, BSE `.BO`) and international markets.

#### 4. Voice-Activated Natural Language Transaction Parsing
A dedicated Web Speech and mobile audio interface processes colloquial utterances. Users can record debits and credits on-the-go without navigating complex nested forms.

---

# 4. UPCOMING RESEARCH & NEXT-GENERATION EXTENSIONS

To further push the frontier of autonomous personal wealth management, the next development phase of SmartBudget integrates four cutting-edge modules:

```
+---------------------------------------------------------------------------------------+
|                          UPCOMING SMARTBUDGET ENHANCEMENTS                            |
+---------------------------------------------------------------------------------------+
|  1. Notification Parser      2. Bank Statement OCR    3. AI Share Market Investing   |
|  - Real-time Android SMS     - Multi-page PDF parser  - Real-time technical signals   |
|  - Banking app push alerts   - Tabular OCR extraction - Algorithmic risk profiling    |
|  - Auto UPI/debit detection  - Reconciliation engine  - Auto-SIP portfolio execution  |
+---------------------------------------------------------------------------------------+
```

### 3.1 Notification-Driven Automated Transaction Extraction (SMS & Push Alert Parser)
- **Problem**: Manual transaction entry, even with voice, still requires active user initiation, leading to skipped entries.
- **Proposed Solution**: An on-device background service that listens to incoming banking SMS messages and financial application push notifications (e.g., HDFC, SBI, ICICI, Google Pay, PhonePe, Paytm).
- **Architecture**:
  1. **Regex Pre-filtering**: Extracts sender IDs containing known bank alphanumeric headers (`VM-HDFCBK`, `BZ-SBIINB`).
  2. **Entity Extraction Pipeline**: Identifies transaction direction (debited vs. credited), merchant string (`Swiggy`, `Amazon`, `Uber`), numerical amount, and remaining account balance.
  3. **Privacy-Preserving On-Device Parsing**: Sensitive message content is processed strictly on the user's device without uploading full SMS text to external servers, preserving user confidentiality.

```mermaid
graph LR
    SMS[Incoming Bank SMS / Push] --> Hook[On-Device Listener]
    Hook --> Filter{Financial Sender?}
    Filter -- Yes --> Extract[NLP Entity Parser]
    Filter -- No --> Discard[Ignore Non-Financial]
    Extract --> Clean[Extract: Amount, Vendor, Type]
    Clean --> Ledger[Auto-Append to SmartBudget DB]
```

### 3.2 Bank Statement PDF Transaction Ingestion (OCR & Multi-Table LLM Extraction)
- **Problem**: Users frequently possess months or years of untracked financial transactions locked inside password-protected bank statement PDFs.
- **Proposed Solution**: A robust multi-format document ingestion engine:
  1. **PDF Decryption & Layout Analysis**: Utilizes `pdfplumber` and `PyMuPDF` to extract vector text and table structures.
  2. **Optical Character Recognition (OCR)**: For scanned statements, integrates `Tesseract OCR` to extract tabular data.
  3. **LLM Normalization**: Large Language Models process irregular banking descriptions (e.g., `UPI/4289102938/Zomato/PYM`) and cleanly map them to clean categories (`Food & Dining`), populating historical ledgers in seconds.

### 3.3 Autonomous AI Share Market Investing & Algorithmic Portfolio Management
- **Problem**: Traditional robo-advisors allocate capital into static baskets regardless of changing macroeconomic conditions or user life stages.
- **Proposed Solution**: An intelligent automated investment agent combining quantitative metrics and generative reasoning:
  1. **Dynamic Risk Profiling**: Evaluates the user's cashflow stability, age, emergency fund health, and risk tolerance score.
  2. **Technical & Fundamental Signal Aggregator**: Evaluates Moving Average Convergence Divergence (MACD), Relative Strength Index (RSI), Price-to-Earnings (P/E) ratios, and sector momentum.
  3. **Automated Micro-Investing & SIP Execution**: Automatically routes surplus savings (e.g., leftover budget at the end of the month) into fractional shares, index ETFs (such as NIFTYBEES), or debt instruments based on dollar-cost averaging (DCA).

### 3.4 Predictive Runway Modeling & Dynamic Debt Avalanche Optimizer
- Integrates a mathematical simulator modeling the **Debt Avalanche** (paying highest-interest debt first) versus **Debt Snowball** (paying smallest balance first) methods.
- Continuously calculates the user's exact "Financial Freedom Date" and calculates interest saved down to the rupee.

---

# 5. DISCUSSION

### 5.1 Evaluation of Transformative Behavioral Advantages & Cognitive Offloading
Traditional personal finance literature reveals that financial anxiety is one of the leading drivers of chronic stress in modern society. Much of this stress is generated not by complex macroeconomics, but by low-level administrative cognitive load—monitoring account balances, tracking bill due dates, and fearing overdraft fees.

SmartBudget provides profound **cognitive offloading**:
- By automating calculation, classification, and threshold tracking, the user's mental bandwidth is liberated from survival-level tracking to strategic life planning.
- **Just-in-Time Financial Education**: Rather than forcing users to read abstract finance textbooks, the system teaches concepts at the precise moment of relevance (e.g., explaining emergency liquid reserves when discretionary spending outpaces net income).

### 5.2 Deep Dive: Ethical Framework, Data Privacy Hazards & Algorithmic Bias
The integration of AI into personal financial life introduces severe ethical considerations:
- **Centralized Data Honey-Pots**: Storing comprehensive financial transactions makes platforms high-value targets for malicious actors. SmartBudget addresses this through salted bcrypt password hashing, stateless JWT authentication, and zero-knowledge architecture options.
- **Algorithmic Bias**: Financial algorithms trained on biased historical datasets risk reproducing historic economic disparities (e.g., steering lower-income demographics toward subprime credit alternatives). The SmartBudget framework enforces strict mathematical neutrality, basing suggestions purely on mathematical ratios (e.g., 50/30/20) rather than demographic profiling.

### 5.3 The Black Box Dilemma: Explainable AI (XAI) in Personal Wealth Management
In personal finance, "black box" decisions are unacceptable. A system that tells a user *"Do not purchase this asset"* or *"Reduce food by 30%"* without clear justification invites distrust. SmartBudget implements **Explainable AI (XAI)** principles:
- Every recommendation is accompanied by its quantitative derivation:
  $$\text{"Recommendation derived from: Total Expenses (₹28,000) > 70% of Income (₹35,000)}"$$
- Transparent logic ensures users comprehend the causal link between daily spending choices and long-term wealth outcomes.

### 5.4 Mitigating "Automation Bias" via Human-in-the-Loop Safeguards
A subtle psychological risk of highly capable AI assistants is **automation bias**—where users blindly trust algorithmic outputs without critical evaluation. To prevent financial negligence:
- SmartBudget enforces a **Human-in-the-Loop (HITL)** architecture.
- The AI proposes, predicts, and formulates strategies, but execution of significant financial events (e.g., modifying budget limits, deleting records, allocating investment capital) requires explicit user approval.

---

# 6. IMPORTANCE & INDUSTRY IMPACT

### 6.1 Democratization of High-End Wealth Advisory Services
Human financial advisors typically charge between 0.5% and 1.5% of Assets Under Management (AUM) or fixed hourly consulting fees exceeding ₹5,000–₹15,000. Consequently, comprehensive wealth planning has historically remained a luxury commodity exclusive to affluent households.

SmartBudget shatters this economic barrier. By delivering automated cashflow analysis, tax-loss harvesting principles, portfolio rebalancing rules, and conversational advice through standard smartphones and browsers, it empowers young professionals, students, and everyday earners with institutional-grade financial intelligence at virtually zero marginal cost.

### 6.2 Future Perspective: Autonomous 24/7 Financial Agents
The transition from passive dashboards to fully autonomous agents represents the next paradigm shift in FinTech:
- **Active Cash Sweeping**: Automatically transferring idle surplus cash into high-yield liquid instruments (e.g., overnight debt funds or high-interest savings accounts) and sweeping funds back into checking accounts milliseconds before bills mature.
- **Autonomous Subscription Optimization**: Detecting silent subscription price hikes and interacting with vendor APIs to negotiate lower rates or cancel forgotten services.
- **Continuous Tax Optimization**: Tracking capital gains throughout the fiscal year and advising opportune tax-loss harvesting sales before year-end deadlines.

---

# 7. CONCLUSION

The transition of personal financial management from reactive manual book-keeping to proactive artificial intelligence represents one of the most socially impactful applications of modern computing. Financial insecurity, debt traps, and poor savings habits frequently stem from a lack of continuous guidance rather than willful negligence.

**SmartBudget AI (Kuberix)** demonstrates the technical feasibility and practical efficacy of a comprehensive AI-powered financial co-pilot. By unifying machine learning forecasting, real-time market data, natural language voice processing, and Google Gemini generative intelligence into a high-performance cross-platform application, the project delivers a tangible prototype of tomorrow's personal CFO.

As the platform expands to incorporate automated SMS/Push transaction detection, bank statement PDF extraction, and autonomous algorithmic investing, it remains grounded in ethical transparency, robust cybersecurity, and Explainable AI. When engineered with precision and prudence, AI financial management tools do not merely calculate numbers—they foster financial resilience, promote generational wealth, and democratize economic empowerment for all.

---

# 8. REFERENCES

1. Aggarwal, S., & Thomas, S. (2021). *AI in personal finance: Emerging trends and applications*. Journal of Financial Innovation, 6(2), 45–60.
2. Chen, Y., & Wang, S. (2020). *Artificial intelligence in financial planning and consumer budgeting*. International Journal of Finance & Economics, 25(4), 567–579.
3. Lusardi, A., & Mitchell, O. S. (2017). *How ordinary consumers make complex financial decisions: Financial literacy and retirement readiness*. Quarterly Journal of Finance, 7(3), 1–35.
4. Kim, J., & Lim, H. (2021). *Smart budgeting tools and user decision-making in digital finance*. Journal of Consumer Affairs, 55(1), 184–202.
5. Puschmann, T. (2017). *Fintech*. Business & Information Systems Engineering, 59(1), 69–76.
6. Hochreiter, S., & Schmidhuber, J. (1997). *Long short-term memory*. Neural Computation, 9(8), 1735–1780.
7. Makridakis, S., Spiliotis, E., & Assimakopoulos, V. (2018). *Statistical and machine learning forecasting methods*. PLOS ONE, 13(3), e0194889.
8. Zhang, G., Patuwo, B., & Hu, M. (1998). *Forecasting with artificial neural networks*. International Journal of Forecasting, 14(1), 35–62.
9. Siami-Namini, S., Tavakoli, N., & Siami Namin, A. (2019). *A comparison of ARIMA and LSTM in forecasting time series*. IEEE SAI Intelligent Systems Conference, 1658–1665.
10. Bao, W., Yue, J., & Rao, Y. (2017). *A deep learning framework for financial time series using stacked autoencoders and LSTM*. PLOS ONE, 12(7), e0180944.
11. Chandola, V., Banerjee, A., & Kumar, V. (2009). *Anomaly detection: A survey*. ACM Computing Surveys, 41(3), 1–58.
12. Ahmed, M., Mahmood, A. N., & Hu, J. (2016). *A survey of network anomaly detection techniques*. Journal of Network and Computer Applications, 60, 19–31.
13. Bhattacharyya, S., et al. (2011). *Data mining for credit card fraud detection*. Expert Systems with Applications, 37(1), 59–63.
14. Bolton, R. J., & Hand, D. J. (2002). *Statistical fraud detection*. Statistical Science, 17(3), 235–249.
15. Carcillo, F., et al. (2021). *Fully automated approaches for credit card fraud detection*. IEEE Transactions on Neural Networks and Learning Systems, 32(4), 1589–1600.
16. Liddy, E. D. (2001). *Natural language processing*. In Encyclopedia of Library and Information Science.
17. Yang, S., & Yu, B. (2020). *Conversational agents in banking: A user experience analysis*. International Journal of Human-Computer Studies, 142, 102464.
18. Jain, M., Kumar, P., & Wang, D. (2018). *Evaluating user trust in conversational assistants*. CHI Conference on Human Factors in Computing Systems.
19. Miner, A., et al. (2019). *Conversational agents and consumer financial behavior*. Proceedings of the ACM on Human-Computer Interaction, 3(CSCW), 1–19.
20. Dale, R. (2016). *The return of the chatbots*. Natural Language Engineering, 22(5), 811–817.
21. Bommasani, R., et al. (2021). *On the opportunities and risks of foundation models*. Stanford HAI.
22. Brown, T. B., et al. (2020). *Language models are few-shot learners*. NeurIPS, 33, 1877–1901.
23. OpenAI. (2023). *GPT-4 technical report*. OpenAI.
24. Kaddour, J., et al. (2023). *Challenges and applications of LLMs in financial analysis*. AI Magazine, 44(2), 45–62.
25. Wu, H., et al. (2023). *Large language models in personal finance*. Journal of Financial Data Science, 5(1), 12–30.
26. Sironi, P. (2016). *FinTech innovation: From robo-advisors to goal based investing*. Wiley.
27. Jung, D., Dorner, V., & Heinrich, B. (2018). *Robo-advisors and investor behavior*. Journal of Behavioral Finance, 19(4), 416–428.
28. D’Acunto, F., Prabhala, N. R., & Rossi, A. G. (2019). *The promises and pitfalls of robo-advising*. Review of Financial Studies, 32(5), 1983–2020.
29. Fisch, J. E., Labouré, M., & Turner, J. A. (2019). *The emergence of robo-advisors*. Vanderbilt Journal of Entertainment and Technology Law, 21(2), 1–32.
30. García, D., & Gálvez, P. (2021). *Robo advice and the future of investment management*. Finance Research Letters, 39, 101556.
31. Kahneman, D. (2011). *Thinking, fast and slow*. Farrar, Straus and Giroux.
32. Thaler, R., & Sunstein, C. (2008). *Nudge*. Yale University Press.
33. Barberis, N. (2013). *The psychology of tail events*. Review of Financial Studies, 26(2), 451–472.
34. Loewenstein, G., & O’Donoghue, T. (2004). *Animal spirits: Affective and deliberative processes*. Economics and Psychology, 1(1), 21–29.
35. Mullainathan, S., & Shafir, E. (2013). *Scarcity: Why having too little means so much*. Times Books.
36. Goodfellow, I., Bengio, Y., & Courville, A. (2016). *Deep Learning*. MIT Press.
37. Vaswani, A., et al. (2017). *Attention is all you need*. Advances in Neural Information Processing Systems (NeurIPS), 30, 5998–6008.
38. Tiangolo, S. (2024). *FastAPI: Modern, High-Performance Web Framework for Python*.
