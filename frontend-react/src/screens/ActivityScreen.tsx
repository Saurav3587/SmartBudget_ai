import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  Download,
  Ellipsis,
  ReceiptText,
  RefreshCw,
  Search,
  TriangleExclamationPoint,
  X,
} from 'lucide-react';
import { getCategoryMeta } from '../lib/categoryMeta';
import { authFetch } from '../services/authSession';
import {
  downloadTransactionsCsv,
  formatCurrency,
  formatDate,
  formatMonthLabel,
  type Transaction,
} from '../utils/format';

interface ActivityScreenProps {
  selectedMonth: string;
  refreshNonce: number;
  isBalanceHidden: boolean;
  onOpenMonth: () => void;
  onOpenTx: (tx: Transaction) => void;
  onShowToast: (msg: string) => void;
  onAdd: (type: 'income' | 'expense') => void;
}

type TypeFilter = 'all' | 'income' | 'expense';

const PAGE_SIZE = 250;

function dayKeyOf(tx: Transaction): string {
  return String(tx.date || tx.created_at || '').slice(0, 10) || 'unknown';
}

function dayHeading(key: string): string {
  if (key === 'unknown') return 'Undated';
  const today = new Date();
  const ist = new Date(today.getTime() + (330 + today.getTimezoneOffset()) * 60000);
  const todayKey = ist.toISOString().slice(0, 10);
  const y = new Date(ist.getTime() - 86400000).toISOString().slice(0, 10);
  if (key === todayKey) return 'Today';
  if (key === y) return 'Yesterday';
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!parts) return formatDate(key);
  const d = new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
  if (Number.isNaN(d.getTime())) return key;
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}

function subtitleOf(tx: Transaction): string {
  if (tx.description && tx.description !== 'No description' && tx.description !== 'Income received') {
    return tx.description;
  }
  if (tx.note) return tx.note;
  return tx.type === 'income' ? 'Income received' : 'No description';
}

interface TxGroup {
  key: string;
  items: Transaction[];
  net: number;
}

export const ActivityScreen: React.FC<ActivityScreenProps> = ({
  selectedMonth,
  refreshNonce,
  isBalanceHidden,
  onOpenMonth,
  onOpenTx,
  onShowToast,
  onAdd,
}) => {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filter, setFilter] = useState<TypeFilter>('all');
  const [items, setItems] = useState<Transaction[] | null>(null);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [exporting, setExporting] = useState(false);
  const seqRef = useRef(0);
  const requestRef = useRef<{ month: string; q: string; type: TypeFilter }>({
    month: selectedMonth,
    q: '',
    type: 'all',
  });

  // Debounce the search term so typing never floods the API.
  useEffect(() => {
    const trimmed = search.trim();
    if (!trimmed) {
      setDebouncedSearch('');
      return;
    }
    const timer = window.setTimeout(() => setDebouncedSearch(trimmed), 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  const fetchPage = useCallback(
    async (append: boolean, offset: number) => {
      const seq = ++seqRef.current;
      const params = new URLSearchParams();
      if (requestRef.current.month !== 'all') params.set('month', requestRef.current.month);
      if (requestRef.current.q) params.set('q', requestRef.current.q);
      if (requestRef.current.type !== 'all') params.set('type', requestRef.current.type);
      params.set('limit', String(PAGE_SIZE));
      params.set('offset', String(offset));

      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setFailed(false);
      }
      try {
        const res = await authFetch(`/api/transactions/?${params.toString()}`);
        if (seq !== seqRef.current) return;
        if (!res || !res.ok) {
          if (!append) {
            setFailed(true);
            setItems(null);
          } else {
            onShowToast('Could not load older transactions');
          }
          return;
        }
        const data = (await res.json().catch(() => ({}))) as {
          total?: number;
          has_more?: boolean;
          transactions?: Transaction[];
        };
        if (seq !== seqRef.current) return;
        const chunk = Array.isArray(data.transactions) ? data.transactions : [];
        setItems((prev) => {
          if (!append || !prev) return chunk;
          const seen = new Set(prev.map((t) => `${t.type}:${t.id}`));
          return [...prev, ...chunk.filter((t) => !seen.has(`${t.type}:${t.id}`))];
        });
        setTotal(Number(data.total ?? chunk.length));
        setHasMore(Boolean(data.has_more));
      } catch {
        if (seq === seqRef.current) {
          if (!append) {
            setFailed(true);
            setItems(null);
          } else {
            onShowToast('Unable to load older transactions right now');
          }
        }
      } finally {
        if (seq === seqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [onShowToast],
  );

  // Reset query + fetch page 0 whenever the query or refresh signal changes.
  useEffect(() => {
    requestRef.current = { month: selectedMonth, q: debouncedSearch, type: filter };
    void fetchPage(false, 0);
  }, [selectedMonth, debouncedSearch, filter, refreshNonce, fetchPage]);

  const handleLoadMore = () => {
    if (loadingMore || !hasMore) return;
    void fetchPage(true, items?.length ?? 0);
  };

  const handleExport = async () => {
    if (exporting) return;
    if (isBalanceHidden) {
      onShowToast('Show balances before exporting — a hidden export would have blank amounts');
      return;
    }
    setExporting(true);
    try {
      const result = await downloadTransactionsCsv(selectedMonth === 'all' ? null : selectedMonth);
      onShowToast(
        result.ok
          ? `Exported ${formatMonthLabel(selectedMonth)} transactions as CSV`
          : result.error || 'CSV export failed',
      );
    } finally {
      setExporting(false);
    }
  };

  const groups = useMemo<TxGroup[]>(() => {
    if (!items) return [];
    const map = new Map<string, TxGroup>();
    for (const tx of items) {
      const key = dayKeyOf(tx);
      let group = map.get(key);
      if (!group) {
        group = { key, items: [], net: 0 };
        map.set(key, group);
      }
      group.items.push(tx);
      const amt = Number(tx.amount || 0);
      group.net += tx.type === 'income' ? amt : -amt;
    }
    return Array.from(map.values());
  }, [items]);

  const isFiltered = search.trim().length > 0 || filter !== 'all';
  const loadedCount = items?.length ?? 0;

  const clearFilters = () => {
    setSearch('');
    setFilter('all');
  };

  return (
    <div className="screen activity-screen">
      <div className="page-head">
        <div className="page-head__copy">
          <span className="eyebrow eyebrow--brand">Ledger</span>
          <h1 className="page-title">Activity</h1>
          <p className="page-sub">Every rupee in and out, grouped by the day it happened.</p>
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={() => void handleExport()}
          disabled={exporting || isBalanceHidden}
          aria-label={
            isBalanceHidden
              ? 'CSV export is disabled while balances are hidden'
              : `Export ${formatMonthLabel(selectedMonth)} as CSV`
          }
          title={isBalanceHidden ? 'Show balances to export' : 'Export CSV'}
        >
          {exporting ? <RefreshCw size={17} className="spin" /> : <Download size={18} />}
        </button>
      </div>

      <div className="activity-controls">
        <button type="button" className="month-pill activity-month" onClick={onOpenMonth}>
          <CalendarDays size={15} />
          <span>{formatMonthLabel(selectedMonth)}</span>
          <ChevronDown size={14} />
        </button>
        <span className="activity-total">
          {loading && !items ? (
            'Counting…'
          ) : (
            <>
              <b>{total}</b> transaction{total === 1 ? '' : 's'}
              {isFiltered ? ' match' : ''}
            </>
          )}
        </span>
      </div>

      <div className="activity-search">
        <Search size={17} aria-hidden="true" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search notes, categories, amounts…"
          aria-label="Search transactions"
          autoComplete="off"
          enterKeyHint="search"
        />
        {search && (
          <button
            type="button"
            className="activity-search__clear"
            onClick={() => setSearch('')}
            aria-label="Clear search"
          >
            <X size={15} />
          </button>
        )}
      </div>

      <div className="chip-row chip-row--scroll activity-filters" role="group" aria-label="Filter by type">
        {(
          [
            { key: 'all', label: 'All', icon: null },
            { key: 'income', label: 'Income', icon: <ArrowDownLeft size={13} /> },
            { key: 'expense', label: 'Expenses', icon: <ArrowUpRight size={13} /> },
          ] as Array<{ key: TypeFilter; label: string; icon: React.ReactNode }>
        ).map((opt) => (
          <button
            key={opt.key}
            type="button"
            className={`chip chip--sm${filter === opt.key ? ' is-active chip--brand' : ''}`}
            aria-pressed={filter === opt.key}
            onClick={() => setFilter(opt.key)}
          >
            {opt.icon}
            {opt.label}
          </button>
        ))}
        {isFiltered && (
          <button type="button" className="chip chip--sm activity-clear" onClick={clearFilters}>
            <X size={12} />
            Clear
          </button>
        )}
      </div>

      {loading && !items && (
        <div className="activity-skeleton" aria-busy="true" aria-label="Loading transactions">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="activity-skeleton__row">
              <div className="skeleton activity-skeleton__ico" />
              <div className="activity-skeleton__lines">
                <div className="skeleton skeleton-line" style={{ width: '46%' }} />
                <div className="skeleton skeleton-line" style={{ width: '68%' }} />
              </div>
              <div className="skeleton skeleton-line" style={{ width: 58 }} />
            </div>
          ))}
        </div>
      )}

      {failed && !loading && (
        <div className="error-block activity-error">
          <span className="error-block__icon" aria-hidden="true">
            <TriangleExclamationPoint size={21} />
          </span>
          <strong className="error-block__title">Couldn&apos;t load your activity</strong>
          <p className="error-block__text">
            The server didn&apos;t respond. Your ledger is safe — try again in a moment.
          </p>
          <button
            type="button"
            className="btn btn--ink btn--sm"
            onClick={() => void fetchPage(false, 0)}
          >
            <RefreshCw size={15} />
            Try again
          </button>
        </div>
      )}

      {!failed && items && items.length === 0 && !loading && (
        <div className="empty activity-empty">
          <span className="empty__icon" aria-hidden="true">
            <ReceiptText size={22} />
          </span>
          <strong className="empty__title">
            {isFiltered ? 'No matches in this view' : `Nothing here for ${formatMonthLabel(selectedMonth)}`}
          </strong>
          <p className="empty__text">
            {isFiltered
              ? 'Try a different word, clear the search, or widen the period.'
              : 'Add your first income or expense for this period and it will show up here.'}
          </p>
          {isFiltered ? (
            <button type="button" className="btn btn--soft btn--sm" onClick={clearFilters}>
              Clear search & filters
            </button>
          ) : (
            <div className="chip-row" style={{ justifyContent: 'center' }}>
              <button type="button" className="btn btn--soft btn--sm" onClick={() => onAdd('income')}>
                Add income
              </button>
              <button
                type="button"
                className="btn btn--brand btn--sm"
                onClick={() => onAdd('expense')}
              >
                Add expense
              </button>
            </div>
          )}
        </div>
      )}

      {!failed && items && items.length > 0 && (
        <>
          <div className={`activity-groups${loading ? ' is-refreshing' : ''}`}>
            {groups.map((group, groupIdx) => {
              return (
                <section key={group.key} className="tx-group" aria-label={dayHeading(group.key)}>
                  <div className="tx-group__head">
                    <span>{dayHeading(group.key)}</span>
                    <span className={`tx-group__net${group.net >= 0 ? ' is-in' : ' is-out'}`}>
                      {isBalanceHidden
                        ? '••••'
                        : `${group.net >= 0 ? '+' : '−'}${formatCurrency(Math.abs(group.net))}`}
                    </span>
                  </div>
                  <div className="card card--flush activity-day-card">
                    <div className="tx-list">
                      {group.items.map((tx, txIdx) => {
                        const isIncome = tx.type === 'income';
                        const meta = getCategoryMeta(tx.title);
                        const Icon = meta.icon;
                        return (
                          <button
                            key={`${tx.type}-${tx.id}`}
                            type="button"
                            className="tx-row tx-row--btn"
                            style={{ '--i': Math.min(groupIdx * 2 + txIdx, 8) } as React.CSSProperties}
                            onClick={() => onOpenTx(tx)}
                            aria-label={`${tx.title}, ${tx.type}${
                              isBalanceHidden ? '' : `, ${formatCurrency(Number(tx.amount || 0))}`
                            }. Open details`}
                          >
                            <span className={`tx-row__icon ${meta.tone}`} aria-hidden="true">
                              <Icon size={19} />
                            </span>
                            <span className="tx-row__main">
                              <span className="tx-row__title">{tx.title}</span>
                              <span className="tx-row__meta">{subtitleOf(tx)}</span>
                            </span>
                            <span className="tx-row__right">
                              <span className={`tx-row__amt num ${isIncome ? 'is-in' : 'is-out'}`}>
                                {isIncome ? '+' : '−'}
                                {isBalanceHidden ? '••••' : formatCurrency(Number(tx.amount || 0))}
                              </span>
                              <span className="tx-row__more" aria-hidden="true">
                                <Ellipsis size={16} />
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </section>
              );
            })}
          </div>

          <div className="activity-foot">
            {hasMore ? (
              <button
                type="button"
                className="btn btn--soft btn--block"
                onClick={handleLoadMore}
                disabled={loadingMore}
              >
                {loadingMore ? (
                  <>
                    <span className="btn__spinner" aria-hidden="true" />
                    Loading older transactions…
                  </>
                ) : (
                  <>Load older transactions ({loadedCount} of {total})</>
                )}
              </button>
            ) : (
              <span className="activity-end">
                You&apos;ve reached the beginning of this view · {loadedCount} shown
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default ActivityScreen;
