import type { Shift, TimeEntry } from '@prisma/client';
import { prisma } from './db';
import { toTimeEntryDto } from './serialize';

const LATE_AFTER_MS = 15 * 60 * 1000;

type Entry = Pick<TimeEntry, 'id' | 'userId' | 'clockIn' | 'clockOut'>;

/**
 * Minutes late, or null. An entry is late for a shift under way at its clock-in, unless an earlier
 * entry already covered part of that shift. If shifts overlap, the one that starts first counts.
 * `shifts` and `entries` are that person's, with shifts ordered by start.
 */
function minutesLate(entry: Entry, shifts: Shift[], entries: Entry[]): number | null {
  const shift = shifts.find(
    (s) =>
      s.start <= entry.clockIn &&
      s.end > entry.clockIn &&
      !entries.some((e) => e.clockIn < entry.clockIn && (!e.clockOut || e.clockOut > s.start)),
  );
  const late = shift ? entry.clockIn.getTime() - shift.start.getTime() : 0;
  return late > LATE_AFTER_MS ? Math.floor(late / 60_000) : null;
}

/**
 * Contract time entries. Lateness is worked out on every read, not stored, because a clock-in
 * synced or approved later can change which one was the first for a shift.
 */
export async function toTimeEntryDtos(entries: TimeEntry[]) {
  if (entries.length === 0) return [];
  const userIds = [...new Set(entries.map((e) => e.userId))];
  const clockIns = entries.map((e) => e.clockIn.getTime());
  const last = new Date(Math.max(...clockIns));
  const shifts = await prisma.shift.findMany({
    where: { staffId: { in: userIds }, start: { lte: last }, end: { gt: new Date(Math.min(...clockIns)) } },
    orderBy: { start: 'asc' },
  });
  // Reaches back to the earliest of those shifts, which can be before the requested range.
  const nearby = shifts.length
    ? await prisma.timeEntry.findMany({
        where: {
          userId: { in: userIds },
          clockIn: { lte: last },
          OR: [{ clockOut: null }, { clockOut: { gt: shifts[0].start } }],
        },
        select: { id: true, userId: true, clockIn: true, clockOut: true },
      })
    : [];
  const byUser = new Map(
    userIds.map((id) => [
      id,
      { shifts: shifts.filter((s) => s.staffId === id), entries: nearby.filter((e) => e.userId === id) },
    ]),
  );
  return entries.map((e) => {
    const own = byUser.get(e.userId)!;
    return toTimeEntryDto(e, minutesLate(e, own.shifts, own.entries));
  });
}
