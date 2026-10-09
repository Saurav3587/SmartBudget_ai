import React, { useState } from 'react';
import { Eye, Plus } from 'lucide-react';
import type { WatchlistItem } from '../types';

interface WatchlistViewProps {
  watchlist: WatchlistItem[];
  onAddWatchlist: (data: { asset_name: string; asset_type: string; asset_symbol?: string }) => void;
}

export const WatchlistView: React.FC<WatchlistViewProps> = ({ watchlist, onAddWatchlist }) => {
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [type, setType] = useState('Stock');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name) return;
    onAddWatchlist({
      asset_name: name,
      asset_symbol: symbol.toUpperCase(),
      asset_type: type,
    });
    setName('');
    setSymbol('');
    setShowAdd(false);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.75rem', padding: '2rem' }}>
      
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 700 }}>Market Watchlist</h2>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Monitor equity symbols and assets you plan to invest in
          </p>
        </div>

        <button onClick={() => setShowAdd(prev => !prev)} className="btn btn-primary">
          <Plus size={16} /> {showAdd ? 'Close' : 'Add to Watchlist'}
        </button>
      </div>

      {showAdd && (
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
              placeholder="e.g. Tata Consultancy Services"
              value={name}
              onChange={e => setName(e.target.value)}
              required
              style={{ width: '100%' }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '0.4rem' }}>Ticker Symbol</label>
            <input
              type="text"
              placeholder="e.g. TCS.NS"
              value={symbol}
              onChange={e => setSymbol(e.target.value)}
              style={{ width: '100%' }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '0.4rem' }}>Asset Type</label>
            <select
              value={type}
              onChange={e => setType(e.target.value)}
              style={{ width: '100%' }}
            >
              <option value="Stock">Stock</option>
              <option value="Mutual Fund">Mutual Fund</option>
              <option value="ETF">ETF</option>
              <option value="Crypto">Crypto</option>
            </select>
          </div>

          <button type="submit" className="btn btn-emerald" style={{ height: '42px' }}>
            Add Asset
          </button>
        </form>
      )}

      {/* Grid of Watchlist Cards */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
        gap: '1.25rem'
      }}>
        {watchlist.length === 0 ? (
          <div className="glass-panel" style={{ padding: '3rem', textAlign: 'center', gridColumn: '1 / -1', color: 'var(--text-muted)' }}>
            No assets in your watchlist yet. Add assets to keep track of their performance!
          </div>
        ) : (
          watchlist.map((item) => (
            <div key={item.id} className="glass-panel" style={{ padding: '1.25rem', position: 'relative' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <h3 style={{ fontSize: '1rem', fontWeight: 700, color: '#f8fafc' }}>
                    {item.asset_name}
                  </h3>
                  <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.4rem' }}>
                    {item.asset_symbol && (
                      <span className="badge badge-indigo">
                        {item.asset_symbol}
                      </span>
                    )}
                    <span className="badge badge-amber">
                      {item.asset_type}
                    </span>
                  </div>
                </div>

                <div style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '8px',
                  background: 'rgba(255, 255, 255, 0.05)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#818cf8'
                }}>
                  <Eye size={16} />
                </div>
              </div>
            </div>
          ))
        )}
      </div>

    </div>
  );
};
