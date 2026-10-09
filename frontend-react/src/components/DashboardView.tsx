import React from 'react';
import { 
  TrendingUp, 
  TrendingDown, 
  PiggyBank, 
  PieChart, 
  ArrowUpRight, 
  ArrowDownRight,
  Sparkles,
  ShoppingBag
} from 'lucide-react';
import type { DashboardData, Income, Expense } from '../types';
import { formatINR, formatDate } from '../utils/format';

interface DashboardViewProps {
  data: DashboardData | null;
  incomes: Income[];
  expenses: Expense[];
  isBalanceHidden: boolean;
  onOpenAdvisor: () => void;
  onViewAllTransactions: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  data,
  incomes,
  expenses,
  isBalanceHidden,
  onOpenAdvisor,
  onViewAllTransactions,
}) => {
  const totalIncome = data?.total_income || 0;
  const totalExpenses = data?.total_expenses || 0;
  const balance = data?.balance || (totalIncome - totalExpenses);
  const savingsRate = totalIncome > 0 ? Math.max(0, Math.round(((totalIncome - totalExpenses) / totalIncome) * 100)) : 0;
  const categories = data?.expense_categories || [];

  // Combine top 5 recent activities
  const recentItems = [
    ...incomes.map(i => ({ id: `inc-${i.id}`, type: 'income' as const, label: i.source, amount: i.amount, date: i.created_at })),
    ...expenses.map(e => ({ id: `exp-${e.id}`, type: 'expense' as const, label: e.category, amount: e.amount, date: e.created_at })),
  ].sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime()).slice(0, 5);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.75rem', padding: '2rem' }}>
      
      {/* 1. TOP STATS CARDS */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
        gap: '1.25rem'
      }}>
        {/* Income Card */}
        <div className="glass-panel" style={{ padding: '1.5rem', position: 'relative', overflow: 'hidden' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
              Monthly Inflows
            </span>
            <div style={{
              width: '36px',
              height: '36px',
              borderRadius: '8px',
              background: 'rgba(16, 185, 129, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#34d399'
            }}>
              <TrendingUp size={18} />
            </div>
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, marginTop: '0.75rem', color: '#f8fafc' }}>
            {formatINR(totalIncome, isBalanceHidden)}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.5rem', fontSize: '0.78rem', color: '#34d399' }}>
            <ArrowUpRight size={14} />
            <span>Verified credited earnings</span>
          </div>
        </div>

        {/* Expenses Card */}
        <div className="glass-panel" style={{ padding: '1.5rem', position: 'relative', overflow: 'hidden' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
              Monthly Outflows
            </span>
            <div style={{
              width: '36px',
              height: '36px',
              borderRadius: '8px',
              background: 'rgba(244, 63, 94, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#fb7185'
            }}>
              <TrendingDown size={18} />
            </div>
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, marginTop: '0.75rem', color: '#f8fafc' }}>
            {formatINR(totalExpenses, isBalanceHidden)}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.5rem', fontSize: '0.78rem', color: '#fb7185' }}>
            <ArrowDownRight size={14} />
            <span>Discretionary &amp; essential costs</span>
          </div>
        </div>

        {/* Net Savings Card */}
        <div className="glass-panel" style={{ padding: '1.5rem', position: 'relative', overflow: 'hidden' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
              Net Liquid Savings
            </span>
            <div style={{
              width: '36px',
              height: '36px',
              borderRadius: '8px',
              background: 'rgba(99, 102, 241, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#818cf8'
            }}>
              <PiggyBank size={18} />
            </div>
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, marginTop: '0.75rem', color: '#818cf8' }}>
            {formatINR(balance, isBalanceHidden)}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.5rem', fontSize: '0.78rem', color: '#818cf8' }}>
            <span className="badge badge-indigo" style={{ padding: '0.1rem 0.4rem', fontSize: '0.7rem' }}>
              {savingsRate}% Savings Rate
            </span>
          </div>
        </div>
      </div>

      {/* 2. AI INTELLIGENCE HIGHLIGHT BANNER */}
      <div className="glass-panel" style={{
        padding: '1.25rem 1.75rem',
        background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.12), rgba(6, 182, 212, 0.05))',
        border: '1px solid rgba(99, 102, 241, 0.3)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '1rem'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <div style={{
            width: '42px',
            height: '42px',
            borderRadius: '12px',
            background: 'linear-gradient(135deg, #6366f1, #06b6d4)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'white',
            boxShadow: '0 4px 15px rgba(99, 102, 241, 0.4)'
          }}>
            <Sparkles size={22} />
          </div>
          <div>
            <h3 style={{ fontSize: '1.05rem', fontWeight: 700, color: '#f8fafc' }}>
              Kuberix AI Wealth Copilot Ready
            </h3>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Ask your advisor to calculate emergency fund runways, 50/30/20 budget allocations, or optimize your top category outflow.
            </p>
          </div>
        </div>

        <button onClick={onOpenAdvisor} className="btn btn-primary">
          <Sparkles size={16} /> Consult Advisor
        </button>
      </div>

      {/* 3. LOWER SECTION: CATEGORY SPREAD & RECENT ACTIVITY */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
        gap: '1.5rem'
      }}>
        
        {/* Category Breakdown */}
        <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <PieChart size={18} color="#818cf8" />
              <h3 style={{ fontSize: '1rem', fontWeight: 700 }}>Expense Category Distribution</h3>
            </div>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              {categories.length} categories
            </span>
          </div>

          {categories.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
              No expense categories recorded yet this month.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
              {categories.map((cat, idx) => {
                const percentage = totalExpenses > 0 ? Math.round((cat.amount / totalExpenses) * 100) : 0;
                const colors = ['#6366f1', '#06b6d4', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6'];
                const color = colors[idx % colors.length];

                return (
                  <div key={cat.category} style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                      <span style={{ fontWeight: 600, color: '#e2e8f0', textTransform: 'capitalize' }}>
                        {cat.category}
                      </span>
                      <span style={{ color: 'var(--text-secondary)' }}>
                        {formatINR(cat.amount, isBalanceHidden)} ({percentage}%)
                      </span>
                    </div>
                    {/* Progress track */}
                    <div style={{
                      height: '6px',
                      background: 'rgba(255, 255, 255, 0.06)',
                      borderRadius: '99px',
                      overflow: 'hidden'
                    }}>
                      <div style={{
                        width: `${percentage}%`,
                        height: '100%',
                        background: color,
                        borderRadius: '99px',
                        transition: 'width 0.5s ease'
                      }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent Transactions List */}
        <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem' }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 700 }}>Recent Ledger Entries</h3>
            <button
              onClick={onViewAllTransactions}
              style={{
                background: 'none',
                border: 'none',
                color: '#818cf8',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              View all &rarr;
            </button>
          </div>

          {recentItems.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
              No transactions added yet. Click &quot;New Entry&quot; above to log your first income or expense!
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {recentItems.map(item => (
                <div
                  key={item.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.75rem 1rem',
                    borderRadius: 'var(--radius-sm)',
                    background: 'rgba(255, 255, 255, 0.02)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <div style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '8px',
                      background: item.type === 'income' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(244, 63, 94, 0.12)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: item.type === 'income' ? '#34d399' : '#fb7185'
                    }}>
                      {item.type === 'income' ? <TrendingUp size={16} /> : <ShoppingBag size={16} />}
                    </div>
                    <div>
                      <div style={{ fontSize: '0.85rem', fontWeight: 600, color: '#f8fafc', textTransform: 'capitalize' }}>
                        {item.label}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                        {formatDate(item.date)}
                      </div>
                    </div>
                  </div>

                  <div style={{
                    fontSize: '0.9rem',
                    fontWeight: 700,
                    color: item.type === 'income' ? '#34d399' : '#fb7185'
                  }}>
                    {item.type === 'income' ? '+' : '-'} {formatINR(item.amount, isBalanceHidden)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

      </div>
    </div>
  );
};
