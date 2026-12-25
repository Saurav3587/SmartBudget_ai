import React, { useEffect, useState } from 'react';
import { CalendarDays, Check, History } from 'lucide-react';
import { ModalDialog } from './Modal';
import {
  buildMonthOptions,
  currentMonthKey,
  formatMonthLabel,
} from '../utils/format';

interface MonthPickerModalProps {
  open: boolean;
  value: string;
  onClose: () => void;
  onChange: (month: string) => void;
}

export const MonthPickerModal: React.FC<MonthPickerModalProps> = ({
  open,
  value,
  onClose,
  onChange,
}) => {
  const [months, setMonths] = useState<string[]>(() => buildMonthOptions(12));
  const current = currentMonthKey();

  useEffect(() => {
    if (open) setMonths(buildMonthOptions(12));
  }, [open]);

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Ledger period"
      badge={<span className="badge badge--neutral">IST months</span>}
    >
      <div className="month-list" role="listbox" aria-label="Choose a month">
        <button
          type="button"
          role="option"
          aria-selected={value === 'all'}
          className={`month-option${value === 'all' ? ' is-active' : ''}`}
          onClick={() => onChange('all')}
        >
          <span className="month-option__ico tone-violet" aria-hidden="true">
            <History size={17} />
          </span>
          <span className="month-option__label">
            <strong>All time</strong>
            <small>Every transaction in your ledger</small>
          </span>
          {value === 'all' && <Check size={18} className="month-option__check" />}
        </button>

        <div className="month-list__grid">
          {months.map((month) => {
            const active = value === month;
            return (
              <button
                key={month}
                type="button"
                role="option"
                aria-selected={active}
                className={`month-option month-option--compact${active ? ' is-active' : ''}`}
                onClick={() => onChange(month)}
              >
                <span className="month-option__ico tone-coral" aria-hidden="true">
                  <CalendarDays size={16} />
                </span>
                <span className="month-option__label">
                  <strong>{formatMonthLabel(month)}</strong>
                  {month === current && <small>Current month</small>}
                </span>
                {active && <Check size={17} className="month-option__check" />}
              </button>
            );
          })}
        </div>
      </div>
    </ModalDialog>
  );
};

export default MonthPickerModal;
