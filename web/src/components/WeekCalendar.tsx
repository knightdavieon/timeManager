import type { ReactNode } from 'react';
import type { Shift } from '../api';
import { addDays, formatDay, manilaDay, weekStart } from '../time';

interface NavProps {
  monday: string;
  onChange: (monday: string) => void;
}

export function WeekNav({ monday, onChange }: NavProps) {
  return (
    <div className="toolbar" role="group" aria-label="Week">
      <button type="button" onClick={() => onChange(addDays(monday, -7))}>
        Previous week
      </button>
      <button type="button" onClick={() => onChange(weekStart(manilaDay(new Date())))}>
        This week
      </button>
      <button type="button" onClick={() => onChange(addDays(monday, 7))}>
        Next week
      </button>
      <strong>
        {formatDay(monday)} – {formatDay(addDays(monday, 6))}, {addDays(monday, 6).slice(0, 4)}
      </strong>
    </div>
  );
}

interface Props {
  monday: string;
  shifts: Shift[];
  renderShift: (shift: Shift) => ReactNode;
  renderDayAction?: (day: string) => ReactNode;
}

export function WeekCalendar({ monday, shifts, renderShift, renderDayAction }: Props) {
  const today = manilaDay(new Date());
  const sorted = [...shifts].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  // A shift that began before this week but runs into it is listed on the Monday.
  const dayOf = (s: Shift) => {
    const day = manilaDay(s.start);
    return day < monday ? monday : day;
  };

  return (
    <div className="week">
      {[0, 1, 2, 3, 4, 5, 6].map((n) => {
        const day = addDays(monday, n);
        const own = sorted.filter((s) => dayOf(s) === day);
        return (
          <section key={day} className={day === today ? 'day today' : 'day'} aria-label={formatDay(day)}>
            <h2>
              {formatDay(day)} {day === today && <span className="badge">Today</span>}
            </h2>
            {own.length === 0 && <p className="muted">No shifts</p>}
            {own.map((s) => (
              <div key={s.id}>
                {manilaDay(s.start) < monday && <span className="muted">Started {formatDay(manilaDay(s.start))}</span>}
                {renderShift(s)}
              </div>
            ))}
            {renderDayAction?.(day)}
          </section>
        );
      })}
    </div>
  );
}
