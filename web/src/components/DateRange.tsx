import { addDays, manilaDay, weekStart } from '../time';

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
        From
        <input type="date" value={value.first} onChange={(e) => onChange({ ...value, first: e.target.value })} />
      </label>
      <label>
        To
        <input type="date" value={value.last} onChange={(e) => onChange({ ...value, last: e.target.value })} />
      </label>
    </>
  );
}
