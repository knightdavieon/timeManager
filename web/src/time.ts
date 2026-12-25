/** All times are stored/sent as UTC ISO 8601 and displayed in Manila time. */
export const DISPLAY_TIME_ZONE = 'Asia/Manila';

export function formatManilaDateTime(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: DISPLAY_TIME_ZONE,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d);
}

export function formatManilaDate(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: DISPLAY_TIME_ZONE,
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(d);
}

export function formatManilaTime(iso: string | Date): string {
  return new Intl.DateTimeFormat('en-PH', { timeZone: DISPLAY_TIME_ZONE, timeStyle: 'short' }).format(new Date(iso));
}

/** With seconds, for a running clock. */
export function formatManilaClock(at: Date): string {
  return new Intl.DateTimeFormat('en-PH', { timeZone: DISPLAY_TIME_ZONE, timeStyle: 'medium' }).format(at);
}

/*
 * A "day" below is a Manila calendar date, "YYYY-MM-DD", as used by <input type="date">.
 * Manila is UTC+8 all year, so a fixed offset is exact whatever time zone the browser is in.
 */
const MANILA_OFFSET = '+08:00';
const DAY_MS = 86_400_000;

export function manilaDay(iso: string | Date): string {
  return new Date(new Date(iso).getTime() + DAY_MS / 3).toISOString().slice(0, 10);
}

/** "HH:MM" in Manila, for <input type="time">. */
export function manilaTimeInput(iso: string | Date): string {
  return new Date(new Date(iso).getTime() + DAY_MS / 3).toISOString().slice(11, 16);
}

export function manilaToUtc(day: string, time: string): string {
  return new Date(`${day}T${time}:00${MANILA_OFFSET}`).toISOString();
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** Number of days from first to last, counting both. */
export function daysInRange(first: string, last: string): number {
  return Math.round((Date.parse(`${last}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / DAY_MS) + 1;
}

/** 1 (Monday) to 7 (Sunday). */
export function weekdayOf(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
}

/** The Monday of the week that contains `day`. */
export function weekStart(day: string): string {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}

/** UTC bounds covering both Manila days in full. `from` is included and `to` is not, as in the contract. */
export function dayRange(firstDay: string, lastDay: string): { from: string; to: string } {
  return { from: manilaToUtc(firstDay, '00:00'), to: manilaToUtc(addDays(lastDay, 1), '00:00') };
}

/** True when the time runs past a Manila midnight. Ending exactly at midnight does not count. */
export function crossesMidnight(start: string, end: string): boolean {
  return manilaDay(new Date(Date.parse(end) - 1)) > manilaDay(start);
}

/** "Mon, Dec 21" */
export function formatDay(day: string): string {
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(new Date(`${day}T00:00:00Z`));
}

/** Start and end, naming the end day only when it differs. */
export function formatSpan(start: string, end: string): string {
  const endDay = manilaDay(end);
  const suffix = endDay === manilaDay(start) ? '' : ` (${formatDay(endDay)})`;
  return `${formatManilaTime(start)} – ${formatManilaTime(end)}${suffix}`;
}

export function formatMinutes(total: number): string {
  const m = Math.round(total);
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function minutesBetween(start: string, end: string): number {
  return Math.floor((Date.parse(end) - Date.parse(start)) / 60_000);
}

/** Minutes of start–end that fall inside the range. */
export function minutesInRange(start: string, end: string, range: { from: string; to: string }): number {
  const from = Math.max(Date.parse(start), Date.parse(range.from));
  const to = Math.min(Date.parse(end), Date.parse(range.to));
  return Math.max(0, Math.floor((to - from) / 60_000));
}

/** "Dec 21, 2026" */
export function formatDayWithYear(day: string): string {
  return new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', dateStyle: 'medium' }).format(new Date(`${day}T00:00:00Z`));
}
