import type { Shift, TimeEntry } from '@prisma/client';
import { prisma } from './db';
import { env } from './env';
import { formatManila, startOfManilaDay } from './manila';
import { telegramSender, type Sender } from './telegram';

const HOUR_MS = 60 * 60 * 1000;
const ALERT_AFTER_MS = 2 * HOUR_MS;
const LOOK_BACK_MS = 24 * HOUR_MS;
const RETRY_AFTER_MS = 5 * 60 * 1000;
const CHECK_INTERVAL_MS = 60 * 1000;

/**
 * The entry clocked in for this shift that has no real clock-out, or null. As with automatic
 * closing, a clock-in can come early on the Manila day the shift starts. It is not for this shift
 * if another shift of the person ended in between; back-to-back shifts share one clock-in.
 */
async function findMissedEntry(shift: Shift): Promise<TimeEntry | null> {
  const entries = await prisma.timeEntry.findMany({
    where: {
      userId: shift.staffId,
      clockIn: { gte: startOfManilaDay(shift.start), lt: shift.end },
      OR: [{ clockOut: null }, { autoClosed: true }],
    },
    orderBy: { clockIn: 'desc' },
  });
  for (const entry of entries) {
    const endedBefore = await prisma.shift.count({
      where: { staffId: shift.staffId, end: { gt: entry.clockIn, lt: shift.start } },
    });
    if (!endedBefore) return entry;
  }
  return null;
}

async function alertText(name: string, shift: Shift, entry: TimeEntry): Promise<string> {
  const behind = await prisma.device.count({
    where: {
      revokedAt: null,
      OR: [{ lastSyncAt: null }, { lastSyncAt: { lt: shift.end } }, { pendingCount: { gt: 0 } }],
    },
  });
  return [
    `Missed clock-out: ${name}`,
    `Shift: ${formatManila(shift.start)} to ${formatManila(shift.end)}`,
    `Clocked in: ${formatManila(entry.clockIn)}`,
    'Times are Manila time.',
    ...(behind
      ? ['This alert may be wrong: a tablet has not synced since the shift ended, or still has unsynced punches.']
      : []),
  ].join('\n');
}

/**
 * Sends the alerts that are due at `now`. Each one is marked as being sent before it goes out, so
 * a crash or an unclear answer in between can lose an alert but never repeat it.
 * Never call it inside runExclusive: punches would have to wait for Telegram.
 */
export async function sendDueAlerts(now: Date, chatIds: string[], send: Sender): Promise<void> {
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const shifts = await prisma.shift.findMany({
    where: { end: { gte: ago(LOOK_BACK_MS), lte: ago(ALERT_AFTER_MS) } },
    include: { staff: { select: { name: true } } },
    orderBy: { end: 'asc' },
  });
  for (const shift of shifts) {
    const earlier = await prisma.shiftAlert.findMany({ where: { shiftId: shift.id } });
    const dueChats = chatIds.filter((chatId) => {
      const alert = earlier.find((a) => a.chatId === chatId);
      return !alert || (alert.status === 'failed' && alert.attemptedAt <= ago(RETRY_AFTER_MS));
    });
    if (!dueChats.length) continue;
    const entry = await findMissedEntry(shift);
    if (!entry) continue;
    const text = await alertText(shift.staff.name, shift, entry);

    for (const chatId of dueChats) {
      const key = { shiftId: shift.id, chatId };
      const attempt = { status: 'sending', attemptedAt: now };
      await prisma.shiftAlert.upsert({
        where: { shiftId_chatId: key },
        create: { ...key, ...attempt },
        update: attempt,
      });
      const result = await send(chatId, text);
      if (result === 'unsure') continue; // stays "sending", which is never sent again
      await prisma.shiftAlert.update({ where: { shiftId_chatId: key }, data: { status: result } });
    }
  }
}

/** Checks now and then every minute, one check at a time. Does nothing if alerts are off. */
export function startClockOutAlerts(): void {
  const { telegram } = env;
  if (!telegram) return;
  const send = telegramSender(telegram.token);
  let running = false;
  const check = async () => {
    if (running) return;
    running = true;
    try {
      await sendDueAlerts(new Date(), telegram.chatIds, send);
    } catch (err) {
      console.error('Clock-out alert check failed, will retry:', err instanceof Error ? err.message : 'unknown');
    } finally {
      running = false;
    }
  };
  void check();
  setInterval(check, CHECK_INTERVAL_MS).unref();
}
