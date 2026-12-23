import { Fragment, type ReactNode } from 'react';
import type { Shift } from '../api';
import { addDays, crossesMidnight, formatDay, formatSpan, manilaDay, weekStart } from '../time';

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

/** Start and end of a shift, saying plainly when it runs into the next day. */
export function ShiftTime({ shift }: { shift: Shift }) {
  return (
    <>
      <span>{formatSpan(shift.start, shift.end)}</span>
      {crossesMidnight(shift.start, shift.end) && <span className="badge overnight">Continues into the next day</span>}
    </>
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

  return (
    <div className="week">
      {[0, 1, 2, 3, 4, 5, 6].map((n) => {
        const day = addDays(monday, n);
        const own = sorted.filter((s) => manilaDay(s.start) === day);
        return (
          <section key={day} className={day === today ? 'day today' : 'day'} aria-label={formatDay(day)}>
            <h2>
              {formatDay(day)} {day === today && <span className="badge">Today</span>}
            </h2>
            {own.length === 0 && <p className="muted">No shifts</p>}
            {own.map((s) => (
              <Fragment key={s.id}>{renderShift(s)}</Fragment>
            ))}
            {renderDayAction?.(day)}
          </section>
        );
      })}
    </div>
  );
}
