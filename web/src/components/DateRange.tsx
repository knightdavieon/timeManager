import { addDays, formatDay, manilaDay, weekStart } from '../time';

export interface DayRange {
  first: string;
  last: string;
}

export function thisWeek(): DayRange {
  const first = weekStart(manilaDay(new Date()));
  return { first, last: addDays(first, 6) };
}

export function rangeProblem({ first, last }: DayRange): string | null {
  if (!first || !last) return 'Choose both dates.';
  return first > last ? 'The “From” date must not be after the “To” date.' : null;
}

export function DateRangeInputs({ value, onChange }: { value: DayRange; onChange: (value: DayRange) => void }) {
  return (
    <>
      <label>
        From (Manila date)
        <input type="date" value={value.first} onChange={(e) => onChange({ ...value, first: e.target.value })} />
      </label>
      <label>
        To (Manila date, included)
        <input type="date" value={value.last} onChange={(e) => onChange({ ...value, last: e.target.value })} />
      </label>
    </>
  );
}

export function DateRangeNote({ first, last }: DayRange) {
  return (
    <p className="muted">
      Showing {first === last ? formatDay(first) : `${formatDay(first)} to ${formatDay(last)}`}, full Manila calendar
      days (midnight to midnight). Work past midnight is split: each day gets the time worked on that day, and totals
      count only the time inside these dates.
    </p>
  );
}
