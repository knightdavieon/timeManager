import type { Device, Leave, Shift, TimeEntry, TimesheetRow, User } from '../../api';
import { addDays, dayRange, formatManilaDateTime, manilaDay } from '../../time';
import { plural } from './payStatus';

/** Tablets check in every minute, so a day without one is a problem. The kiosk warns after the same time. */
const SYNC_WARNING_MS = 24 * 3_600_000;

export interface Today {
  late: { id: string; name: string; clockIn: string; minutes: number }[];
  notIn: { shift: Shift; name: string; ended: boolean }[];
  /** Shifts that have not started yet. */
  later: number;
}

/** Who was late, and which shifts that started today have no clock-in. */
export function todayStatus(
  { rows, shifts, staff, leave }: { rows: TimesheetRow[]; shifts: Shift[]; staff: User[]; leave: Leave[] },
  now: Date,
): Today {
  const today = manilaDay(now);
  const time = now.getTime();
  const entries = rows.flatMap((r) => r.entries.map((entry) => ({ name: r.name, entry })));
  const active = new Map(staff.filter((s) => s.active).map((s) => [s.id, s.name]));
  const onLeave = (id: string) =>
    leave.some((l) => l.staffId === id && l.status === 'approved' && l.fromDate <= today && today <= l.toDate);
  // As the server matches them: a record belongs to a shift when their times overlap.
  const covers = (e: TimeEntry, s: Shift) =>
    e.userId === s.staffId &&
    Date.parse(e.clockIn) < Date.parse(s.end) &&
    (e.clockOut ? Date.parse(e.clockOut) : Infinity) > Date.parse(s.start);
  const expected = shifts
    .filter((s) => manilaDay(s.start) === today && active.has(s.staffId) && !onLeave(s.staffId))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));

  return {
    late: entries
      .filter(({ entry }) => entry.lateMinutes != null && manilaDay(entry.clockIn) === today)
      .map(({ name, entry }) => ({ id: entry.id, name, clockIn: entry.clockIn, minutes: entry.lateMinutes! })),
    notIn: expected
      .filter((s) => Date.parse(s.start) <= time && !entries.some(({ entry }) => covers(entry, s)))
      .map((shift) => ({ shift, name: active.get(shift.staffId)!, ended: Date.parse(shift.end) <= time })),
    later: expected.filter((s) => Date.parse(s.start) > time).length,
  };
}

export interface ChartDay {
  day: string;
  /** Null for a day that has not come yet. */
  minutes: number | null;
}

/** Finished work on each Manila day of the week. Work past midnight is split, as in the timesheet. */
export function weekHours(rows: TimesheetRow[], monday: string, now: Date): ChartDay[] {
  const finished = rows.flatMap((r) => r.entries).filter((e) => e.clockOut);
  return [0, 1, 2, 3, 4, 5, 6].map((n) => {
    const day = addDays(monday, n);
    if (day > manilaDay(now)) return { day, minutes: null };
    const { from, to } = dayRange(day, day);
    const ms = finished.reduce((sum, e) => {
      const start = Math.max(Date.parse(e.clockIn), Date.parse(from));
      const end = Math.min(Date.parse(e.clockOut!), Date.parse(to));
      return sum + Math.max(0, end - start);
    }, 0);
    return { day, minutes: Math.floor(ms / 60_000) };
  });
}

/** What is wrong with a tablet in use, or null. */
export function tabletProblem(d: Device, now: Date): string | null {
  if (!d.lastSyncAt) return `${d.name} has never synced.`;
  const problems: string[] = [];
  if (d.pendingCount) problems.push(`had ${plural(d.pendingCount, 'unsynced punch', 'unsynced punches')} at its last sync`);
  if (now.getTime() - Date.parse(d.lastSyncAt) > SYNC_WARNING_MS) problems.push('has not synced for more than 24 hours');
  if (problems.length === 0) return null;
  return `${d.name} ${problems.join(' and ')}. Last sync: ${formatManilaDateTime(d.lastSyncAt)}.`;
}
