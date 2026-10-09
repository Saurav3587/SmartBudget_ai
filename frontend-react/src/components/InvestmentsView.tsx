import React, { useState } from 'react';
import { TrendingUp, Plus, Briefcase } from 'lucide-react';
import type { Holding } from '../types';
import { formatINR } from '../utils/format';

interface InvestmentsViewProps {
  holdings: Holding[];
  isBalanceHidden: boolean;
  onAddHolding: (data: { asset_name: string; asset_symbol: string; quantity: number; average_buy_price: number }) => void;
}

export const InvestmentsView: React.FC<InvestmentsViewProps> = ({
  holdings,
  isBalanceHidden,
  onAddHolding,
}) => {
  const [showAddForm, setShowAddForm] = useState(false);
  const [assetName, setAssetName] = useState('');
  const [assetSymbol, setAssetSymbol] = useState('');
  const [quantity, setQuantity] = useState('');
  const [buyPrice, setBuyPrice] = useState('');

  const totalInvested = holdings.reduce((sum, h) => sum + (h.quantity * h.average_buy_price), 0);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!assetName || !assetSymbol || !quantity || !buyPrice) return;
    onAddHolding({
      asset_name: assetName,
      asset_symbol: assetSymbol.toUpperCase(),
      quantity: parseFloat(quantity),
      average_buy_price: parseFloat(buyPrice),
    });
    setAssetName('');
    setAssetSymbol('');
    setQuantity('');
    setBuyPrice('');
    setShowAddForm(false);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.75rem', padding: '2rem' }}>
      
      {/* Portfolio Metrics */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
        gap: '1.25rem'
      }}>
        <div className="glass-panel" style={{ padding: '1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
              Total Portfolio Invested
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
              <Briefcase size={18} />
            </div>
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, marginTop: '0.75rem', color: '#f8fafc' }}>
            {formatINR(totalInvested, isBalanceHidden)}
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.4rem' }}>
            Across {holdings.length} tracked asset positions
          </div>
        </div>

        <div className="glass-panel" style={{ padding: '1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
              Capital Allocation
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
          <div style={{ fontSize: '1.75rem', fontWeight: 800, marginTop: '0.75rem', color: '#34d399' }}>
            Active Growth
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.4rem' }}>
            Equity, Index Funds &amp; Liquid Assets
          </div>
        </div>
      </div>

      {/* Header and Add Button */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 700 }}>Asset Holdings Portfolio</h2>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Track equity positions, average purchase prices, and allocations
          </p>
        </div>

        <button onClick={() => setShowAddForm(prev => !prev)} className="btn btn-primary">
          <Plus size={16} /> {showAddForm ? 'Close Form' : 'Add Position'}
        </button>
      </div>

      {/* Add Holding Form */}
      {showAddForm && (
        <form onSubmit={handleSubmit} className="glass-panel" style={{
          padding: '1.5rem',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '1rem',
          alignItems: 'flex-end',
          background: 'rgba(15, 23, 42, 0.95)',
          border: '1px solid rgba(99, 102, 241, 0.3)'
        }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '0.4rem' }}>Asset Name</label>
            <input
              type="text"
              placeholder="e.g. Reliance Industries"
              value={assetName}
              onChange={e => setAssetName(e.target.value)}
              required
              style={{ width: '100%' }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '0.4rem' }}>Symbol / Ticker</label>
            <input
              type="text"
              placeholder="e.g. RELIANCE.NS"
              value={assetSymbol}
              onChange={e => setAssetSymbol(e.target.value)}
              required
              style={{ width: '100%' }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '0.4rem' }}>Quantity</label>
            <input
              type="number"
              step="any"
              placeholder="e.g. 15"
              value={quantity}
              onChange={e => setQuantity(e.target.value)}
              required
              style={{ width: '100%' }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '0.4rem' }}>Avg Buy Price (₹)</label>
            <input
              type="number"
              step="any"
              placeholder="e.g. 2450.00"
              value={buyPrice}
              onChange={e => setBuyPrice(e.target.value)}
              required
              style={{ width: '100%' }}
            />
          </div>

          <button type="submit" className="btn btn-emerald" style={{ height: '42px' }}>
            Save Position
          </button>
        </form>
      )}

      {/* Holdings Table */}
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
              <th style={{ padding: '1rem 1.5rem' }}>Asset Name</th>
              <th style={{ padding: '1rem 1.5rem' }}>Ticker Symbol</th>
              <th style={{ padding: '1rem 1.5rem', textAlign: 'right' }}>Quantity</th>
              <th style={{ padding: '1rem 1.5rem', textAlign: 'right' }}>Avg Price</th>
              <th style={{ padding: '1rem 1.5rem', textAlign: 'right' }}>Total Invested</th>
            </tr>
          </thead>
          <tbody>
            {holdings.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ padding: '3rem 1.5rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                  No stock or mutual fund holdings recorded yet. Add your first position above!
                </td>
              </tr>
            ) : (
              holdings.map((h) => {
                const totalValue = h.quantity * h.average_buy_price;
                return (
                  <tr
                    key={h.id}
                    style={{ borderBottom: '1px solid var(--border-subtle)' }}
                    onMouseEnter={e => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.02)'}
                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                  >
                    <td style={{ padding: '1rem 1.5rem', fontWeight: 600, color: '#f8fafc' }}>
                      {h.asset_name}
                    </td>
                    <td style={{ padding: '1rem 1.5rem' }}>
                      <span className="badge badge-indigo">
                        {h.asset_symbol}
                      </span>
                    </td>
                    <td style={{ padding: '1rem 1.5rem', textAlign: 'right', color: 'var(--text-secondary)' }}>
                      {h.quantity}
                    </td>
                    <td style={{ padding: '1rem 1.5rem', textAlign: 'right', color: 'var(--text-secondary)' }}>
                      {formatINR(h.average_buy_price, isBalanceHidden)}
                    </td>
                    <td style={{ padding: '1rem 1.5rem', textAlign: 'right', fontWeight: 700, color: '#34d399' }}>
                      {formatINR(totalValue, isBalanceHidden)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

    </div>
  );
};
