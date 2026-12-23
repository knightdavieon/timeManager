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
