// Asia/Manila is UTC+8 all year, with no daylight saving, so plain arithmetic is exact.
const OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The first Manila midnight strictly after the given time. */
export function nextManilaMidnight(t: Date): Date {
  const manilaDay = Math.floor((t.getTime() + OFFSET_MS) / DAY_MS);
  return new Date((manilaDay + 1) * DAY_MS - OFFSET_MS);
}

/** Ending exactly at midnight does not count as crossing it. */
export const crossesManilaMidnight = (start: Date, end: Date) => nextManilaMidnight(start) < end;

export const addDays = (t: Date, days: number) => new Date(t.getTime() + days * DAY_MS);

/** The Manila midnight that begins the Manila day containing the given time. */
export const startOfManilaDay = (t: Date) => addDays(nextManilaMidnight(t), -1);

/** Midnight at the start of a Manila calendar date "YYYY-MM-DD". */
export const manilaDate = (date: string) => new Date(`${date}T00:00:00+08:00`);

/** The Manila calendar date "YYYY-MM-DD" at the given time. */
export const toManilaDate = (t: Date) => new Date(t.getTime() + OFFSET_MS).toISOString().slice(0, 10);

/** The cutoff a Manila date is in, both ends included: day 1 to cutoffDay, or the next day to month end. */
export function cutoffOf(date: string, cutoffDay: number): { from: string; to: string } {
  const month = date.slice(0, 7);
  const day = (n: number) => `${month}-${String(n).padStart(2, '0')}`;
  if (Number(date.slice(8)) <= cutoffDay) return { from: day(1), to: day(cutoffDay) };
  const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  return { from: day(cutoffDay + 1), to: day(lastDay) };
}

/** Whether a Manila date is in the same cutoff as `now`. */
export const inCurrentCutoff = (date: string, now: Date, cutoffDay: number) =>
  cutoffOf(date, cutoffDay).from === cutoffOf(toManilaDate(now), cutoffDay).from;

/** 1 (Monday) to 7 (Sunday), by the Manila calendar. */
export const manilaWeekday = (t: Date) => new Date(t.getTime() + OFFSET_MS).getUTCDay() || 7;

/** Whole days from one Manila midnight to another. */
export const daysBetween = (from: Date, to: Date) => (to.getTime() - from.getTime()) / DAY_MS;

const manilaFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Manila', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/** For people to read, such as "Thu 10 Dec 17:00". Built from parts, as separators vary by Node version. */
export function formatManila(t: Date): string {
  const parts = Object.fromEntries(manilaFormat.formatToParts(t).map((p) => [p.type, p.value]));
  return `${parts.weekday} ${parts.day} ${parts.month} ${parts.hour}:${parts.minute}`;
}
