import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { RefreshCw } from 'lucide-react';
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

interface AnalyticsPayload {
  month: string | null;
  total_income: number;
  total_expenses: number;
  savings: number;
  total_transactions: number;
  income_transactions: number;
  expense_transactions: number;
  highest_spending_category: { category: string; amount: number } | null;
  expense_categories: Array<{ category: string; amount: number }>;
  monthly_income: Array<{ month: string; amount: number }>;
  monthly_expenses: Array<{ month: string; amount: number }>;
  monthly_comparison: {
    current_month: string | null;
    previous_month: string | null;
    current_expenses: number;
    previous_expenses: number;
    difference: number;
    percentage_change: number | null;
  };
}

interface AnalyticsViewProps {
  selectedMonth: string; // 'YYYY-MM' or 'all'
  isBalanceHidden: boolean;
  refreshNonce: number;
  onShowToast: (msg: string) => void;
  onBackHome: () => void;
}

const CHART_PALETTE = [
  '#a16207',
  '#1f1b16',
  '#15803d',
  '#b91c1c',
  '#0f766e',
  '#6d28d9',
  '#c2410c',
  '#475569',
];

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  selectedMonth,
  isBalanceHidden,
  refreshNonce,
  onShowToast,
  onBackHome,
}) => {
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const donutCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const barCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const donutChartRef = useRef<Chart | null>(null);
  const barChartRef = useRef<Chart | null>(null);

  const loadSeqRef = useRef(0);
  const loadAnalytics = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    if (selectedMonth !== 'all' && !isValidMonthKey(selectedMonth)) {
      setData(null);
      setError('Invalid month selected. Pick a valid month to view analytics.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const qs =
        selectedMonth && selectedMonth !== 'all'
          ? `?month=${encodeURIComponent(selectedMonth)}`
          : '';
      const res = await authFetch(`/api/analytics/${qs}`);
      if (seq !== loadSeqRef.current) return; // stale response for an old month
      if (!res) return;
      if (!res.ok) {
        setError('Could not load analytics from the server right now.');
        return;
      }
      const payload = (await res.json()) as AnalyticsPayload;
      if (seq !== loadSeqRef.current) return;
      setData(payload);
    } catch {
      if (seq !== loadSeqRef.current) return;
      setError('Unable to reach server for analytics.');
      onShowToast('Unable to refresh analytics');
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [selectedMonth, onShowToast]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadAnalytics();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadAnalytics, refreshNonce]);

  useEffect(() => {
    if (donutChartRef.current) {
      donutChartRef.current.destroy();
      donutChartRef.current = null;
    }
    const categories = mergeCategoryAmounts(data?.expense_categories);
    if (!data || !donutCanvasRef.current || categories.length === 0) return;

    donutChartRef.current = new Chart(donutCanvasRef.current, {
      type: 'doughnut',
      data: {
        labels: categories.map((c) => c.category),
        datasets: [
          {
            data: categories.map((c) => c.amount),
            backgroundColor: categories.map((_, idx) => CHART_PALETTE[idx % CHART_PALETTE.length]),
            borderColor: '#fdfbf7',
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '64%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: '#4a4239', font: { size: 11, family: 'Manrope, sans-serif' }, boxWidth: 10 },
          },
          tooltip: {
            callbacks: {
              label: (ctx) =>
                `${ctx.label}: ${maskCurrency(Number(ctx.raw || 0), isBalanceHidden)}`,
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
  }, [data, isBalanceHidden]);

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

    const incByMonth = new Map(data.monthly_income.map((m) => [m.month, m.amount]));
    const expByMonth = new Map(data.monthly_expenses.map((m) => [m.month, m.amount]));

    barChartRef.current = new Chart(barCanvasRef.current, {
      type: 'bar',
      data: {
        labels: months,
        datasets: [
          {
            label: 'Income',
            data: months.map((m) => incByMonth.get(m) ?? 0),
            backgroundColor: '#15803d',
            borderRadius: 6,
          },
          {
            label: 'Expenses',
            data: months.map((m) => expByMonth.get(m) ?? 0),
            backgroundColor: '#b91c1c',
            borderRadius: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: '#5e554a', font: { size: 11 } },
          },
          y: {
            grid: { color: 'rgba(31, 27, 22, 0.08)' },
            ticks: {
              color: '#5e554a',
              font: { size: 11 },
              callback: (val) => (isBalanceHidden ? '••' : `₹${Number(val).toLocaleString('en-IN')}`),
            },
          },
        },
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: '#4a4239', font: { size: 11 }, boxWidth: 10 },
          },
          tooltip: {
            callbacks: {
              label: (ctx) =>
                `${ctx.dataset.label}: ${maskCurrency(Number(ctx.raw || 0), isBalanceHidden)}`,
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

  const mergedCategories = mergeCategoryAmounts(data?.expense_categories);
  const savingsRate =
    data && data.total_income > 0 ? Math.round((data.savings / data.total_income) * 100) : null;

  return (
    <div className="app-page analytics-page">
      <div className="page-head-row">
        <div>
          <span className="page-kicker">Full Server Analytics</span>
          <h1 className="page-title">{formatMonthLabel(selectedMonth)}</h1>
        </div>
        <button
          type="button"
          className="ghost-pill-btn"
          onClick={() => void loadAnalytics()}
          disabled={loading}
          aria-label="Refresh analytics"
        >
          <RefreshCw size={14} className={loading ? 'portfolio-spin' : ''} />
          <span>{loading ? 'Updating' : 'Refresh'}</span>
        </button>
      </div>

      {data && (
        <div className="analytics-scope-banner">
          <span>
            {selectedMonth === 'all'
              ? 'Computed across your full server history: '
              : `Computed for ${formatMonthLabel(selectedMonth)} only: `}
            <strong>{data.total_transactions}</strong> transaction
            {data.total_transactions === 1 ? '' : 's'} ({data.income_transactions} income,{' '}
            {data.expense_transactions} expense). The 6-month trend below uses all-time history.
          </span>
        </div>
      )}

      {error && (
        <div className="inline-error-banner" role="alert">
          {error}
        </div>
      )}

      <div className="analytics-stats-grid">
        <div className="analytics-stat-tile">
          <span className="stat-tile-label">Total Income</span>
          <strong className="stat-tile-val income">
            {maskCurrency(data?.total_income ?? 0, isBalanceHidden)}
          </strong>
        </div>
        <div className="analytics-stat-tile">
          <span className="stat-tile-label">Total Expenses</span>
          <strong className="stat-tile-val expense">
            {maskCurrency(data?.total_expenses ?? 0, isBalanceHidden)}
          </strong>
        </div>
        <div className="analytics-stat-tile">
          <span className="stat-tile-label">Net Savings</span>
          <strong className="stat-tile-val">
            {maskCurrency(data?.savings ?? 0, isBalanceHidden)}
          </strong>
        </div>
        <div className="analytics-stat-tile">
          <span className="stat-tile-label">Savings Rate</span>
          <strong className="stat-tile-val">
            {isBalanceHidden ? '••••' : savingsRate !== null ? `${savingsRate}%` : '—'}
          </strong>
        </div>
      </div>

      {data?.monthly_comparison?.previous_month && (
        <section className="section-card analytics-compare-card">
          <div className="section-head-row">
            <h2>Month-over-Month Spend</h2>
            <span className="muted-tag">
              vs {formatMonthLabel(data.monthly_comparison.previous_month)}
            </span>
          </div>
          <p className="analytics-compare-text">
            {data.monthly_comparison.difference === 0
              ? `No change in spending compared to ${formatMonthLabel(data.monthly_comparison.previous_month)}.`
              : data.monthly_comparison.percentage_change === null
                ? `Spent ${maskCurrency(data.monthly_comparison.current_expenses, isBalanceHidden)} this month (no prior month expenses recorded).`
                : `${data.monthly_comparison.difference > 0 ? 'Up' : 'Down'} ${maskCurrency(
                  Math.abs(data.monthly_comparison.difference),
                  isBalanceHidden,
                )} (${data.monthly_comparison.percentage_change >= 0 ? '+' : ''}${
                  data.monthly_comparison.percentage_change
                }%) compared to ${formatMonthLabel(data.monthly_comparison.previous_month)}.`}
          </p>
        </section>
      )}

      <div className="analytics-charts-grid">
        <section className="section-card analytics-chart-card">
          <div className="section-head-row">
            <h2>Spending by Category</h2>
            {data?.highest_spending_category && (
              <span className="muted-tag">Top: {titleCaseCategory(data.highest_spending_category.category)}</span>
            )}
          </div>
          {data && mergedCategories.length > 0 ? (
            <div className="chart-canvas-wrap">
              <canvas ref={donutCanvasRef} />
            </div>
          ) : (
            <p className="empty-state-note">No expense categories recorded for this period yet.</p>
          )}
        </section>

        <section className="section-card analytics-chart-card">
          <div className="section-head-row">
            <h2>6-Month Cashflow Trend</h2>
            <span className="muted-tag">All-time history</span>
          </div>
          {data && (data.monthly_income.length > 0 || data.monthly_expenses.length > 0) ? (
            <div className="chart-canvas-wrap">
              <canvas ref={barCanvasRef} />
            </div>
          ) : (
            <p className="empty-state-note">Add income or expenses to view monthly cashflow trends.</p>
          )}
        </section>
      </div>

      {data && mergedCategories.length > 0 && (
        <section className="section-card">
          <div className="section-head-row">
            <h2>Category Breakdown</h2>
            <span className="muted-tag">{mergedCategories.length} categories</span>
          </div>
          <div className="category-breakdown-list">
            {mergedCategories.map((cat) => {
              const pct =
                data.total_expenses > 0 ? Math.round((cat.amount / data.total_expenses) * 100) : 0;
              return (
                <div key={cat.category} className="category-breakdown-row">
                  <div className="category-breakdown-head">
                    <span>{cat.category}</span>
                    <strong>
                      {maskCurrency(cat.amount, isBalanceHidden)} ({pct}%)
                    </strong>
                  </div>
                  <div className="budget-bar-track">
                    <div className="budget-bar-fill" style={{ width: `${Math.min(100, pct)}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <button type="button" className="back-dashboard-btn" onClick={onBackHome}>
        Back to Home
      </button>
    </div>
  );
};

export default AnalyticsView;
