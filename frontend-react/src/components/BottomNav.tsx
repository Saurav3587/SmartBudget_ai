import React from 'react';
import { ChartPie, House, NotebookTabs, Plus, UserRound } from 'lucide-react';
import type { TabKey } from '../lib/types';

interface BottomNavProps {
  active: TabKey;
  onChange: (tab: TabKey) => void;
  onAdd: () => void;
}

const TABS: Array<{ key: TabKey; label: string; icon: React.ReactNode }> = [
  { key: 'home', label: 'Home', icon: <House size={20} strokeWidth={2.1} /> },
  { key: 'activity', label: 'Activity', icon: <NotebookTabs size={20} strokeWidth={2.1} /> },
  { key: 'analytics', label: 'Insights', icon: <ChartPie size={20} strokeWidth={2.1} /> },
  { key: 'profile', label: 'Profile', icon: <UserRound size={20} strokeWidth={2.1} /> },
];

export const BottomNav: React.FC<BottomNavProps> = ({ active, onChange, onAdd }) => {
  return (
    <div className="dock-wrap">
      <button type="button" className="fab" onClick={onAdd} aria-label="Add a transaction">
        <Plus size={26} strokeWidth={2.6} />
      </button>
      <nav className="dock" aria-label="Primary">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            className={`dock__tab${active === tab.key ? ' is-active' : ''}`}
            aria-current={active === tab.key ? 'page' : undefined}
            onClick={() => onChange(tab.key)}
          >
            <span className="dock__ico">{tab.icon}</span>
            <span>{tab.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
};

export default BottomNav;
