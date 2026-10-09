import React, { useState } from 'react';
import { X, TrendingUp, ShoppingBag } from 'lucide-react';

interface TransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddIncome: (data: { amount: number; source: string }) => void;
  onAddExpense: (data: { amount: number; category: string; description?: string }) => void;
}

export const TransactionModal: React.FC<TransactionModalProps> = ({
  isOpen,
  onClose,
  onAddIncome,
  onAddExpense,
}) => {
  const [type, setType] = useState<'expense' | 'income'>('expense');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('food');
  const [source, setSource] = useState('Salary');
  const [description, setDescription] = useState('');

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) return;

    if (type === 'income') {
      onAddIncome({
        amount: parsedAmount,
        source: source.trim() || 'Salary',
      });
    } else {
      onAddExpense({
        amount: parsedAmount,
        category: category.trim() || 'Other',
        description: description.trim() || undefined,
      });
    }

    setAmount('');
    setDescription('');
    onClose();
  };

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      background: 'rgba(0, 0, 0, 0.75)',
      backdropFilter: 'blur(8px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 50,
      padding: '1rem'
    }}>
      <div className="glass-panel" style={{
        width: '100%',
        maxWidth: '460px',
        padding: '2rem',
        background: 'rgba(15, 23, 42, 0.95)',
        border: '1px solid rgba(255, 255, 255, 0.12)',
        borderRadius: 'var(--radius-lg)',
        position: 'relative'
      }}>
        {/* Close Button */}
        <button
          onClick={onClose}
          style={{
            position: 'absolute',
            top: '1.25rem',
            right: '1.25rem',
            background: 'none',
            border: 'none',
            color: 'var(--text-muted)',
            cursor: 'pointer'
          }}
        >
          <X size={20} />
        </button>

        <h2 style={{ fontSize: '1.25rem', fontWeight: 800, marginBottom: '1.25rem' }}>
          Record New Entry
        </h2>

        {/* Type Switcher */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: '0.5rem',
          background: 'rgba(255, 255, 255, 0.04)',
          padding: '0.35rem',
          borderRadius: 'var(--radius-sm)',
          marginBottom: '1.5rem'
        }}>
          <button
            type="button"
            onClick={() => setType('expense')}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.45rem',
              padding: '0.6rem',
              borderRadius: '6px',
              border: 'none',
              background: type === 'expense' ? 'var(--accent-rose)' : 'transparent',
              color: 'white',
              fontWeight: 600,
              fontSize: '0.85rem',
              cursor: 'pointer'
            }}
          >
            <ShoppingBag size={16} /> Outflow (Expense)
          </button>

          <button
            type="button"
            onClick={() => setType('income')}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.45rem',
              padding: '0.6rem',
              borderRadius: '6px',
              border: 'none',
              background: type === 'income' ? 'var(--accent-emerald)' : 'transparent',
              color: 'white',
              fontWeight: 600,
              fontSize: '0.85rem',
              cursor: 'pointer'
            }}
          >
            <TrendingUp size={16} /> Inflow (Income)
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.35rem' }}>
              Amount (₹)
            </label>
            <input
              type="number"
              step="any"
              placeholder="0.00"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              required
              autoFocus
              style={{ width: '100%', fontSize: '1.1rem', fontWeight: 700 }}
            />
          </div>

          {type === 'expense' ? (
            <>
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.35rem' }}>
                  Category
                </label>
                <select
                  value={category}
                  onChange={e => setCategory(e.target.value)}
                  style={{ width: '100%' }}
                >
                  <option value="food">Food &amp; Dining</option>
                  <option value="shopping">Shopping &amp; Retail</option>
                  <option value="bills">Bills &amp; Utilities</option>
                  <option value="travel">Travel &amp; Commute</option>
                  <option value="entertainment">Entertainment</option>
                  <option value="health">Healthcare &amp; Fitness</option>
                  <option value="education">Education</option>
                  <option value="other">Other Discretionary</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.35rem' }}>
                  Description (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Grocery restock, Dinner with friends"
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  style={{ width: '100%' }}
                />
              </div>
            </>
          ) : (
            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.35rem' }}>
                Income Source
              </label>
              <input
                type="text"
                placeholder="e.g. Primary Salary, Dividend, Freelance"
                value={source}
                onChange={e => setSource(e.target.value)}
                required
                style={{ width: '100%' }}
              />
            </div>
          )}

          <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1rem' }}>
            <button
              type="button"
              onClick={onClose}
              className="btn btn-secondary"
              style={{ flex: 1 }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={type === 'income' ? 'btn btn-emerald' : 'btn btn-rose'}
              style={{ flex: 1 }}
            >
              Confirm Entry
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
