import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from './db';
import { ApiError } from './errors';
import { addDays, daysBetween, manilaDate, manilaWeekday, startOfManilaDay } from './manila';
import { runExclusive } from './queue';
import { shiftNote } from './validation';

const MAX_RANGE_DAYS = 184;
const SAVE_TIMEOUT_MS = 30 * 1000;

// ---- Request bodies. Dates are parsed to the Manila midnight that starts them. ----

// abort: without it, the range checks below would still run on the unparsed text of a bad date.
const date = z.iso.date({ error: 'must be a date like 2026-12-31', abort: true }).transform(manilaDate);
const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be a time like 09:00')
  .transform((s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3)));
const staffId = z.string().min(1);
const preview = z.boolean();

const rangeProblem = (from: Date, to: Date) => {
  if (to < from) return 'must not be before the first date';
  if (daysBetween(from, to) + 1 > MAX_RANGE_DAYS) return `range must cover at most ${MAX_RANGE_DAYS} days`;
  return null;
};
const checkRange = (b: { fromDate: Date; toDate: Date }, ctx: z.RefinementCtx) => {
  const message = rangeProblem(b.fromDate, b.toDate);
  if (message) ctx.addIssue({ code: 'custom', path: ['toDate'], message });
};
const checkTimes = (b: { startTime: number; endTime: number }, ctx: z.RefinementCtx) => {
  if (b.startTime === b.endTime) {
    ctx.addIssue({ code: 'custom', path: ['endTime'], message: 'must differ from startTime' });
  }
};

export const bulkCreateSchema = z
  .object({
    staffId,
    fromDate: date,
    toDate: date,
    weekdays: z.array(z.number().int().min(1).max(7)).min(1),
    startTime: time,
    endTime: time,
    note: shiftNote,
    preview,
  })
  .superRefine(checkRange)
  .superRefine(checkTimes);

export const copyWeekSchema = z
  .object({
    sourceWeekStart: date.refine((d) => manilaWeekday(d) === 1, 'must be a Monday'),
    targetFromDate: date.refine((d) => manilaWeekday(d) === 1, 'must be a Monday'),
    targetToDate: date.refine((d) => manilaWeekday(d) === 7, 'must be a Sunday'),
    staffId: staffId.optional(),
    preview,
  })
  .superRefine((b, ctx) => {
    const message = rangeProblem(b.targetFromDate, b.targetToDate);
    if (message) ctx.addIssue({ code: 'custom', path: ['targetToDate'], message });
  });

export const bulkUpdateSchema = z
  .object({ staffId, fromDate: date, toDate: date, startTime: time, endTime: time, preview })
  .superRefine(checkRange)
  .superRefine(checkTimes);

export const bulkDeleteSchema = z.object({ staffId, fromDate: date, toDate: date, preview }).superRefine(checkRange);

// ---- Planning and saving ----

interface PlannedShift {
  staffId: string;
  start: Date;
  end: Date;
  note: string | null;
}
interface SkippedShift {
  staffId: string;
  start: Date;
  end: Date;
  reason: 'DUPLICATE' | 'STAFF_INACTIVE';
}
interface Plan {
  shifts: PlannedShift[];
  skipped: SkippedShift[];
  save: () => Promise<unknown>;
}
type Tx = Prisma.TransactionClient;

const keyOf = (s: { staffId: string; start: Date; end: Date }) =>
  `${s.staffId}|${s.start.getTime()}|${s.end.getTime()}`;
const byStart = (a: { staffId: string; start: Date }, b: { staffId: string; start: Date }) =>
  a.start.getTime() - b.start.getTime() || a.staffId.localeCompare(b.staffId);
const later = (a: Date, b: Date) => (a > b ? a : b);

/** Start and end on the Manila day beginning at `day`. An end before the start is on the next day. */
function onDay(day: Date, startTime: number, endTime: number) {
  const at = (d: Date, minutes: number) => new Date(d.getTime() + minutes * 60 * 1000);
  return { start: at(day, startTime), end: at(endTime < startTime ? addDays(day, 1) : day, endTime) };
}

/**
 * Preview and save share this path: the plan is always built the same way, and a preview only
 * leaves out the save. Runs in the queue so two bulk requests cannot both miss a duplicate, and
 * in a transaction so a failed save leaves nothing behind.
 */
function run(isPreview: boolean, makePlan: (tx: Tx, today: Date) => Promise<Plan>) {
  return runExclusive(() =>
    prisma.$transaction(
      async (tx) => {
        const { shifts, skipped, save } = await makePlan(tx, startOfManilaDay(new Date()));
        if (!isPreview) await save();
        return { preview: isPreview, shifts: shifts.sort(byStart), skipped: skipped.sort(byStart) };
      },
      { timeout: SAVE_TIMEOUT_MS },
    ),
  );
}

async function findStaff(tx: Tx, id: string) {
  const staff = await tx.user.findFirst({ where: { id, role: 'staff' } });
  if (!staff) throw new ApiError(400, 'VALIDATION_ERROR', 'staffId: must be a staff member');
  return staff;
}

/** Plans new shifts, skipping any that already exist or appear twice among the candidates. */
async function planCreate(tx: Tx, candidates: PlannedShift[], today: Date): Promise<Plan> {
  const wanted = candidates.filter((c) => c.start >= today);
  const shifts: PlannedShift[] = [];
  const skipped: SkippedShift[] = [];
  if (wanted.length > 0) {
    const starts = wanted.map((c) => c.start.getTime());
    const existing = await tx.shift.findMany({
      where: { start: { gte: new Date(Math.min(...starts)), lte: new Date(Math.max(...starts)) } },
    });
    const taken = new Set(existing.map(keyOf));
    for (const c of wanted) {
      if (taken.has(keyOf(c))) {
        skipped.push({ staffId: c.staffId, start: c.start, end: c.end, reason: 'DUPLICATE' });
      } else {
        taken.add(keyOf(c));
        shifts.push(c);
      }
    }
  }
  return { shifts, skipped, save: () => tx.shift.createMany({ data: shifts }) };
}

export function bulkCreate(b: z.output<typeof bulkCreateSchema>) {
  return run(b.preview, async (tx, today) => {
    if (!(await findStaff(tx, b.staffId)).active) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'staffId: must be an active staff member');
    }
    const candidates: PlannedShift[] = [];
    for (let day = b.fromDate; day <= b.toDate; day = addDays(day, 1)) {
      if (!b.weekdays.includes(manilaWeekday(day))) continue;
      candidates.push({ staffId: b.staffId, ...onDay(day, b.startTime, b.endTime), note: b.note ?? null });
    }
    return planCreate(tx, candidates, today);
  });
}

export function copyWeek(b: z.output<typeof copyWeekSchema>) {
  return run(b.preview, async (tx, today) => {
    if (b.staffId) await findStaff(tx, b.staffId);
    const source = await tx.shift.findMany({
      where: { staffId: b.staffId, start: { gte: b.sourceWeekStart, lt: addDays(b.sourceWeekStart, 7) } },
      include: { staff: { select: { active: true } } },
      orderBy: [{ start: 'asc' }, { createdAt: 'asc' }],
    });
    const candidates: PlannedShift[] = [];
    const inactive: SkippedShift[] = [];
    for (let week = b.targetFromDate; week <= b.targetToDate; week = addDays(week, 7)) {
      const offset = daysBetween(b.sourceWeekStart, week);
      for (const s of source) {
        const copy = { staffId: s.staffId, start: addDays(s.start, offset), end: addDays(s.end, offset) };
        if (s.staff.active) candidates.push({ ...copy, note: s.note });
        else if (copy.start >= today) inactive.push({ ...copy, reason: 'STAFF_INACTIVE' });
      }
    }
    const plan = await planCreate(tx, candidates, today);
    return { ...plan, skipped: [...plan.skipped, ...inactive] };
  });
}

/** Shifts of one person starting on the given dates, leaving out those before today. */
const startingIn = (b: { staffId: string; fromDate: Date; toDate: Date }, today: Date) => ({
  staffId: b.staffId,
  start: { gte: later(b.fromDate, today), lt: addDays(b.toDate, 1) },
});

export function bulkUpdate(b: z.output<typeof bulkUpdateSchema>) {
  return run(b.preview, async (tx, today) => {
    await findStaff(tx, b.staffId);
    const existing = await tx.shift.findMany({
      where: startingIn(b, today),
      orderBy: [{ start: 'asc' }, { createdAt: 'asc' }],
    });
    // A shift keeps its start date, so it can only collide with others in this same list.
    const taken = new Set(existing.map(keyOf));
    const changes: (PlannedShift & { id: string })[] = [];
    const skipped: SkippedShift[] = [];
    for (const s of existing) {
      const next = { staffId: s.staffId, ...onDay(startOfManilaDay(s.start), b.startTime, b.endTime) };
      if (keyOf(next) === keyOf(s)) continue; // already at these times: nothing to change
      if (taken.has(keyOf(next))) {
        skipped.push({ ...next, reason: 'DUPLICATE' });
      } else {
        taken.add(keyOf(next));
        changes.push({ id: s.id, ...next, note: s.note });
      }
    }
    return {
      shifts: changes.map(({ id: _id, ...shift }) => shift),
      skipped,
      save: async () => {
        for (const { id, start, end } of changes) await tx.shift.update({ where: { id }, data: { start, end } });
      },
    };
  });
}

export function bulkDelete(b: z.output<typeof bulkDeleteSchema>) {
  return run(b.preview, async (tx, today) => {
    await findStaff(tx, b.staffId);
    const where = startingIn(b, today);
    const existing = await tx.shift.findMany({ where });
    return {
      shifts: existing.map(({ staffId, start, end, note }) => ({ staffId, start, end, note })),
      skipped: [],
      save: () => tx.shift.deleteMany({ where }),
    };
  });
}
