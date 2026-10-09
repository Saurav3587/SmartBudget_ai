# Kuberix AI - React Frontend

This is the React + TypeScript frontend for **Kuberix AI**, recreating the original phone-first light mode experience with pixel-perfect fidelity.

## Features & Screens

- **Authentication Screen**: Segmented tabs for Sign In / Sign Up, Instant Live Preview / Demo Mode, and security badge footer.
- **Top App Bar**: Dynamic greeting, user profile avatar, AI Advisor trigger, and Voice Assistant trigger.
- **Home Dashboard**:
  - Hero Smart Wallet card with eye toggle for balance concealment, cardholder badge, and chip.
  - 3-column financial health strip: Total Income, Total Expenses, and Net Savings Rate.
  - Monthly Budget & Limits meter with live progress bar and status tags.
  - AI Spending Advisor insights card.
  - Recent expenses feed with live category icons and delete triggers.
- **Analytics & Trends**:
  - 2x2 metric performance grid (Avg Expense, Monthly Burn, Savings Target, Highest Category).
  - Category breakdown meter bars with real-time percentage indicators.
- **All Activity / Ledger**:
  - Summary strip of net transactions.
  - Segmented filters (`All`, `Income`, `Expenses`).
  - Search input for instant filtering.
  - Complete chronologically ordered transaction list with delete capability.
- **Smart Invest AI**:
  - VIP Access / Waitlist card with animated badge and perks overview.
- **Floating Bottom Navigation Dock**:
  - Tabs: Home, Analytics, Center FAB Quick Add, Activity Ledger, Smart Invest.
- **Full Set of Interactive Modals**:
  - Quick Add Choice Sheet (Income vs. Expense)
  - Log Income Modal
  - Log Expense Modal
  - Edit / Delete Expense Modal
  - Monthly Budget Settings Modal
  - User Profile & Settings Modal
  - Kuberix AI Advisor Interactive Chat Modal
  - Voice Command Assistant Modal

## Design System

- **Palette**: Warm ivory / cream canvas (`#f8f6f0`), crisp white cards (`#ffffff`), warm amber gold accent (`#d97706`), deep slate typography (`#1e293b`), emerald green inflows, and crimson outflows.
- **Typography**: Plus Jakarta Sans, Inter, JetBrains Mono.
- **Styles**: Reuses the design system in [src/style.css](file:///d:/SmartBudget_ai/frontend-react/src/style.css).

## Running the Application

### Development (Vite Dev Server)
```bash
npm run dev
```
Runs at `http://localhost:3000` with API proxy forwarding `/api` to `http://localhost:8000`.

### Production Build
```bash
npm run build
```
Builds the bundle into `dist/`. The FastAPI backend in `backend/app/main.py` automatically serves `frontend-react/dist` when available.
