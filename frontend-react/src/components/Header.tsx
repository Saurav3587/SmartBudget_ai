import React from 'react';
import { Eye, EyeOff, Plus, Calendar } from 'lucide-react';
import type { User } from '../types';

interface HeaderProps {
  currentUser: User | null;
  isBalanceHidden: boolean;
  onToggleBalancePrivacy: () => void;
  onOpenAddModal: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentUser,
  isBalanceHidden,
  onToggleBalancePrivacy,
  onOpenAddModal,
}) => {
  const getGreeting = () => {
    const hours = new Date().getHours();
    if (hours < 12) return 'Good morning';
    if (hours < 17) return 'Good afternoon';
    return 'Good evening';
  };

  const formattedDate = new Date().toLocaleDateString('en-IN', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });

  return (
    <header style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '1.25rem 2rem',
      borderBottom: '1px solid var(--border-subtle)',
      background: 'rgba(8, 12, 20, 0.7)',
      backdropFilter: 'blur(12px)',
      position: 'sticky',
      top: 0,
      zIndex: 20
    }}>
      <div>
        <h1 style={{ fontSize: '1.4rem', fontWeight: 700, color: '#f8fafc' }}>
          {getGreeting()}, <span style={{ color: '#818cf8' }}>{currentUser?.name || 'Investor'}</span>
        </h1>
        <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
          Here is your financial runway and investment intelligence overview.
        </p>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
        {/* Date badge */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.45rem',
          fontSize: '0.8rem',
          color: 'var(--text-secondary)',
          background: 'rgba(255, 255, 255, 0.04)',
          border: '1px solid var(--border-subtle)',
          padding: '0.5rem 0.85rem',
          borderRadius: 'var(--radius-sm)'
        }}>
          <Calendar size={14} color="#94a3b8" />
          <span>{formattedDate}</span>
        </div>

        {/* Privacy toggle */}
        <button
          onClick={onToggleBalancePrivacy}
          className="btn btn-secondary"
          style={{ padding: '0.5rem 0.85rem', fontSize: '0.8rem' }}
          title={isBalanceHidden ? 'Show financial numbers' : 'Hide financial numbers'}
        >
          {isBalanceHidden ? <EyeOff size={15} color="#f43f5e" /> : <Eye size={15} color="#10b981" />}
          <span>{isBalanceHidden ? 'Values Masked' : 'Mask Values'}</span>
        </button>

        {/* Quick Add Button */}
        <button
          onClick={onOpenAddModal}
          className="btn btn-primary"
        >
          <Plus size={16} />
          <span>New Entry</span>
        </button>
      </div>
    </header>
  );
};
