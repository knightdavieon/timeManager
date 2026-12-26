import { z } from 'zod';
import { prisma } from './db';
import { ApiError } from './errors';
import { toTimeEntryDtos } from './late';
import { addDays, cutoffOf, manilaDate } from './manila';
import { datesBetween, restDayLimit, workOutDays, type PayDay } from './payRules';
import { centavos, getPaySettings, type PayRules } from './paySettings';
import { runExclusive } from './queue';
import { toShiftDto } from './serialize';
import { calendarDate } from './validation';

interface Cutoff {
  from: string;
  to: string;
}

const cutoffSchema = z.object({ from: calendarDate, to: calendarDate });

/** The cutoff asked for, with the settings it was checked against. */
export async function parseCutoff(query: unknown): Promise<{ cutoff: Cutoff; rules: PayRules }> {
  const cutoff = cutoffSchema.parse(query);
  const rules = await getPaySettings();
  const real = cutoffOf(cutoff.from, rules.cutoffDay);
  if (real.from !== cutoff.from || real.to !== cutoff.to) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'from and to must be the first and last day of one cutoff');
  }
  return { cutoff, rules };
}

/** Everyone with their days: active staff, and others who have records in the cutoff. */
async function workOutCutoff({ from, to }: Cutoff, rules: PayRules, staffId?: string) {
  const now = new Date();
  // Wider than the cutoff, because overnight work and shifts reach across its ends.
  const near = { gte: addDays(manilaDate(from), -2), lt: addDays(manilaDate(to), 3) };
  const inCutoff = { gte: manilaDate(from), lt: addDays(manilaDate(to), 1) };
  const punches = await prisma.kioskPunch.findMany({
    where: { staffId, status: 'open', punchedAt: near },
    select: { staffId: true, punchedAt: true },
  });
  const holidays = await prisma.holiday.findMany({ where: { date: { gte: from, lte: to } } });
  const staff = await prisma.user.findMany({
    where: {
      role: 'staff',
      ...(staffId
        ? { id: staffId }
        : {
            OR: [
              { active: true },
              { shifts: { some: { start: inCutoff } } },
              { timeEntries: { some: { clockIn: inCutoff } } },
              { id: { in: punches.map((p) => p.staffId) } },
            ],
          }),
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    include: {
      shifts: { where: { start: near }, orderBy: [{ start: 'asc' }, { end: 'asc' }] },
      timeEntries: {
        where: { clockIn: { lt: near.lt }, OR: [{ clockOut: null }, { clockOut: { gt: near.gte } }] },
        orderBy: { clockIn: 'asc' },
      },
      leaveRequests: { where: { status: 'approved', fromDate: { lte: to }, toDate: { gte: from } } },
      rates: { where: { effectiveFrom: { lte: to } } },
      shortDecisions: { where: { date: { gte: from, lte: to } } },
      restDayDecisions: { where: { date: { gte: from, lte: to } } },
    },
  });
  const dates = datesBetween(from, to);
  return staff.map((s) => ({
    staffId: s.id,
    name: s.name,
    days: workOutDays({
      dates,
      now,
      rules,
      active: s.active,
      holidays,
      shifts: s.shifts,
      entries: s.timeEntries,
      openPunches: punches.filter((p) => p.staffId === s.id).map((p) => p.punchedAt),
      leave: s.leaveRequests,
      rates: s.rates,
      decisions: s.shortDecisions,
      restDayDecisions: s.restDayDecisions,
    }),
  }));
}

function totalsOf(days: PayDay[]) {
  const sum = (value: (d: PayDay) => number) => days.reduce((total, d) => total + value(d), 0);
  const holidayMinutes = (type: string) => sum((d) => (d.holiday?.type === type ? d.workedMinutes : 0));
  return {
    workedMinutes: sum((d) => d.workedMinutes),
    shortMinutes: sum((d) => d.shortMinutes),
    offsetMinutes: sum((d) => d.offsetMinutes),
    overtimeMinutes: sum((d) => d.overtimeMinutes),
    nightMinutes: sum((d) => d.nightMinutes),
    restDayMinutes: sum((d) => (d.restDayWork ? d.workedMinutes : 0)),
    regularHolidayMinutes: holidayMinutes('regular'),
    specialHolidayMinutes: holidayMinutes('special'),
    pay: sum((d) => d.pay ?? 0),
    pending: days.some((d) => d.pay === null),
  };
}

/** Whether a tablet may still hold punches from this cutoff. */
async function mayBeUnsynced({ from, to }: Cutoff): Promise<boolean> {
  const ended = addDays(manilaDate(to), 1);
  const count = await prisma.device.count({
    where: {
      OR: [
        { revokedAt: null, OR: [{ lastSyncAt: null }, { lastSyncAt: { lt: ended } }, { pendingCount: { gt: 0 } }] },
        // A revoked tablet never syncs again, so it only matters for the time it was in use.
        { revokedAt: { gte: manilaDate(from) }, pendingCount: { gt: 0 } },
      ],
    },
  });
  return count > 0;
}

export async function payrollReport(cutoff: Cutoff, rules: PayRules) {
  const staff = await workOutCutoff(cutoff, rules);
  // An entry that runs into the next day's shift is listed on both days.
  const entries = new Map(staff.flatMap((s) => s.days.flatMap((d) => d.entries)).map((e) => [e.id, e]));
  const dtos = new Map((await toTimeEntryDtos([...entries.values()])).map((e) => [e.id, e]));
  return {
    ...cutoff,
    unsyncedWarning: await mayBeUnsynced(cutoff),
    staff: staff.map(({ staffId, name, days }) => ({
      staffId,
      name,
      days: days.map((d) => ({
        date: d.date,
        shift: d.shift && toShiftDto(d.shift),
        entries: d.entries.map((e) => dtos.get(e.id)),
        workedMinutes: d.workedMinutes,
        shortMinutes: d.shortMinutes,
        offsetMinutes: d.offsetMinutes,
        overtimeMinutes: d.overtimeMinutes,
        leave: d.leave,
        holiday: d.holiday,
        pay: d.pay,
        flags: d.flags,
      })),
      totals: totalsOf(days),
    })),
  };
}

/** One person's day as it is now, for a decision on it. */
async function workOutDate(staffId: string, date: string): Promise<PayDay> {
  const rules = await getPaySettings();
  const [staff] = await workOutCutoff(cutoffOf(date, rules.cutoffDay), rules, staffId);
  if (!staff) throw new ApiError(404, 'NOT_FOUND', 'Staff member not found');
  return staff.days.find((d) => d.date === date)!;
}

export const shortDecisionSchema = z.object({ staffId: z.string().min(1), date: calendarDate, deduct: centavos });

export function decideShortTime(body: z.infer<typeof shortDecisionSchema>, decidedById: string): Promise<void> {
  // In the queue, so that no punch or approval changes the day between the check and the write.
  return runExclusive(async () => {
    const { staffId, date, deduct } = body;
    const day = await workOutDate(staffId, date);
    const shortMinutes = day.shortMinutes - day.offsetMinutes;
    if (!shortMinutes) throw new ApiError(400, 'VALIDATION_ERROR', 'date: has no short time to decide');
    if (day.fullPay === null) throw new ApiError(400, 'VALIDATION_ERROR', 'staffId: has no daily rate for this date');
    if (deduct > day.fullPay) throw new ApiError(400, 'VALIDATION_ERROR', "deduct: must not be more than the day's pay");
    await prisma.shortDecision.create({ data: { staffId, date, deduct, shortMinutes, decidedById } });
  });
}

export const restDayDecisionSchema = z.object({ staffId: z.string().min(1), date: calendarDate, pay: centavos });

export function decideRestDay(body: z.infer<typeof restDayDecisionSchema>, decidedById: string): Promise<void> {
  // In the queue for the same reason as short time.
  return runExclusive(async () => {
    const { staffId, date, pay } = body;
    const day = await workOutDate(staffId, date);
    if (!day.ownerDecides) throw new ApiError(400, 'VALIDATION_ERROR', 'date: has no rest day work to decide');
    const limit = restDayLimit(day);
    if (limit === null) throw new ApiError(400, 'VALIDATION_ERROR', 'staffId: has no daily rate for this date');
    if (pay > limit) throw new ApiError(400, 'VALIDATION_ERROR', 'pay: must not be more than the full daily rate plus percents');
    await prisma.restDayDecision.create({ data: { staffId, date, pay, workedMinutes: day.workedMinutes, decidedById } });
  });
}

/** Quoted, and with an apostrophe before anything a spreadsheet could run as a formula. */
export function csvText(text: string): string {
  const safe = /^[\s\p{C}]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|^[\t\r\n]/u.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

const CSV_COLUMNS = [
  ['Worked hours', 'workedMinutes'],
  ['Short hours', 'shortMinutes'],
  ['Offset hours', 'offsetMinutes'],
  ['Overtime hours', 'overtimeMinutes'],
  ['Night hours', 'nightMinutes'],
  ['Rest day hours', 'restDayMinutes'],
  ['Regular holiday hours', 'regularHolidayMinutes'],
  ['Special holiday hours', 'specialHolidayMinutes'],
] as const;

export async function payrollCsv(cutoff: Cutoff, rules: PayRules): Promise<string> {
  const staff = await workOutCutoff(cutoff, rules);
  const rows = staff.map(({ name, days }) => {
    const totals = totalsOf(days);
    return [csvText(name), ...CSV_COLUMNS.map(([, key]) => (totals[key] / 60).toFixed(2))];
  });
  const lines = [['Name', ...CSV_COLUMNS.map(([title]) => title)], ...rows].map((r) => `${r.join(',')}\r\n`);
  return `\uFEFF${lines.join('')}`; // the byte order mark makes Excel read names like Niño correctly
}
