import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';

export interface HoldingItem {
  id: number;
  user_id: string;
  asset_name: string;
  asset_symbol: string;
  asset_type: string;
  asset_currency?: string;
  quantity: number;
  average_buy_price: number;
  created_at: string;
}

export interface WatchlistItem {
  id: number;
  user_id: string;
  asset_name: string;
  asset_type: string;
  asset_symbol: string | null;
  created_at: string;
}

interface MarketSearchResult {
  symbol: string;
  name: string;
  type: string;
  exchange: string;
}

interface MarketQuote {
  symbol: string;
  name: string;
  price: number;
  previous_close: number;
  change: number;
  change_percent: number;
  high?: number | null;
  low?: number | null;
  currency: string;
  exchange: string;
  fetched_at?: string;
}

interface PortfolioSectionProps {
  monthlyExpenses: number;
  totalSavings: number;
  isBalanceHidden: boolean;
  getToken: () => string | null;
  onUnauthorized: () => void;
  onShowToast: (message: string) => void;
  onBackHome: () => void;
}

function formatMoney(amount: number, currency = 'INR', hidden = false): string {
  if (hidden) return '••••';
  const safe = Number.isFinite(amount) ? amount : 0;
  const upper = currency.toUpperCase();
  if (upper === 'INR') {
    return `₹${safe.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  }
  if (upper === 'USD') {
    return `$${safe.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  }
  return `${upper} ${safe.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function inferAssetType(rawType?: string): string {
  const upper = (rawType || '').toUpperCase();
  if (upper.includes('ETF')) return 'ETF';
  if (upper.includes('MUTUAL')) return 'Mutual Fund';
  return 'Stock';
}

function readDetailMessage(body: unknown, fallback: string): string {
  if (body && typeof body === 'object' && 'detail' in body) {
    const detail = (body as { detail?: unknown }).detail;
    if (typeof detail === 'string' && detail.trim()) return detail;
  }
  return fallback;
}

export const PortfolioSection: React.FC<PortfolioSectionProps> = ({
  monthlyExpenses,
  totalSavings,
  isBalanceHidden,
  getToken,
  onUnauthorized,
  onShowToast,
  onBackHome,
}) => {
  const [holdings, setHoldings] = useState<HoldingItem[]>([]);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [loadingPortfolio, setLoadingPortfolio] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [quotesBySymbol, setQuotesBySymbol] = useState<Record<string, MarketQuote>>({});
  const [refreshingQuotes, setRefreshingQuotes] = useState(false);

  // Market search & selected quote inspection
  const [marketQuery, setMarketQuery] = useState('');
  const [searchResults, setSearchResults] = useState<MarketSearchResult[]>([]);
  const [searchingMarket, setSearchingMarket] = useState(false);
  const [activeQuote, setActiveQuote] = useState<MarketQuote | null>(null);
  const [loadingQuote, setLoadingQuote] = useState(false);

  // Add Holding drawer state
  const [showAddHolding, setShowAddHolding] = useState(false);
  const [holdingSymbol, setHoldingSymbol] = useState('');
  const [holdingName, setHoldingName] = useState('');
  const [holdingType, setHoldingType] = useState('Stock');
  const [holdingCurrency, setHoldingCurrency] = useState('INR');
  const [holdingQty, setHoldingQty] = useState('');
  const [holdingAvgPrice, setHoldingAvgPrice] = useState('');
  const [savingHolding, setSavingHolding] = useState(false);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  // Edit Holding inline state
  const [editingHoldingId, setEditingHoldingId] = useState<number | null>(null);
  const [editQty, setEditQty] = useState('');
  const [editPrice, setEditPrice] = useState('');

  // Add Watchlist inline state
  const [showAddWatchlist, setShowAddWatchlist] = useState(false);
  const [wlName, setWlName] = useState('');
  const [wlType, setWlType] = useState('Stock');
  const [wlSymbol, setWlSymbol] = useState('');
  const [savingWatchlist, setSavingWatchlist] = useState(false);

  const authFetch = useCallback(
    async (url: string, init?: RequestInit): Promise<Response | null> => {
      const token = getToken();
      if (!token) {
        onUnauthorized();
        return null;
      }
      const res = await fetch(url, {
        ...init,
        headers: {
          ...(init?.headers || {}),
          Authorization: `Bearer ${token}`,
        },
      });
      if (res.status === 401) {
        onUnauthorized();
        return null;
      }
      return res;
    },
    [getToken, onUnauthorized],
  );

  const fetchQuoteForSymbol = useCallback(
    async (rawSymbol: string, setActive = false): Promise<MarketQuote | null> => {
      const symbol = rawSymbol.trim().toUpperCase();
      if (!symbol) return null;
      if (setActive) setLoadingQuote(true);
      try {
        const res = await authFetch(`/api/market/quote?symbol=${encodeURIComponent(symbol)}`);
        if (!res || !res.ok) {
          if (setActive) {
            const err = res ? await res.json().catch(() => ({})) : {};
            onShowToast(readDetailMessage(err, `No quote found for ${symbol}`));
          }
          return null;
        }
        const quote = (await res.json()) as MarketQuote;
        setQuotesBySymbol((prev) => ({ ...prev, [quote.symbol]: quote }));
        if (setActive) setActiveQuote(quote);
        return quote;
      } catch {
        if (setActive) onShowToast('Unable to fetch market quote right now');
        return null;
      } finally {
        if (setActive) setLoadingQuote(false);
      }
    },
    [authFetch, onShowToast],
  );

  const refreshPortfolio = useCallback(
    async (signal?: { cancelled: boolean }) => {
      setLoadError(null);
      try {
        const [holdRes, wlRes] = await Promise.all([
          authFetch('/api/holdings/'),
          authFetch('/api/watchlist/'),
        ]);
        if (signal?.cancelled) return;
        let failed = false;
        if (holdRes && holdRes.ok) {
          const rows = (await holdRes.json()) as HoldingItem[];
          setHoldings(Array.isArray(rows) ? rows : []);
        } else if (holdRes) {
          failed = true;
        }
        if (wlRes && wlRes.ok) {
          const rows = (await wlRes.json()) as WatchlistItem[];
          setWatchlist(Array.isArray(rows) ? rows : []);
        } else if (wlRes) {
          failed = true;
        }
        if (failed) {
          setLoadError('Some portfolio data could not be loaded right now.');
        }
      } catch {
        if (!signal?.cancelled) {
          setLoadError('Could not reach the server to load your portfolio.');
          onShowToast('Could not load portfolio right now');
        }
      } finally {
        if (!signal?.cancelled) setLoadingPortfolio(false);
      }
    },
    [authFetch, onShowToast],
  );

  useEffect(() => {
    const signal = { cancelled: false };
    const timerId = window.setTimeout(() => {
      void refreshPortfolio(signal);
    }, 0);
    return () => {
      signal.cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [refreshPortfolio]);

  const handleRefreshAllQuotes = async () => {
    const symbols = Array.from(
      new Set([
        ...holdings.map((h) => h.asset_symbol),
        ...watchlist.map((w) => w.asset_symbol || '').filter(Boolean),
      ]),
    );
    if (symbols.length === 0) {
      onShowToast('Add a holding or ticker symbol first to refresh quotes');
      return;
    }
    setRefreshingQuotes(true);
    try {
      const settled = await Promise.all(symbols.map((sym) => fetchQuoteForSymbol(sym, false)));
      const loadedCount = settled.filter(Boolean).length;
      onShowToast(
        loadedCount > 0
          ? `Updated ${loadedCount} live quote${loadedCount === 1 ? '' : 's'}`
          : 'Live quotes unavailable right now',
      );
    } finally {
      setRefreshingQuotes(false);
    }
  };

  const handleMarketSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = marketQuery.trim();
    if (q.length < 2) {
      onShowToast('Enter at least 2 characters to search tickers');
      return;
    }
    setSearchingMarket(true);
    try {
      const res = await authFetch(`/api/market/search?q=${encodeURIComponent(q)}`);
      if (!res) return;
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        onShowToast(readDetailMessage(err, 'Market search unavailable right now'));
        return;
      }
      const items = (await res.json()) as MarketSearchResult[];
      setSearchResults(Array.isArray(items) ? items : []);
      if (!Array.isArray(items) || items.length === 0) {
        onShowToast(`No symbols matching "${q}"`);
      }
    } catch {
      onShowToast('Market search temporarily unavailable');
    } finally {
      setSearchingMarket(false);
    }
  };

  const handleAddHolding = async (e: React.FormEvent) => {
    e.preventDefault();
    const symbol = holdingSymbol.trim().toUpperCase();
    const name = holdingName.trim();
    const quantity = Number(holdingQty);
    const averageBuyPrice = Number(holdingAvgPrice);
    if (!symbol || !name || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(averageBuyPrice) || averageBuyPrice <= 0) {
      onShowToast('Enter symbol, name, quantity > 0, and buy price > 0');
      return;
    }
    setSavingHolding(true);
    try {
      const res = await authFetch('/api/holdings/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          asset_symbol: symbol,
          asset_name: name,
          asset_type: holdingType,
          asset_currency: holdingCurrency,
          quantity,
          average_buy_price: averageBuyPrice,
        }),
      });
      if (!res) return;
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        onShowToast(readDetailMessage(err, 'Could not add holding'));
        return;
      }
      const created = (await res.json()) as HoldingItem;
      setHoldings((prev) => [created, ...prev]);
      setHoldingSymbol('');
      setHoldingName('');
      setHoldingCurrency('INR');
      setHoldingQty('');
      setHoldingAvgPrice('');
      setShowAddHolding(false);
      onShowToast(`Added ${created.asset_symbol} to portfolio`);
    } catch {
      onShowToast('Unable to save holding');
    } finally {
      setSavingHolding(false);
    }
  };

  const handleSaveEditHolding = async (id: number) => {
    const quantity = Number(editQty);
    const averageBuyPrice = Number(editPrice);
    if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(averageBuyPrice) || averageBuyPrice <= 0) {
      onShowToast('Quantity and buy price must be greater than 0');
      return;
    }
    try {
      const res = await authFetch(`/api/holdings/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quantity, average_buy_price: averageBuyPrice }),
      });
      if (!res) return;
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        onShowToast(readDetailMessage(err, 'Could not update holding'));
        return;
      }
      const updated = (await res.json()) as HoldingItem;
      setHoldings((prev) => prev.map((h) => (h.id === id ? updated : h)));
      setEditingHoldingId(null);
      onShowToast(`Updated ${updated.asset_symbol}`);
    } catch {
      onShowToast('Unable to update holding');
    }
  };

  const handleDeleteHolding = async (item: HoldingItem) => {
    try {
      const res = await authFetch(`/api/holdings/${item.id}`, { method: 'DELETE' });
      if (!res || !res.ok) {
        onShowToast('Could not remove holding');
        return;
      }
      setHoldings((prev) => prev.filter((h) => h.id !== item.id));
      setConfirmDeleteKey(null);
      onShowToast(`Removed ${item.asset_symbol}`);
    } catch {
      onShowToast('Unable to remove holding');
    }
  };

  const handleAddToWatchlist = async (
    assetName: string,
    assetType: string,
    assetSymbol: string | null,
  ) => {
    const cleanName = assetName.trim();
    if (!cleanName) {
      onShowToast('Asset name is required');
      return;
    }
    setSavingWatchlist(true);
    try {
      const res = await authFetch('/api/watchlist/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          asset_name: cleanName,
          asset_type: assetType.trim() || 'Stock',
          asset_symbol: assetSymbol ? assetSymbol.trim().toUpperCase() : null,
        }),
      });
      if (!res) return;
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        onShowToast(readDetailMessage(err, 'Could not add to watchlist'));
        return;
      }
      const data = (await res.json()) as { item?: WatchlistItem };
      if (data.item) {
        setWatchlist((prev) => [data.item!, ...prev]);
      } else {
        void refreshPortfolio();
      }
      setWlName('');
      setWlSymbol('');
      setShowAddWatchlist(false);
      onShowToast(`${cleanName} added to watchlist`);
    } catch {
      onShowToast('Unable to save watchlist asset');
    } finally {
      setSavingWatchlist(false);
    }
  };

  const handleDeleteWatchlist = async (item: WatchlistItem) => {
    try {
      const res = await authFetch(`/api/watchlist/${item.id}`, { method: 'DELETE' });
      if (!res || !res.ok) {
        onShowToast('Could not remove asset from watchlist');
        return;
      }
      setWatchlist((prev) => prev.filter((w) => w.id !== item.id));
      setConfirmDeleteKey(null);
      onShowToast(`Removed ${item.asset_name}`);
    } catch {
      onShowToast('Unable to remove watchlist item');
    }
  };

  const summary = useMemo(() => {
    const byCurrency: Record<string, { invested: number; liveValue: number; pricedHoldings: number; totalHoldings: number; currencyMismatch: boolean }> = {};
    holdings.forEach((h) => {
      const q = quotesBySymbol[h.asset_symbol];
      const baseCurrency = (h.asset_currency || q?.currency || 'INR').toUpperCase();
      if (!byCurrency[baseCurrency]) {
        byCurrency[baseCurrency] = { invested: 0, liveValue: 0, pricedHoldings: 0, totalHoldings: 0, currencyMismatch: false };
      }
      byCurrency[baseCurrency].totalHoldings += 1;
      const cost = h.quantity * h.average_buy_price;
      byCurrency[baseCurrency].invested += cost;
      if (q && Number.isFinite(q.price)) {
        if ((q.currency || baseCurrency).toUpperCase() === baseCurrency) {
          byCurrency[baseCurrency].liveValue += h.quantity * q.price;
          byCurrency[baseCurrency].pricedHoldings += 1;
        } else {
          byCurrency[baseCurrency].liveValue += cost;
          byCurrency[baseCurrency].currencyMismatch = true;
        }
      } else {
        byCurrency[baseCurrency].liveValue += cost;
      }
    });

    const currencyEntries = Object.entries(byCurrency).map(([currency, stats]) => {
      const pnl = stats.liveValue - stats.invested;
      const pnlPct = stats.invested > 0 ? (pnl / stats.invested) * 100 : 0;
      return { currency, ...stats, pnl, pnlPct };
    });

    const sixMonthTarget = monthlyExpenses > 0 ? monthlyExpenses * 6 : 0;
    const reserveCoveragePct = sixMonthTarget > 0 ? Math.min(100, Math.max(0, Math.round((totalSavings / sixMonthTarget) * 100))) : null;
    const hasRefreshableSymbol =
      holdings.some((h) => Boolean(h.asset_symbol)) || watchlist.some((w) => Boolean(w.asset_symbol));

    return { currencyEntries, sixMonthTarget, reserveCoveragePct, hasRefreshableSymbol };
  }, [holdings, watchlist, quotesBySymbol, monthlyExpenses, totalSavings]);

  return (
    <>
      {/* TOP PORTFOLIO SUMMARY */}
      <section className="portfolio-card">
        <div className="portfolio-card-header">
          <div>
            <span className="portfolio-kicker">Ledger &amp; Assets</span>
            <h1 className="portfolio-title">Portfolio &amp; Watchlist</h1>
          </div>
          <button
            type="button"
            className="portfolio-ghost-btn"
            onClick={() => void handleRefreshAllQuotes()}
            disabled={refreshingQuotes || !summary.hasRefreshableSymbol}
            title="Refresh live market quotes"
          >
            <RefreshCw size={14} className={refreshingQuotes ? 'portfolio-spin' : ''} />
            <span>{refreshingQuotes ? 'Updating...' : 'Refresh Quotes'}</span>
          </button>
        </div>

        <div className="portfolio-metrics-grid">
          <div className="portfolio-metric-box">
            <span className="portfolio-metric-label">Invested Cost</span>
            {summary.currencyEntries.length === 0 ? (
              <strong className="portfolio-metric-value">{formatMoney(0, 'INR', isBalanceHidden)}</strong>
            ) : (
              summary.currencyEntries.map((entry) => (
                <strong key={`inv-${entry.currency}`} className="portfolio-metric-value">
                  {formatMoney(entry.invested, entry.currency, isBalanceHidden)}
                </strong>
              ))
            )}
          </div>
          <div className="portfolio-metric-box">
            <span className="portfolio-metric-label">
              {summary.currencyEntries.some((e) => e.pricedHoldings > 0 && e.pricedHoldings === e.totalHoldings)
                ? 'Current Value'
                : summary.currencyEntries.some((e) => e.pricedHoldings > 0)
                  ? 'Est. Value (partial)'
                  : 'Cost Basis'}
            </span>
            {summary.currencyEntries.length === 0 ? (
              <strong className="portfolio-metric-value">{formatMoney(0, 'INR', isBalanceHidden)}</strong>
            ) : (
              summary.currencyEntries.map((entry) => (
                <strong key={`val-${entry.currency}`} className="portfolio-metric-value">
                  {formatMoney(entry.liveValue, entry.currency, isBalanceHidden)}
                  {entry.pricedHoldings > 0 && entry.pricedHoldings < entry.totalHoldings
                    ? ` (${entry.pricedHoldings}/${entry.totalHoldings})`
                    : ''}
                </strong>
              ))
            )}
          </div>
          <div className="portfolio-metric-box">
            <span className="portfolio-metric-label">Unrealized P&amp;L</span>
            {summary.currencyEntries.length === 0 || summary.currencyEntries.every((e) => e.pricedHoldings === 0) ? (
              <strong className="portfolio-metric-value">
                {isBalanceHidden ? '••••' : 'Tap Refresh'}
              </strong>
            ) : (
              summary.currencyEntries.map((entry) => (
                <strong
                  key={`pnl-${entry.currency}`}
                  className={`portfolio-metric-value ${
                    entry.pricedHoldings === 0 ? '' : entry.pnl >= 0 ? 'is-positive' : 'is-negative'
                  }`}
                >
                  {isBalanceHidden
                    ? '••••'
                    : entry.pricedHoldings === 0
                      ? entry.currencyMismatch
                        ? `${entry.currency} mismatch`
                        : '—'
                      : `${entry.pnl >= 0 ? '+' : ''}${formatMoney(entry.pnl, entry.currency)} (${entry.pnlPct >= 0 ? '+' : ''}${entry.pnlPct.toFixed(1)}%)`}
                </strong>
              ))
            )}
          </div>
        </div>

        <div className="portfolio-reserve-bar">
          <div className="portfolio-reserve-row">
            <span>6-Month Emergency Reserve Benchmark</span>
            <strong>
              {summary.reserveCoveragePct !== null
                ? `${summary.reserveCoveragePct}% covered`
                : 'Add expenses to calculate'}
            </strong>
          </div>
          <div className="portfolio-progress-track">
            <div
              className="portfolio-progress-fill"
              style={{ width: `${summary.reserveCoveragePct ?? 0}%` }}
            />
          </div>
          <span className="portfolio-reserve-caption">
            {summary.reserveCoveragePct !== null
              ? `Net savings ${formatMoney(totalSavings, 'INR', isBalanceHidden)} vs ${formatMoney(summary.sixMonthTarget, 'INR', isBalanceHidden)} 6-mo target`
              : 'Track monthly expenses on Home to benchmark your emergency fund.'}
          </span>
        </div>
      </section>

      {/* MARKET SEARCH & LIVE QUOTE CARD */}
      <section className="portfolio-card">
        <div className="portfolio-section-head">
          <h2>Market Lookup</h2>
          <span className="portfolio-muted-note">NSE / BSE / Global</span>
        </div>

        <form className="portfolio-search-row" onSubmit={(e) => void handleMarketSearch(e)}>
          <div className="portfolio-input-wrap">
            <Search size={15} />
            <input
              type="text"
              value={marketQuery}
              onChange={(e) => setMarketQuery(e.target.value)}
              placeholder="Search RELIANCE, TCS, INFY, AAPL..."
            />
          </div>
          <button type="submit" className="portfolio-primary-btn" disabled={searchingMarket}>
            {searchingMarket ? 'Searching...' : 'Search'}
          </button>
        </form>

        {searchResults.length > 0 && (
          <div className="portfolio-search-results">
            {searchResults.map((item) => (
              <button
                key={item.symbol}
                type="button"
                className="portfolio-result-chip"
                onClick={() => void fetchQuoteForSymbol(item.symbol, true)}
              >
                <span className="portfolio-chip-sym">{item.symbol}</span>
                <span className="portfolio-chip-name">{item.name}</span>
              </button>
            ))}
          </div>
        )}

        {loadingQuote && <p className="portfolio-status-note">Fetching live quote...</p>}

        {activeQuote && !loadingQuote && (
          <div className="portfolio-quote-box">
            <div className="portfolio-quote-top">
              <div>
                <div className="portfolio-quote-title-row">
                  <strong>{activeQuote.symbol}</strong>
                  {activeQuote.exchange && <span className="portfolio-tag">{activeQuote.exchange}</span>}
                </div>
                <p className="portfolio-quote-name">{activeQuote.name}</p>
              </div>
              <button
                type="button"
                className="portfolio-icon-btn"
                onClick={() => setActiveQuote(null)}
                aria-label="Dismiss quote"
                title="Dismiss quote"
              >
                <X size={15} />
              </button>
            </div>

            <div className="portfolio-quote-price-row">
              <strong className="portfolio-quote-price">
                {formatMoney(activeQuote.price, activeQuote.currency, false)}
              </strong>
              <span className={`portfolio-change-pill ${activeQuote.change >= 0 ? 'up' : 'down'}`}>
                {activeQuote.change >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                {activeQuote.change >= 0 ? '+' : ''}
                {activeQuote.change.toFixed(2)} ({activeQuote.change_percent >= 0 ? '+' : ''}
                {activeQuote.change_percent.toFixed(2)}%)
              </span>
            </div>

            {(activeQuote.low !== null && activeQuote.low !== undefined) ||
            (activeQuote.high !== null && activeQuote.high !== undefined) ||
            activeQuote.fetched_at ? (
              <div className="portfolio-quote-range">
                {activeQuote.low !== null && activeQuote.low !== undefined && <span>Day Low: {activeQuote.low}</span>}
                {activeQuote.high !== null && activeQuote.high !== undefined && <span>Day High: {activeQuote.high}</span>}
                {activeQuote.fetched_at && (
                  <span>
                    As of{' '}
                    {new Date(activeQuote.fetched_at).toLocaleTimeString('en-IN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                )}
              </div>
            ) : null}

            <div className="portfolio-quote-actions">
              <button
                type="button"
                className="portfolio-ghost-btn"
                disabled={savingWatchlist}
                onClick={() =>
                  void handleAddToWatchlist(activeQuote.name, 'Stock', activeQuote.symbol)
                }
              >
                <Star size={14} />
                <span>Watchlist</span>
              </button>
              <button
                type="button"
                className="portfolio-primary-btn"
                onClick={() => {
                  const match = searchResults.find((r) => r.symbol === activeQuote.symbol);
                  setHoldingSymbol(activeQuote.symbol);
                  setHoldingName(activeQuote.name);
                  setHoldingType(inferAssetType(match?.type));
                  setHoldingCurrency((activeQuote.currency || 'INR').toUpperCase());
                  setHoldingAvgPrice(String(activeQuote.price));
                  setHoldingQty('1');
                  setShowAddHolding(true);
                }}
              >
                <Plus size={14} />
                <span>Add Holding</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* HOLDINGS SECTION */}
      <section className="portfolio-card">
        <div className="portfolio-section-head">
          <h2>Holdings ({holdings.length})</h2>
          <button
            type="button"
            className="portfolio-ghost-btn"
            onClick={() => setShowAddHolding((v) => !v)}
          >
            <Plus size={14} />
            <span>{showAddHolding ? 'Cancel' : 'Add Holding'}</span>
          </button>
        </div>

        {showAddHolding && (
          <form className="portfolio-inline-form" onSubmit={(e) => void handleAddHolding(e)}>
            <div className="portfolio-form-grid">
              <input
                type="text"
                placeholder="Symbol (e.g. RELIANCE.NS)"
                value={holdingSymbol}
                onChange={(e) => setHoldingSymbol(e.target.value)}
                required
              />
              <select value={holdingType} onChange={(e) => setHoldingType(e.target.value)}>
                <option value="Stock">Stock</option>
                <option value="Mutual Fund">Mutual Fund</option>
                <option value="ETF">ETF</option>
                <option value="Gold">Gold</option>
                <option value="Fixed Deposit">Fixed Deposit</option>
              </select>
            </div>
            <div className="portfolio-form-grid">
              <input
                type="text"
                placeholder="Asset name (e.g. Reliance Industries)"
                value={holdingName}
                onChange={(e) => setHoldingName(e.target.value)}
                required
              />
              <select value={holdingCurrency} onChange={(e) => setHoldingCurrency(e.target.value)}>
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR</option>
                <option value="GBP">GBP</option>
              </select>
            </div>
            <div className="portfolio-form-grid">
              <input
                type="number"
                step="any"
                min="0.0001"
                placeholder="Quantity"
                value={holdingQty}
                onChange={(e) => setHoldingQty(e.target.value)}
                required
              />
              <input
                type="number"
                step="any"
                min="0.01"
                placeholder={`Avg buy price (${holdingCurrency})`}
                value={holdingAvgPrice}
                onChange={(e) => setHoldingAvgPrice(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="portfolio-primary-btn portfolio-full-btn" disabled={savingHolding}>
              {savingHolding ? 'Saving...' : 'Save Holding'}
            </button>
          </form>
        )}

        {loadingPortfolio ? (
          <p className="portfolio-status-note">Loading your holdings...</p>
        ) : loadError && holdings.length === 0 ? (
          <div className="portfolio-empty">
            <p>{loadError}</p>
            <button
              type="button"
              className="portfolio-ghost-btn"
              onClick={() => {
                setLoadingPortfolio(true);
                void refreshPortfolio();
              }}
            >
              Retry
            </button>
          </div>
        ) : holdings.length === 0 ? (
          <div className="portfolio-empty">
            <TrendingUp size={20} strokeWidth={1.5} />
            <p>No holdings recorded yet. Search a ticker above or tap Add Holding.</p>
          </div>
        ) : (
          <div className="portfolio-list">
            {holdings.map((item) => {
              const quote = quotesBySymbol[item.asset_symbol];
              const holdingCurr = (item.asset_currency || 'INR').toUpperCase();
              const invested = item.quantity * item.average_buy_price;
              const quoteSameCurr =
                quote && Number.isFinite(quote.price) && (quote.currency || holdingCurr).toUpperCase() === holdingCurr;
              const liveVal = quoteSameCurr && quote ? item.quantity * quote.price : null;
              const pnl = liveVal !== null ? liveVal - invested : null;
              const isEditing = editingHoldingId === item.id;
              const deleteKey = `holding:${item.id}`;
              const isConfirmingDelete = confirmDeleteKey === deleteKey;

              return (
                <div key={item.id} className="portfolio-item-row">
                  <div className="portfolio-item-main">
                    <div className="portfolio-item-title-row">
                      <strong>{item.asset_symbol}</strong>
                      <span className="portfolio-tag">{item.asset_type}</span>
                      <span className="portfolio-tag">{holdingCurr}</span>
                    </div>
                    <p className="portfolio-item-name">{item.asset_name}</p>

                    {isEditing ? (
                      <div className="portfolio-edit-row">
                        <input
                          type="number"
                          step="any"
                          min="0.0001"
                          value={editQty}
                          onChange={(e) => setEditQty(e.target.value)}
                          aria-label="Quantity"
                        />
                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          value={editPrice}
                          onChange={(e) => setEditPrice(e.target.value)}
                          aria-label="Average buy price"
                        />
                        <button
                          type="button"
                          className="portfolio-icon-btn confirm"
                          onClick={() => void handleSaveEditHolding(item.id)}
                          aria-label="Save changes"
                          title="Save changes"
                        >
                          <Check size={14} />
                        </button>
                        <button
                          type="button"
                          className="portfolio-icon-btn"
                          onClick={() => setEditingHoldingId(null)}
                          aria-label="Cancel edit"
                          title="Cancel edit"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ) : (
                      <span className="portfolio-item-meta">
                        {item.quantity} units @ {formatMoney(item.average_buy_price, holdingCurr, isBalanceHidden)} avg
                      </span>
                    )}
                  </div>

                  <div className="portfolio-item-right">
                    <strong className="portfolio-item-val">
                      {formatMoney(liveVal ?? invested, holdingCurr, isBalanceHidden)}
                    </strong>
                    {pnl !== null ? (
                      <span className={`portfolio-item-pnl ${pnl >= 0 ? 'up' : 'down'}`}>
                        {isBalanceHidden ? '••••' : `${pnl >= 0 ? '+' : ''}${formatMoney(pnl, holdingCurr)}`}
                      </span>
                    ) : quote && !quoteSameCurr ? (
                      <span className="portfolio-status-note">
                        Quote: {formatMoney(quote.price, quote.currency, false)}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="portfolio-quote-link"
                        onClick={() => void fetchQuoteForSymbol(item.asset_symbol, true)}
                      >
                        Check price
                      </button>
                    )}

                    {!isEditing && (
                      <div className="portfolio-item-actions">
                        {isConfirmingDelete ? (
                          <>
                            <button
                              type="button"
                              className="portfolio-icon-btn danger"
                              onClick={() => void handleDeleteHolding(item)}
                              aria-label={`Confirm remove ${item.asset_symbol}`}
                              title="Confirm delete"
                            >
                              <Check size={13} />
                            </button>
                            <button
                              type="button"
                              className="portfolio-icon-btn"
                              onClick={() => setConfirmDeleteKey(null)}
                              aria-label="Cancel delete"
                              title="Cancel"
                            >
                              <X size={13} />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="portfolio-icon-btn"
                              onClick={() => {
                                setEditingHoldingId(item.id);
                                setEditQty(String(item.quantity));
                                setEditPrice(String(item.average_buy_price));
                              }}
                              aria-label={`Edit ${item.asset_symbol}`}
                              title={`Edit ${item.asset_symbol}`}
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              className="portfolio-icon-btn danger"
                              onClick={() => setConfirmDeleteKey(deleteKey)}
                              aria-label={`Remove ${item.asset_symbol}`}
                              title={`Remove ${item.asset_symbol}`}
                            >
                              <Trash2 size={13} />
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* WATCHLIST SECTION */}
      <section className="portfolio-card">
        <div className="portfolio-section-head">
          <h2>Watchlist ({watchlist.length})</h2>
          <button
            type="button"
            className="portfolio-ghost-btn"
            onClick={() => setShowAddWatchlist((v) => !v)}
          >
            <Plus size={14} />
            <span>{showAddWatchlist ? 'Cancel' : 'Track Asset'}</span>
          </button>
        </div>

        {showAddWatchlist && (
          <form
            className="portfolio-inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              void handleAddToWatchlist(wlName, wlType, wlSymbol || null);
            }}
          >
            <input
              type="text"
              placeholder="Asset name (e.g. Nifty 50 Index Fund)"
              value={wlName}
              onChange={(e) => setWlName(e.target.value)}
              required
            />
            <div className="portfolio-form-grid">
              <select value={wlType} onChange={(e) => setWlType(e.target.value)}>
                <option value="Stock">Stock</option>
                <option value="Mutual Fund">Mutual Fund</option>
                <option value="ETF">ETF</option>
                <option value="Gold">Gold</option>
                <option value="Crypto">Crypto</option>
              </select>
              <input
                type="text"
                placeholder="Symbol (optional, e.g. INFY.NS)"
                value={wlSymbol}
                onChange={(e) => setWlSymbol(e.target.value)}
              />
            </div>
            <button type="submit" className="portfolio-primary-btn portfolio-full-btn" disabled={savingWatchlist}>
              {savingWatchlist ? 'Adding...' : 'Add to Watchlist'}
            </button>
          </form>
        )}

        {loadingPortfolio ? (
          <p className="portfolio-status-note">Loading watchlist...</p>
        ) : loadError && watchlist.length === 0 ? (
          <div className="portfolio-empty">
            <p>{loadError}</p>
            <button
              type="button"
              className="portfolio-ghost-btn"
              onClick={() => {
                setLoadingPortfolio(true);
                void refreshPortfolio();
              }}
            >
              Retry
            </button>
          </div>
        ) : watchlist.length === 0 ? (
          <div className="portfolio-empty">
            <Star size={18} strokeWidth={1.5} />
            <p>Your watchlist is empty. Search tickers above or tap Track Asset.</p>
          </div>
        ) : (
          <div className="portfolio-list">
            {watchlist.map((item) => {
              const quote = item.asset_symbol ? quotesBySymbol[item.asset_symbol] : undefined;
              return (
                <div key={item.id} className="portfolio-item-row">
                  <div className="portfolio-item-main">
                    <div className="portfolio-item-title-row">
                      <strong>{item.asset_name}</strong>
                      <span className="portfolio-tag">{item.asset_type}</span>
                    </div>
                    {item.asset_symbol && (
                      <span className="portfolio-item-meta">{item.asset_symbol}</span>
                    )}
                  </div>
                  <div className="portfolio-item-right">
                    {quote ? (
                      <>
                        <strong className="portfolio-item-val">
                          {formatMoney(quote.price, quote.currency, false)}
                        </strong>
                        <span className={`portfolio-item-pnl ${quote.change >= 0 ? 'up' : 'down'}`}>
                          {quote.change_percent >= 0 ? '+' : ''}
                          {quote.change_percent.toFixed(2)}%
                        </span>
                      </>
                    ) : item.asset_symbol ? (
                      <button
                        type="button"
                        className="portfolio-quote-link"
                        onClick={() => void fetchQuoteForSymbol(item.asset_symbol!, true)}
                      >
                        Quote
                      </button>
                    ) : null}
                    <div className="portfolio-item-actions">
                      {confirmDeleteKey === `watchlist:${item.id}` ? (
                        <>
                          <button
                            type="button"
                            className="portfolio-icon-btn danger"
                            onClick={() => void handleDeleteWatchlist(item)}
                            aria-label={`Confirm remove ${item.asset_name}`}
                            title="Confirm delete"
                          >
                            <Check size={13} />
                          </button>
                          <button
                            type="button"
                            className="portfolio-icon-btn"
                            onClick={() => setConfirmDeleteKey(null)}
                            aria-label="Cancel delete"
                            title="Cancel"
                          >
                            <X size={13} />
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="portfolio-icon-btn danger"
                          onClick={() => setConfirmDeleteKey(`watchlist:${item.id}`)}
                          aria-label={`Remove ${item.asset_name}`}
                          title={`Remove ${item.asset_name}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div style={{ paddingBottom: '12px' }}>
        <button type="button" className="back-dashboard-btn" onClick={onBackHome}>
          <span>Back to Home</span>
        </button>
      </div>
    </>
  );
};
