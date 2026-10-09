import React, { useState } from 'react';
import { 
  Search, 
  Trash2, 
  TrendingUp, 
  ShoppingBag,
  Plus
} from 'lucide-react';
import type { Income, Expense } from '../types';
import { formatINR, formatDate } from '../utils/format';

interface TransactionsViewProps {
  incomes: Income[];
  expenses: Expense[];
  isBalanceHidden: boolean;
  onDeleteExpense: (id: number) => void;
  onOpenAddModal: () => void;
}

export const TransactionsView: React.FC<TransactionsViewProps> = ({
  incomes,
  expenses,
  isBalanceHidden,
  onDeleteExpense,
  onOpenAddModal,
}) => {
  const [filterType, setFilterType] = useState<'all' | 'income' | 'expense'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const unifiedTransactions = [
    ...incomes.map(inc => ({
      id: inc.id,
      type: 'income' as const,
      category: inc.source,
      description: 'Income Credit',
      amount: inc.amount,
      date: inc.created_at,
    })),
    ...expenses.map(exp => ({
      id: exp.id,
      type: 'expense' as const,
      category: exp.category,
      description: exp.description || 'Discretionary Outflow',
      amount: exp.amount,
      date: exp.created_at,
    })),
  ].sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());

  const filtered = unifiedTransactions.filter(item => {
    if (filterType !== 'all' && item.type !== filterType) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return item.category.toLowerCase().includes(q) || item.description.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', padding: '2rem' }}>
      
      {/* Controls Bar */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '1rem'
      }}>
        {/* Filter Pills */}
        <div style={{
          display: 'flex',
          gap: '0.35rem',
          background: 'rgba(255, 255, 255, 0.04)',
          padding: '0.3rem',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border-subtle)'
        }}>
          {(['all', 'income', 'expense'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setFilterType(tab)}
              style={{
                background: filterType === tab ? 'var(--accent-primary)' : 'transparent',
                color: filterType === tab ? 'white' : 'var(--text-secondary)',
                border: 'none',
                padding: '0.45rem 1rem',
                borderRadius: '6px',
                fontSize: '0.82rem',
                fontWeight: 600,
                cursor: 'pointer',
                textTransform: 'capitalize',
                transition: 'all 0.15s ease'
              }}
            >
              {tab === 'all' ? 'All Ledger' : tab === 'income' ? 'Inflows' : 'Outflows'}
            </button>
          ))}
        </div>

        {/* Search & Action */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative' }}>
            <Search size={15} color="#94a3b8" style={{ position: 'absolute', left: '0.85rem', top: '50%', transform: 'translateY(-50%)' }} />
            <input
              type="text"
              placeholder="Filter by description or tag..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              style={{ paddingLeft: '2.4rem', width: '260px' }}
            />
          </div>

          <button onClick={onOpenAddModal} className="btn btn-primary">
            <Plus size={16} /> Add Transaction
          </button>
        </div>
      </div>

      {/* Transactions Table Panel */}
      <div className="glass-panel" style={{ overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
          <thead>
            <tr style={{
              background: 'rgba(255, 255, 255, 0.02)',
              borderBottom: '1px solid var(--border-subtle)',
              fontSize: '0.75rem',
              color: 'var(--text-muted)',
              textTransform: 'uppercase',
              letterSpacing: '0.05em'
            }}>
              <th style={{ padding: '1rem 1.5rem' }}>Transaction</th>
              <th style={{ padding: '1rem 1.5rem' }}>Category / Source</th>
              <th style={{ padding: '1rem 1.5rem' }}>Date</th>
              <th style={{ padding: '1rem 1.5rem', textAlign: 'right' }}>Amount</th>
              <th style={{ padding: '1rem 1.5rem', textAlign: 'center' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ padding: '3rem 1.5rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                  No transactions match your current search criteria.
                </td>
              </tr>
            ) : (
              filtered.map(tx => (
                <tr
                  key={`${tx.type}-${tx.id}`}
                  style={{
                    borderBottom: '1px solid var(--border-subtle)',
                    transition: 'background 0.15s ease'
                  }}
                  onMouseEnter={e => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.02)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                >
                  <td style={{ padding: '1rem 1.5rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                      <div style={{
                        width: '32px',
                        height: '32px',
                        borderRadius: '8px',
                        background: tx.type === 'income' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(244, 63, 94, 0.12)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: tx.type === 'income' ? '#34d399' : '#fb7185'
                      }}>
                        {tx.type === 'income' ? <TrendingUp size={16} /> : <ShoppingBag size={16} />}
                      </div>
                      <span style={{ fontSize: '0.88rem', fontWeight: 600, color: '#f8fafc' }}>
                        {tx.description}
                      </span>
                    </div>
                  </td>
                  
                  <td style={{ padding: '1rem 1.5rem' }}>
                    <span className={`badge ${tx.type === 'income' ? 'badge-emerald' : 'badge-indigo'}`} style={{ textTransform: 'capitalize' }}>
                      {tx.category}
                    </span>
                  </td>

                  <td style={{ padding: '1rem 1.5rem', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                    {formatDate(tx.date)}
                  </td>

                  <td style={{
                    padding: '1rem 1.5rem',
                    textAlign: 'right',
                    fontSize: '0.92rem',
                    fontWeight: 700,
                    color: tx.type === 'income' ? '#34d399' : '#fb7185'
                  }}>
                    {tx.type === 'income' ? '+' : '-'} {formatINR(tx.amount, isBalanceHidden)}
                  </td>

                  <td style={{ padding: '1rem 1.5rem', textAlign: 'center' }}>
                    {tx.type === 'expense' ? (
                      <button
                        onClick={() => onDeleteExpense(tx.id)}
                        className="btn btn-secondary"
                        style={{ padding: '0.4rem', color: '#fb7185', border: 'none' }}
                        title="Delete expense"
                      >
                        <Trash2 size={15} />
                      </button>
                    ) : (
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Verified</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
