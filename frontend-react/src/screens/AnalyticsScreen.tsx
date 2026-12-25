import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  DoughnutController,
  Legend,
  LinearScale,
  Title,
  Tooltip,
} from 'chart.js';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  Lightbulb,
  PiggyBank,
  RefreshCw,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  TriangleExclamationPoint,
} from 'lucide-react';
import { getCategoryMeta } from '../lib/categoryMeta';
import type { AnalyticsPayload, InsightItem, InsightsPayload } from '../lib/types';
import { authFetch } from '../services/authSession';
import {
  formatMonthLabel,
  isValidMonthKey,
  maskCurrency,
  mergeCategoryAmounts,
  titleCaseCategory,
} from '../utils/format';

Chart.register(
  ArcElement,
  Tooltip,
  Legend,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  DoughnutController,
  BarController,
);

const CHART_PALETTE = [
  '#ff6a3d',
  '#1a1310',
  '#0c9267',
  '#d1462b',
  '#3f6fe8',
  '#8258ee',
  '#ffb25e',
  '#6e6056',
];

interface AnalyticsScreenProps {
  selectedMonth: string;
  isBalanceHidden: boolean;
  refreshNonce: number;
  onOpenMonth: () => void;
  onOpenAdvisor: () => void;
  onShowToast: (msg: string) => void;
  onAdd: (type: 'income' | 'expense') => void;
}

function insightTone(type?: string): 'success' | 'warning' | 'danger' | 'info' | 'brand' {
  const t = String(type || '').toLowerCase();
  if (t === 'success' || t === 'warning' || t === 'danger' || t === 'info') return t;
  return 'brand';
}

function InsightGlyph({ tone }: { tone: string }) {
  const size = 16;
  if (tone === 'success') return <CircleCheck size={size} strokeWidth={2.2} />;
  if (tone === 'warning') return <TriangleExclamationPoint size={size} strokeWidth={2.2} />;
  if (tone === 'danger') return <CircleAlert size={size} strokeWidth={2.2} />;
  if (tone === 'info') return <Lightbulb size={size} strokeWidth={2.2} />;
  return <Sparkles size={size} strokeWidth={2.2} />;
}

export const AnalyticsScreen: React.FC<AnalyticsScreenProps> = ({
  selectedMonth,
  isBalanceHidden,
  refreshNonce,
  onOpenMonth,
  onOpenAdvisor,
  onShowToast,
  onAdd,
}) => {
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [insights, setInsights] = useState<InsightItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const donutCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const barCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const donutChartRef = useRef<Chart | null>(null);
  const barChartRef = useRef<Chart | null>(null);
  const seqRef = useRef(0);

  const loadAnalytics = useCallback(
    async (manual = false) => {
      const seq = ++seqRef.current;
      if (selectedMonth !== 'all' && !isValidMonthKey(selectedMonth)) {
        setData(null);
        setError('Invalid month selected. Pick a valid month to view analytics.');
        setLoading(false);
        setRefreshing(false);
        return;
      }
      if (manual) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const monthQs =
        selectedMonth && selectedMonth !== 'all'
          ? `?month=${encodeURIComponent(selectedMonth)}`
          : '';
      const insightQs =
        selectedMonth && selectedMonth !== 'all'
          ? `?month=${encodeURIComponent(selectedMonth)}`
          : '';

      try {
        const [analyticsRes, insightsRes] = await Promise.all([
          authFetch(`/api/analytics/${monthQs}`),
          authFetch(`/api/insights/${insightQs}`),
        ]);
        if (seq !== seqRef.current) return;
        if (!analyticsRes) return;
        if (!analyticsRes.ok) {
          setError('Could not load analytics from the server right now.');
          if (manual) onShowToast('Could not refresh analytics');
          return;
        }
        const payload = (await analyticsRes.json()) as AnalyticsPayload;
        if (seq !== seqRef.current) return;
        setData(payload);

        if (insightsRes && insightsRes.ok) {
          const insightsBody = (await insightsRes.json().catch(() => ({}))) as InsightsPayload;
          if (Array.isArray(insightsBody.insights)) setInsights(insightsBody.insights);
        }
        if (manual) onShowToast('Analytics refreshed');
      } catch {
        if (seq !== seqRef.current) return;
        setError('Unable to reach the server for analytics. Check your connection and try again.');
        if (manual) onShowToast('Unable to refresh analytics');
      } finally {
        if (seq === seqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [selectedMonth, onShowToast],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => void loadAnalytics(false), 0);
    return () => window.clearTimeout(timer);
  }, [loadAnalytics, refreshNonce, isBalanceHidden]);

  const mergedCategories = useMemo(
    () =>
      mergeCategoryAmounts(
        (data?.expense_categories || []).map((c) => ({
          category: c.category,
          amount: Number(c.amount || 0),
        })),
      ),
    [data],
  );

  /* ---------------------------------------------------------------------
     Category doughnut
     --------------------------------------------------------------------- */
  useEffect(() => {
    if (donutChartRef.current) {
      donutChartRef.current.destroy();
      donutChartRef.current = null;
    }
    if (!data || !donutCanvasRef.current || mergedCategories.length === 0) return;

    donutChartRef.current = new Chart(donutCanvasRef.current, {
      type: 'doughnut',
      data: {
        labels: mergedCategories.map((c) => c.category),
        datasets: [
          {
            data: mergedCategories.map((c) => c.amount),
            backgroundColor: mergedCategories.map(
              (_, idx) => CHART_PALETTE[idx % CHART_PALETTE.length],
            ),
            borderColor: '#fffaf4',
            borderWidth: 2,
            hoverOffset: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '66%',
        animation: { duration: 520, easing: 'easeOutQuart' },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#1a1310',
            padding: 10,
            cornerRadius: 10,
            titleFont: { family: 'Manrope, sans-serif', size: 12, weight: 700 },
            bodyFont: { family: 'Manrope, sans-serif', size: 12 },
            callbacks: {
              label: (ctx) =>
                ` ${ctx.label}: ${maskCurrency(Number(ctx.raw || 0), isBalanceHidden)}`,
            },
          },
        },
      },
    });

    return () => {
      if (donutChartRef.current) {
        donutChartRef.current.destroy();
        donutChartRef.current = null;
      }
    };
  }, [data, mergedCategories, isBalanceHidden]);

  /* ---------------------------------------------------------------------
     6-month cashflow bars
     --------------------------------------------------------------------- */
  useEffect(() => {
    if (barChartRef.current) {
      barChartRef.current.destroy();
      barChartRef.current = null;
    }
    if (!data || !barCanvasRef.current) return;

    const months = Array.from(
      new Set([
        ...data.monthly_income.map((m) => m.month),
        ...data.monthly_expenses.map((m) => m.month),
      ]),
    )
      .sort()
      .slice(-6);
    if (months.length === 0) return;

    const incByMonth = new Map(data.monthly_income.map((m) => [m.month, Number(m.amount || 0)]));
    const expByMonth = new Map(data.monthly_expenses.map((m) => [m.month, Number(m.amount || 0)]));

    barChartRef.current = new Chart(barCanvasRef.current, {
      type: 'bar',
      data: {
        labels: months.map((m) => {
          const [y, mo] = m.split('-').map(Number);
          if (!y || !mo) return m;
          return new Date(y, mo - 1, 1).toLocaleDateString('en-IN', { month: 'short' });
        }),
        datasets: [
          {
            label: 'Income',
            data: months.map((m) => incByMonth.get(m) ?? 0),
            backgroundColor: '#0c9267',
            borderRadius: 6,
            maxBarThickness: 18,
          },
          {
            label: 'Expenses',
            data: months.map((m) => expByMonth.get(m) ?? 0),
            backgroundColor: '#ff6a3d',
            borderRadius: 6,
            maxBarThickness: 18,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 520, easing: 'easeOutQuart' },
        scales: {
          x: {
            grid: { display: false },
            border: { display: false },
            ticks: { color: '#6e6056', font: { size: 11, family: 'Manrope, sans-serif', weight: 700 } },
          },
          y: {
            grid: { color: 'rgba(26, 19, 16, 0.07)' },
            border: { display: false },
            ticks: {
              color: '#6e6056',
              font: { size: 10, family: 'Manrope, sans-serif' },
              maxTicksLimit: 5,
              callback: (value) =>
                isBalanceHidden ? '••' : `₹${Number(value).toLocaleString('en-IN')}`,
            },
          },
        },
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: '#3a2e26',
              boxWidth: 9,
              boxHeight: 9,
              usePointStyle: true,
              pointStyle: 'circle',
              padding: 14,
              font: { size: 11, family: 'Manrope, sans-serif', weight: 700 },
            },
          },
          tooltip: {
            backgroundColor: '#1a1310',
            padding: 10,
            cornerRadius: 10,
            titleFont: { family: 'Manrope, sans-serif', size: 12, weight: 700 },
            bodyFont: { family: 'Manrope, sans-serif', size: 12 },
            callbacks: {
              label: (ctx) =>
                ` ${ctx.dataset.label}: ${maskCurrency(Number(ctx.raw || 0), isBalanceHidden)}`,
            },
          },
        },
      },
    });

    return () => {
      if (barChartRef.current) {
        barChartRef.current.destroy();
        barChartRef.current = null;
      }
    };
  }, [data, isBalanceHidden]);

  const savingsRate =
    data && Number(data.total_income || 0) > 0
      ? Math.round((Number(data.savings || 0) / Number(data.total_income || 0)) * 100)
      : null;
  const comparison = data?.monthly_comparison;
  const compareDiff = Number(comparison?.difference || 0);
  const hasTrend =
    Boolean(data) &&
    ((data?.monthly_income?.length ?? 0) > 0 || (data?.monthly_expenses?.length ?? 0) > 0);

  return (
    <div className="screen analytics-screen">
      <div className="page-head">
        <div className="page-head__copy">
          <span className="eyebrow eyebrow--brand">Analytics</span>
          <h1 className="page-title">Insights</h1>
          <p className="page-sub">Where your money goes, and how this month compares.</p>
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={() => void loadAnalytics(true)}
          disabled={loading || refreshing}
          aria-label="Refresh analytics"
        >
          <RefreshCw size={17} className={loading || refreshing ? 'spin' : ''} />
        </button>
      </div>

      <div className="analytics-controls">
        <button type="button" className="month-pill" onClick={onOpenMonth}>
          <CalendarDays size={15} />
          <span>{formatMonthLabel(selectedMonth)}</span>
          <ChevronDown size={14} />
        </button>
        {isBalanceHidden && (
          <span className="analytics-mask-note">Balances hidden</span>
        )}
      </div>

      {isBalanceHidden && (
        <p className="fine-print analytics-mask-hint" role="note">
          Amounts are masked while balances are hidden. Percentages and trends stay visible.
        </p>
      )}

      {error && (
        <div className="error-block" role="alert">
          <span className="error-block__icon" aria-hidden="true">
            <TriangleExclamationPoint size={21} />
          </span>
          <strong className="error-block__title">Couldn&apos;t load analytics</strong>
          <p className="error-block__text">{error}</p>
          <button
            type="button"
            className="btn btn--ink btn--sm"
            onClick={() => void loadAnalytics(true)}
          >
            <RefreshCw size={15} />
            Try again
          </button>
        </div>
      )}

      {loading && !data && !error && (
        <div className="analytics-skeleton" aria-busy="true" aria-label="Loading analytics">
          <div className="skeleton analytics-skeleton__stats" />
          <div className="skeleton analytics-skeleton__chart" />
          <div className="skeleton analytics-skeleton__chart" />
        </div>
      )}

      {data && (
        <div className={`analytics-body${refreshing ? ' is-refreshing' : ''}`}>
          <section className="analytics-stats" aria-label="Period summary">
            <div className="analytics-stat analytics-stat--in">
              <span className="analytics-stat__ico" aria-hidden="true">
                <ArrowDownLeft size={15} />
              </span>
              <span className="analytics-stat__label">Income</span>
              <strong className="analytics-stat__value num">
                {maskCurrency(Number(data.total_income || 0), isBalanceHidden)}
              </strong>
            </div>
            <div className="analytics-stat analytics-stat--out">
              <span className="analytics-stat__ico" aria-hidden="true">
                <ArrowUpRight size={15} />
              </span>
              <span className="analytics-stat__label">Expenses</span>
              <strong className="analytics-stat__value num">
                {maskCurrency(Number(data.total_expenses || 0), isBalanceHidden)}
              </strong>
            </div>
            <div className="analytics-stat analytics-stat--save">
              <span className="analytics-stat__ico" aria-hidden="true">
                <PiggyBank size={15} />
              </span>
              <span className="analytics-stat__label">Net saved</span>
              <strong className="analytics-stat__value num">
                {maskCurrency(Number(data.savings || 0), isBalanceHidden)}
              </strong>
            </div>
            <div className="analytics-stat analytics-stat--rate">
              <span className="analytics-stat__ico" aria-hidden="true">
                <Target size={15} />
              </span>
              <span className="analytics-stat__label">Savings rate</span>
              <strong className="analytics-stat__value num">
                {isBalanceHidden ? '••••' : savingsRate !== null ? `${savingsRate}%` : '—'}
              </strong>
            </div>
          </section>

          <div className="analytics-meta-line">
            <span>
              <b>{data.total_transactions}</b> transaction{data.total_transactions === 1 ? '' : 's'}
              {' · '}
              {data.income_transactions} in / {data.expense_transactions} out
            </span>
            <span>{formatMonthLabel(selectedMonth)}</span>
          </div>

          {comparison?.previous_month && (
            <section className="card analytics-compare" aria-label="Month over month spending">
              <span
                className={`analytics-compare__ico ${
                  compareDiff > 0 ? 'is-up' : compareDiff < 0 ? 'is-down' : ''
                }`}
                aria-hidden="true"
              >
                {compareDiff > 0 ? (
                  <TrendingUp size={18} />
                ) : compareDiff < 0 ? (
                  <TrendingDown size={18} />
                ) : (
                  <Sparkles size={18} />
                )}
              </span>
              <div className="analytics-compare__body">
                <span className="analytics-compare__kicker">
                  vs {formatMonthLabel(comparison.previous_month)}
                </span>
                <strong className="analytics-compare__title">
                  {compareDiff === 0
                    ? 'Spending held steady'
                    : comparison.percentage_change === null
                      ? `Spent ${maskCurrency(Number(comparison.current_expenses || 0), isBalanceHidden)} this period`
                      : `Spending ${compareDiff > 0 ? 'up' : 'down'} ${maskCurrency(
                          Math.abs(compareDiff),
                          isBalanceHidden,
                        )}`}
                </strong>
                <span className="analytics-compare__sub">
                  {compareDiff === 0
                    ? `Same as ${formatMonthLabel(comparison.previous_month)}.`
                    : comparison.percentage_change === null
                      ? `No prior expenses recorded in ${formatMonthLabel(comparison.previous_month)}.`
                      : `${comparison.percentage_change >= 0 ? '+' : ''}${
                          comparison.percentage_change
                        }% compared to last month.`}
                </span>
              </div>
            </section>
          )}

          {data.total_transactions === 0 && (
            <section className="card analytics-empty">
              <span className="empty__icon" aria-hidden="true">
                <Sparkles size={22} />
              </span>
              <strong className="empty__title">A quiet {formatMonthLabel(selectedMonth)}</strong>
              <p className="empty__text">
                No transactions recorded in this period yet. Add one and the charts will wake up.
              </p>
              <div className="chip-row" style={{ justifyContent: 'center' }}>
                <button
                  type="button"
                  className="btn btn--soft btn--sm"
                  onClick={() => onAdd('income')}
                >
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
            </section>
          )}

          <section className="analytics-section" aria-label="AI signals">
            <div className="section-head">
              <div>
                <span className="eyebrow eyebrow--brand">Kuberix signals</span>
                <h2 className="section-title">What stands out</h2>
              </div>
              <button type="button" className="section-action" onClick={onOpenAdvisor}>
                Ask advisor
                <ArrowRight size={14} />
              </button>
            </div>
            {insights.length > 0 ? (
              <div className="analytics-insights">
                {insights.map((item, idx) => {
                  const tone = insightTone(item.type);
                  return (
                    <div
                      key={`${item.title}-${idx}`}
                      className={`insight-card insight-card--${tone} analytics-insight`}
                    >
                      <span className="insight-card__icon" aria-hidden="true">
                        <InsightGlyph tone={tone} />
                      </span>
                      <span className="insight-card__body">
                        <span className="insight-card__title">{item.title}</span>
                        <span className="insight-card__text">{item.message}</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="analytics-muted-note">
                Add a few transactions to unlock personalized signals.
              </p>
            )}
          </section>

          <section className="card analytics-chart-card" aria-label="Spending by category">
            <div className="section-head">
              <div>
                <span className="eyebrow">Category mix</span>
                <h2 className="section-title">Spending by category</h2>
              </div>
              {data.highest_spending_category && (
                <span className="badge badge--brand">
                  Top: {titleCaseCategory(data.highest_spending_category.category)}
                </span>
              )}
            </div>

            {mergedCategories.length > 0 ? (
              <>
                <div className="analytics-donut-wrap">
                  <canvas ref={donutCanvasRef} aria-label="Expense distribution by category" role="img" />
                </div>
                <div className="analytics-cat-list">
                  {mergedCategories.map((cat, idx) => {
                    const meta = getCategoryMeta(cat.category);
                    const Icon = meta.icon;
                    const totalExp = Number(data.total_expenses || 0);
                    const pct = totalExp > 0 ? Math.round((cat.amount / totalExp) * 100) : 0;
                    return (
                      <div key={cat.category} className="analytics-cat">
                        <span
                          className="analytics-cat__swatch"
                          style={{ background: CHART_PALETTE[idx % CHART_PALETTE.length] }}
                          aria-hidden="true"
                        />
                        <span className={`tx-row__icon ${meta.tone}`} aria-hidden="true">
                          <Icon size={16} />
                        </span>
                        <span className="analytics-cat__main">
                          <span className="analytics-cat__name">
                            <strong>{cat.category}</strong>
                            <em>{pct}%</em>
                          </span>
                          <span className="bar bar--sm" aria-hidden="true">
                            <i
                              className={idx === 0 ? 'is-warm' : 'is-cool'}
                              style={{ width: `${Math.max(4, Math.min(100, pct))}%` }}
                            />
                          </span>
                        </span>
                        <strong className="analytics-cat__amt num">
                          {maskCurrency(cat.amount, isBalanceHidden)}
                        </strong>
                      </div>
                    );
                  })}
                </div>
                {data.categories_truncated && (
                  <p className="fine-print">Showing the largest categories in this period.</p>
                )}
              </>
            ) : (
              <div className="empty">
                <span className="empty__icon" aria-hidden="true">
                  <PiggyBank size={22} />
                </span>
                <strong className="empty__title">No expenses in this period</strong>
                <p className="empty__text">
                  Once you record an expense, its category share will appear here.
                </p>
              </div>
            )}
          </section>

          <section className="card analytics-chart-card" aria-label="Six month cashflow trend">
            <div className="section-head">
              <div>
                <span className="eyebrow">Trend</span>
                <h2 className="section-title">6-month cashflow</h2>
              </div>
              <span className="badge badge--neutral">All-time history</span>
            </div>
            {hasTrend ? (
              <div className="analytics-bars-wrap">
                <canvas ref={barCanvasRef} aria-label="Income and expenses over the last six months" role="img" />
              </div>
            ) : (
              <div className="empty">
                <span className="empty__icon" aria-hidden="true">
                  <TrendingUp size={22} />
                </span>
                <strong className="empty__title">No trend yet</strong>
                <p className="empty__text">
                  Add income or expenses across months to see how your cashflow moves.
                </p>
              </div>
            )}
          </section>

          <p className="analytics-footnote">
            Trends are computed from your full server history; tiles follow the selected period.
          </p>
        </div>
      )}
    </div>
  );
};

export default AnalyticsScreen;
