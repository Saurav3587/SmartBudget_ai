import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Camera,
  CircleAlert,
  CircleCheck,
  Ellipsis,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Lightbulb,
  LoaderCircle,
  Lock,
  Mic,
  PiggyBank,
  Plus,
  ReceiptText,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  TriangleExclamationPoint,
  Wallet,
} from 'lucide-react';
import { getCategoryMeta } from '../lib/categoryMeta';
import type { BudgetState, InsightItem, SummaryState } from '../lib/types';
import { currentMonthKey, formatCurrency, formatMonthLabel, type Transaction } from '../utils/format';

export type QuickAction = 'receipt' | 'statement' | 'voice' | 'autotrack';
export type HomeAction = QuickAction | 'budget' | 'advisor';

interface BudgetDisplayProps {
  budget: BudgetState;
  summary: SummaryState;
  isBalanceHidden: boolean;
  onToggleHide: () => void;
  onOpenBudget: () => void;
}

const CAUTION_ICON = { size: 16, strokeWidth: 2.2 };

const BudgetCard: React.FC<BudgetDisplayProps> = ({
  budget,
  summary,
  isBalanceHidden,
  onToggleHide,
  onOpenBudget,
}) => {
  const [expanded, setExpanded] = useState(false);
  const currentExpenses = summary.current_month_expenses ?? summary.total_expenses;
  const currentCats = summary.current_month_categories ?? summary.expense_categories;
  const spentMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of currentCats || []) {
      const key = String(c.category || '').trim().toLowerCase();
      if (!key) continue;
      map.set(key, (map.get(key) || 0) + Number(c.amount || 0));
    }
    return map;
  }, [currentCats]);

  const entries = Object.entries(budget.category_limits).filter(
    ([, value]) => value !== null && value !== undefined,
  );
  const overallLimit = budget.overall_limit;
  const hasBudget = (overallLimit !== null && overallLimit !== undefined) || entries.length > 0;

  const monthLabel = formatMonthLabel(currentMonthKey());

  if (isBalanceHidden) {
    return (
      <section className="card budget-card" aria-label="Monthly budget">
        <div className="section-head">
          <div>
            <span className="eyebrow eyebrow--brand">Monthly budget</span>
            <h2 className="section-title">This month&apos;s pace</h2>
          </div>
        </div>
        <div className="budget-empty">
          <span className="budget-empty__ring" aria-hidden="true">
            <Lock size={20} />
          </span>
          <strong>Budget is masked</strong>
          <p>Limits and spending stay hidden while balances are hidden.</p>
          <button type="button" className="btn btn--ink btn--sm" onClick={onToggleHide}>
            <Eye size={15} />
            Show balances
          </button>
        </div>
      </section>
    );
  }

  const overallSpent = Number(currentExpenses) || 0;
  const overallPct =
    overallLimit !== null && overallLimit !== undefined
      ? overallLimit > 0
        ? Math.min(100, (overallSpent / overallLimit) * 100)
        : overallSpent > 0
          ? 100
          : 0
      : 0;
  const overallOver =
    overallLimit !== null && overallLimit !== undefined ? overallSpent > overallLimit : false;
  const overallRemaining =
    overallLimit !== null && overallLimit !== undefined ? overallLimit - overallSpent : 0;

  const visibleEntries = expanded ? entries : entries.slice(0, 4);

  return (
    <section className="card budget-card" aria-label="Monthly budget">
      <div className="section-head">
        <div>
          <span className="eyebrow eyebrow--brand">Monthly budget</span>
          <h2 className="section-title">This month&apos;s pace</h2>
          <p className="budget-card__month">{monthLabel}</p>
        </div>
        <button type="button" className="section-action" onClick={onOpenBudget}>
          <Target size={14} />
          {hasBudget ? 'Edit budget' : 'Set budget'}
        </button>
      </div>

      {!hasBudget ? (
        <div className="budget-empty">
          <span className="budget-empty__ring" aria-hidden="true">
            <PiggyBank size={21} />
          </span>
          <strong>No budget yet</strong>
          <p>Set one gentle number for the month and Kuberix will track the pace for you.</p>
          <button type="button" className="btn btn--brand btn--sm" onClick={onOpenBudget}>
            <Plus size={15} />
            Set a budget
          </button>
        </div>
      ) : (
        <>
          {overallLimit !== null && overallLimit !== undefined && (
            <div className="budget-overall">
              <div className="budget-overall__row">
                <span>Spent this month</span>
                <strong>
                  {formatCurrency(overallSpent)} <span>/ {formatCurrency(overallLimit)}</span>
                </strong>
              </div>
              <div
                className="bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(overallPct)}
                aria-label="Overall monthly budget used"
              >
                <i
                  className={overallOver ? 'is-over' : overallPct >= 80 ? 'is-warm' : 'is-cool'}
                  style={{ width: `${overallPct}%` }}
                />
              </div>
              <div className="budget-overall__foot">
                <span>
                  {overallLimit <= 0
                    ? 'Zero-based overall limit'
                    : `${Math.round(overallPct)}% of limit used`}
                </span>
                <span className={overallOver ? 'is-over' : ''}>
                  {overallOver
                    ? `Over by ${formatCurrency(Math.abs(overallRemaining))}`
                    : `${formatCurrency(Math.max(0, overallRemaining))} left`}
                </span>
              </div>
            </div>
          )}

          {entries.length > 0 && (
            <div className="budget-cats">
              {visibleEntries.map(([rawKey, rawLimit]) => {
                const limit = Number(rawLimit);
                const label =
                  budget.custom_categories.find(
                    (c) => c.toLowerCase() === String(rawKey).toLowerCase(),
                  ) ||
                  ((): string => {
                    const known = [
                      'Food',
                      'Bills',
                      'Travel',
                      'Shopping',
                      'Health',
                      'Entertainment',
                      'Education',
                      'Other',
                    ].find((c) => c.toLowerCase() === String(rawKey).toLowerCase());
                    return known || String(rawKey).charAt(0).toUpperCase() + String(rawKey).slice(1);
                  })();
                const spent = spentMap.get(label.toLowerCase()) || 0;
                const pct = limit > 0 ? Math.min(100, (spent / limit) * 100) : spent > 0 ? 100 : 0;
                const over = spent > limit;
                return (
                  <div key={rawKey} className="budget-cat">
                    <div className="budget-cat__row">
                      <span className="budget-cat__name">
                        <Sparkles size={12} aria-hidden="true" />
                        {label}
                      </span>
                      <strong className={over ? 'is-over' : ''}>
                        {formatCurrency(spent)} <span>/ {formatCurrency(limit)}</span>
                      </strong>
                    </div>
                    <div className="bar bar--sm" aria-hidden="true">
                      <i
                        className={over ? 'is-over' : 'is-cool'}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
              {entries.length > 4 && (
                <button
                  type="button"
                  className="section-action section-action--plain budget-cat__more"
                  onClick={() => setExpanded((v) => !v)}
                >
                  {expanded ? 'Show fewer limits' : `Show all ${entries.length} limits`}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
};

interface HomeScreenProps {
  userName: string;
  summary: SummaryState;
  transactions: Transaction[];
  totalTxCount: number;
  budget: BudgetState;
  selectedMonth: string;
  isBalanceHidden: boolean;
  hasLoaded: boolean;
  loading: boolean;
  stale: boolean;
  insights: InsightItem[];
  onToggleHide: () => void;
  onAdd: (type: 'income' | 'expense') => void;
  onQuickAction: (action: QuickAction) => void;
  onOpenBudget: () => void;
  onOpenAdvisor: () => void;
  onOpenTx: (tx: Transaction) => void;
  onSeeAll: () => void;
  onRetry: () => void;
  onOpenMonth: () => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  userName,
  summary,
  transactions,
  totalTxCount,
  budget,
  selectedMonth,
  isBalanceHidden,
  hasLoaded,
  loading,
  stale,
  insights,
  onToggleHide,
  onAdd,
  onQuickAction,
  onOpenBudget,
  onOpenAdvisor,
  onOpenTx,
  onSeeAll,
  onRetry,
  onOpenMonth,
}) => {
  const monthLabel = formatMonthLabel(selectedMonth);
  const insight = insights[0];
  const insightType = (insight?.type || 'info').toLowerCase();
  const insightIcon =
    insightType === 'success' ? (
      <CircleCheck {...CAUTION_ICON} />
    ) : insightType === 'warning' ? (
      <TriangleExclamationPoint {...CAUTION_ICON} />
    ) : insightType === 'danger' ? (
      <CircleAlert {...CAUTION_ICON} />
    ) : insightType === 'info' ? (
      <Lightbulb {...CAUTION_ICON} />
    ) : (
      <Sparkles {...CAUTION_ICON} />
    );
  const insightTone = ['success', 'warning', 'danger', 'info'].includes(insightType)
    ? insightType
    : 'brand';

  const quickTools: Array<{
    key: QuickAction;
    label: string;
    icon: React.ReactNode;
    tone: string;
  }> = [
    { key: 'receipt', label: 'Scan receipt', icon: <Camera size={19} />, tone: 'tone-coral' },
    { key: 'statement', label: 'Import file', icon: <FileSpreadsheet size={19} />, tone: 'tone-blue' },
    { key: 'voice', label: 'Voice entry', icon: <Mic size={19} />, tone: 'tone-violet' },
    { key: 'autotrack', label: 'Auto-Track', icon: <ShieldCheck size={19} />, tone: 'tone-mint' },
  ];

  const recent = transactions.slice(0, 5);

  if (!hasLoaded && loading) {
    return (
      <div className="screen home-screen" aria-busy="true" aria-label="Loading your ledger">
        <div className="home-skeleton" style={{ paddingTop: 8 }}>
          <div className="skeleton home-skeleton__hero" />
          <div className="home-skeleton__tools">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="skeleton home-skeleton__tool" />
            ))}
          </div>
          <div className="home-skeleton__card">
            <div className="skeleton skeleton-line" style={{ width: '34%' }} />
            <div className="skeleton skeleton-line" style={{ width: '72%', height: 16 }} />
            <div className="skeleton skeleton-line" style={{ width: '52%' }} />
          </div>
          <div className="home-skeleton__card">
            <div className="skeleton skeleton-line" style={{ width: '28%' }} />
            <div className="skeleton skeleton-line" style={{ width: '86%', height: 54 }} />
          </div>
        </div>
      </div>
    );
  }

  if (!hasLoaded && stale) {
    return (
      <div className="screen home-screen">
        <div className="error-block" style={{ paddingTop: 64 }}>
          <span className="error-block__icon" aria-hidden="true">
            <TriangleExclamationPoint size={21} />
          </span>
          <strong className="error-block__title">We couldn&apos;t load your ledger</strong>
          <p className="error-block__text">
            The server didn&apos;t respond. Check your connection and try again — your data is safe.
          </p>
          <button type="button" className="btn btn--ink btn--sm" onClick={onRetry}>
            <RefreshCw size={15} />
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="screen home-screen">
      <div className="home-hello">
        <span>
          Hi, <b>{userName || 'there'}</b>
        </span>
        {loading && (
          <span className="sync-hint" role="status">
            <LoaderCircle size={13} className="spin" />
            Updating {monthLabel}
          </span>
        )}
      </div>

      <section className="hero-card" aria-label="Balance overview">
        <img className="hero-card__mark" src="/kuberix-mark.png" alt="" aria-hidden="true" />
        <div className="hero-card__top">
          <div>
            <span className="hero-card__kicker">
              <Wallet size={13} />
              Available balance · {monthLabel}
            </span>
            <div className="hero-card__amount num">
              {isBalanceHidden ? '••••••' : formatCurrency(summary.balance)}
            </div>
          </div>
          <button
            type="button"
            className="hero-card__eye"
            onClick={onToggleHide}
            aria-label={isBalanceHidden ? 'Show balances' : 'Hide balances'}
            aria-pressed={isBalanceHidden}
          >
            {isBalanceHidden ? <Eye size={18} /> : <EyeOff size={18} />}
          </button>
        </div>

        <div className="hero-card__stats">
          <div className="hero-card__stat">
            <span>
              <ArrowDownLeft size={12} /> Income
            </span>
            <strong className="is-in num">
              {isBalanceHidden ? '••••' : formatCurrency(summary.total_income)}
            </strong>
          </div>
          <div className="hero-card__stat">
            <span>
              <ArrowUpRight size={12} /> Expenses
            </span>
            <strong className="is-out num">
              {isBalanceHidden ? '••••' : formatCurrency(summary.total_expenses)}
            </strong>
          </div>
          <div className="hero-card__stat">
            <span>
              <PiggyBank size={12} /> Saved
            </span>
            <strong className="num">
              {isBalanceHidden ? '••••' : formatCurrency(summary.savings)}
            </strong>
          </div>
        </div>

        <div className="hero-card__actions">
          <button type="button" className="hero-act hero-act--ghost" onClick={() => onAdd('income')}>
            <span className="hero-act__ico" aria-hidden="true">
              <ArrowDownLeft size={14} strokeWidth={2.6} />
            </span>
            Add income
          </button>
          <button type="button" className="hero-act hero-act--brand" onClick={() => onAdd('expense')}>
            <span className="hero-act__ico" aria-hidden="true">
              <ArrowUpRight size={14} strokeWidth={2.6} />
            </span>
            Add expense
          </button>
        </div>
      </section>

      <div className="quick-tools" aria-label="Quick tools">
        {quickTools.map((tool) => (
          <button
            key={tool.key}
            type="button"
            className="quick-tool"
            onClick={() => onQuickAction(tool.key)}
          >
            <span className={`quick-tool__ico ${tool.tone}`} aria-hidden="true">
              {tool.icon}
            </span>
            <span>{tool.label}</span>
          </button>
        ))}
      </div>

      {insight && (
        <button
          type="button"
          className={`insight-card insight-card--${insightTone} insight-card--btn`}
          onClick={onOpenAdvisor}
          aria-label={`Ask the AI advisor about: ${insight.title}`}
        >
          <span className="insight-card__icon" aria-hidden="true">
            {insightIcon}
          </span>
          <span className="insight-card__body">
            <span className="insight-card__tag">Kuberix signal</span>
            <span className="insight-card__title">{insight.title}</span>
            <span className="insight-card__text">{insight.message}</span>
          </span>
          <span className="insight-card__ask" aria-hidden="true">
            Ask
            <ArrowRight size={13} />
          </span>
        </button>
      )}

      <BudgetCard
        budget={budget}
        summary={summary}
        isBalanceHidden={isBalanceHidden}
        onToggleHide={onToggleHide}
        onOpenBudget={onOpenBudget}
      />

      <section className="card recent-card" aria-label="Recent activity">
        <div className="section-head">
          <div>
            <span className="eyebrow">Ledger</span>
            <h2 className="section-title">Recent activity</h2>
          </div>
          <button type="button" className="section-action" onClick={onSeeAll}>
            {totalTxCount > 0 ? `See all ${totalTxCount}` : 'Open activity'}
            <ArrowRight size={14} />
          </button>
        </div>

        {recent.length === 0 ? (
          <div className="empty">
            <span className="empty__icon" aria-hidden="true">
              <ReceiptText size={22} />
            </span>
            <strong className="empty__title">Nothing here for {monthLabel}</strong>
            <p className="empty__text">
              Add your first income or expense for this period and it will show up here instantly.
            </p>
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
          </div>
        ) : (
          <div className="tx-list">
            {recent.map((tx) => {
              const isIncome = tx.type === 'income';
              const meta = getCategoryMeta(tx.title);
              const Icon = meta.icon;
              const subtitle =
                tx.description && tx.description !== 'No description' && tx.description !== 'Income received'
                  ? tx.description
                  : tx.note || (isIncome ? 'Income received' : 'No description');
              return (
                <button
                  key={`${tx.type}-${tx.id}`}
                  type="button"
                  className="tx-row tx-row--btn"
                  onClick={() => onOpenTx(tx)}
                  aria-label={`${tx.title}, ${isIncome ? 'income' : 'expense'}${isBalanceHidden ? '' : `, ${formatCurrency(Number(tx.amount || 0))}`}`}
                >
                  <span className={`tx-row__icon ${meta.tone}`} aria-hidden="true">
                    <Icon size={19} />
                  </span>
                  <span className="tx-row__main">
                    <span className="tx-row__title">{tx.title}</span>
                    <span className="tx-row__meta">
                      {subtitle} · {formatDateShort(tx.date || tx.created_at)}
                    </span>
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
        )}
      </section>

      {selectedMonth !== 'all' && (
        <button type="button" className="home-period-hint" onClick={onOpenMonth}>
          Viewing {monthLabel} · switch period
        </button>
      )}
    </div>
  );
};

function formatDateShort(dateStr?: string): string {
  if (!dateStr) return 'Recent';
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  const d = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(dateStr);
  if (Number.isNaN(d.getTime())) return 'Recent';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export default HomeScreen;
