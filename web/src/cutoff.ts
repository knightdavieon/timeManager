import { addDays } from './time';

/** The first and last Manila day of a cutoff, both included. */
export interface Cutoff {
  from: string;
  to: string;
}

/** The cutoff that contains `day`: day 1 to `cutoffDay`, or the rest of the month. */
export function cutoffFor(day: string, cutoffDay: number): Cutoff {
  const month = day.slice(0, 7);
  const monthEnd = addDays(`${addDays(`${month}-01`, 31).slice(0, 7)}-01`, -1);
  const lastOfFirst = `${month}-${String(cutoffDay).padStart(2, '0')}`;
  if (day > lastOfFirst) return { from: addDays(lastOfFirst, 1), to: monthEnd };
  return { from: `${month}-01`, to: lastOfFirst < monthEnd ? lastOfFirst : monthEnd };
}

export const previousCutoff = (c: Cutoff, cutoffDay: number) => cutoffFor(addDays(c.from, -1), cutoffDay);
export const nextCutoff = (c: Cutoff, cutoffDay: number) => cutoffFor(addDays(c.to, 1), cutoffDay);
