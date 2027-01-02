import type { TimeEntry } from '@prisma/client';
import { prisma } from './db';
import { crossesManilaMidnight, nextManilaMidnight } from './manila';
import { runExclusive } from './queue';

const OVERNIGHT_GRACE_MS = 60 * 60 * 1000;
const SWEEP_INTERVAL_MS = 60 * 1000;

type OpenEntry = Pick<TimeEntry, 'userId' | 'clockIn'>;

/** When work begun at this clock-in is due to be closed by the schedule alone, whatever came after it. */
export async function scheduledClosing(entry: OpenEntry): Promise<{ dueAt: Date; clockOut: Date }> {
  const midnight = nextManilaMidnight(entry.clockIn);
  // An overnight shift this entry can belong to: not over at clock-in, and started before the
  // entry's first midnight. Earliest first, so a late arrival gets the shift already under way.
  const shifts = await prisma.shift.findMany({
    where: { staffId: entry.userId, start: { lt: midnight }, end: { gt: entry.clockIn } },
    orderBy: [{ start: 'asc' }, { end: 'desc' }],
  });
  const overnight = shifts.find((s) => crossesManilaMidnight(s.start, s.end));
  return overnight
    ? { dueAt: new Date(overnight.end.getTime() + OVERNIGHT_GRACE_MS), clockOut: overnight.end }
    : { dueAt: midnight, clockOut: midnight };
}

/**
 * When an open entry is due to be closed, and the clock-out time it then gets. Never later than
 * the start of the person's next entry, so that entries cannot overlap.
 */
export async function closingRule(entry: OpenEntry): Promise<{ dueAt: Date; clockOut: Date }> {
  const rule = await scheduledClosing(entry);
  const next = await prisma.timeEntry.findFirst({
    where: { userId: entry.userId, clockIn: { gt: entry.clockIn } },
    orderBy: { clockIn: 'asc' },
  });
  const limit = (t: Date) => (next && next.clockIn < t ? next.clockIn : t);
  return { dueAt: limit(rule.dueAt), clockOut: limit(rule.clockOut) };
}

/**
 * Closes every open entry that is due at `now`; returns how many. Depends only on stored
 * data, so it can be rerun and catches up after downtime. Call it inside runExclusive.
 */
export async function closeDueEntries(now: Date, userId?: string): Promise<number> {
  const open = await prisma.timeEntry.findMany({ where: { clockOut: null, userId } });
  let closed = 0;
  for (const entry of open) {
    const { dueAt, clockOut } = await closingRule(entry);
    if (now < dueAt) continue;
    // Still-open check in the update itself, so a real clock-out is never overwritten.
    const { count } = await prisma.timeEntry.updateMany({
      where: { id: entry.id, clockOut: null },
      data: { clockOut, autoClosed: true, autoCloseDueAt: dueAt },
    });
    closed += count;
  }
  return closed;
}

const sweep = () => runExclusive(() => closeDueEntries(new Date()));

/** Catches up on anything missed while the server was down, then checks every minute. */
export async function startAutoClose(): Promise<void> {
  await sweep();
  setInterval(() => {
    sweep().catch((err) => {
      console.error('Auto-close failed, will retry:', err instanceof Error ? err.message : 'unknown');
    });
  }, SWEEP_INTERVAL_MS).unref();
}
