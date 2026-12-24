import type { KioskPunch, Prisma } from '@prisma/client';
import { prisma } from './db';
import { closeDueEntries, closingRule } from './autoClose';
import { joinFlags } from './flags';

type PunchData = Pick<KioskPunch, 'staffId' | 'action' | 'punchedAt' | 'receivedAt' | 'deviceId' | 'flags'>;

export type PunchPlan<Out> =
  | { held: 'UNMATCHED' | 'OVERLAP' }
  | {
      /** Makes the write. (Returning the Prisma promise itself would run it: awaiting one executes it.) */
      write: () => Prisma.PrismaPromise<unknown>;
      /** The clock-out that `write` also applies. Its record must be saved in the same transaction. */
      pairedOut?: Out;
    };

/**
 * How to apply a saved punch to the time entries as they stood at `punchedAt`, or why it does not
 * fit. The caller puts the write in one transaction with the punch record.
 * A clock-in earlier than an existing entry only fits together with its clock-out: `findOut` must
 * return the person's first clock-out after `after` and no later than `until`, or null.
 * Call it inside runExclusive.
 */
export async function planPunch<Out extends Pick<PunchData, 'punchedAt' | 'receivedAt' | 'flags'>>(
  punch: PunchData,
  findOut: (after: Date, until: Date) => Promise<Out | null>,
): Promise<PunchPlan<Out>> {
  const { staffId: userId, punchedAt, receivedAt, deviceId, flags } = punch;
  const now = new Date();
  await closeDueEntries(now, userId);

  if (punch.action === 'in') {
    const during = await prisma.timeEntry.findFirst({
      where: { userId, clockIn: { lte: punchedAt }, OR: [{ clockOut: null }, { clockOut: { gt: punchedAt } }] },
    });
    if (during) return { held: during.clockOut ? 'OVERLAP' : 'UNMATCHED' };
    const data = { userId, clockIn: punchedAt, clockInReceivedAt: receivedAt, deviceId, flags };
    const { dueAt, clockOut } = await closingRule(data);

    const later = await prisma.timeEntry.findFirst({ where: { userId, clockIn: { gt: punchedAt } } });
    if (later) {
      const out = await findOut(punchedAt, dueAt); // dueAt is never after the next entry's start
      if (!out) return { held: 'OVERLAP' };
      const closed = {
        ...data,
        clockOut: out.punchedAt,
        clockOutReceivedAt: out.receivedAt,
        flags: joinFlags(flags, out.flags),
      };
      return { write: () => prisma.timeEntry.create({ data: closed }), pairedOut: out };
    }
    // Already due: save it closed, as the next sweep would.
    const due = dueAt <= now ? { clockOut, autoClosed: true, autoCloseDueAt: dueAt } : {};
    return { write: () => prisma.timeEntry.create({ data: { ...data, ...due } }) };
  }

  // The last entry begun before this punch that still lacks a real clock-out.
  const entry = await prisma.timeEntry.findFirst({
    where: { userId, clockIn: { lt: punchedAt }, OR: [{ clockOut: null }, { autoClosed: true }] },
    orderBy: { clockIn: 'desc' },
  });
  if (!entry) return { held: 'UNMATCHED' };
  // Entries closed automatically before autoCloseDueAt existed fall back to today's schedule.
  const dueAt = (entry.clockOut && entry.autoCloseDueAt) || (await closingRule(entry)).dueAt;
  if (punchedAt > dueAt) return { held: 'UNMATCHED' };
  const between = await prisma.timeEntry.findFirst({
    where: { userId, clockIn: { gt: entry.clockIn, lt: punchedAt } },
  });
  if (between) return { held: 'OVERLAP' };
  const data = {
    clockOut: punchedAt,
    clockOutReceivedAt: receivedAt,
    autoClosed: false,
    flags: joinFlags(entry.flags, flags),
  };
  return { write: () => prisma.timeEntry.update({ where: { id: entry.id }, data }) };
}
