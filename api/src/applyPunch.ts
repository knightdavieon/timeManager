import type { KioskPunch, Prisma } from '@prisma/client';
import { prisma } from './db';
import { closeDueEntries, closingRule } from './autoClose';
import { joinFlags } from './flags';

/**
 * How to apply a saved punch to the time entries as they stood at `punchedAt`, or null if it does
 * not fit. Returns a function that makes the write, for the caller to put in one transaction with
 * the punch record. (Returning the Prisma promise itself would run it: awaiting one executes it.)
 * Call it inside runExclusive.
 */
export async function planPunch(
  punch: Pick<KioskPunch, 'staffId' | 'action' | 'punchedAt' | 'receivedAt' | 'deviceId' | 'flags'>,
): Promise<(() => Prisma.PrismaPromise<unknown>) | null> {
  const { staffId: userId, punchedAt, receivedAt, deviceId, flags } = punch;
  const now = new Date();
  await closeDueEntries(now, userId);

  if (punch.action === 'in') {
    const during = await prisma.timeEntry.findFirst({
      where: { userId, clockIn: { lte: punchedAt }, OR: [{ clockOut: null }, { clockOut: { gt: punchedAt } }] },
    });
    if (during) return null;
    const data = { userId, clockIn: punchedAt, clockInReceivedAt: receivedAt, deviceId, flags };
    const { dueAt, clockOut } = await closingRule(data);
    // Already due: save it closed, as the next sweep would. This way an old clock-in still fits
    // when the person is clocked in again now, as there can only be one open entry.
    if (dueAt <= now) {
      return () => prisma.timeEntry.create({ data: { ...data, clockOut, autoClosed: true, autoCloseDueAt: dueAt } });
    }
    const open = await prisma.timeEntry.findFirst({ where: { userId, clockOut: null } });
    return open ? null : () => prisma.timeEntry.create({ data });
  }

  // Only the last entry begun before this punch: closing an earlier one would overlap it.
  const entry = await prisma.timeEntry.findFirst({
    where: { userId, clockIn: { lt: punchedAt } },
    orderBy: { clockIn: 'desc' },
  });
  if (!entry || (entry.clockOut && !entry.autoClosed)) return null;
  // Entries closed automatically before autoCloseDueAt existed fall back to today's schedule.
  const dueAt = (entry.clockOut && entry.autoCloseDueAt) || (await closingRule(entry)).dueAt;
  if (punchedAt > dueAt) return null;
  const data = {
    clockOut: punchedAt,
    clockOutReceivedAt: receivedAt,
    autoClosed: false,
    flags: joinFlags(entry.flags, flags),
  };
  return () => prisma.timeEntry.update({ where: { id: entry.id }, data });
}
