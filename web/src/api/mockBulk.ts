import { MAX_BULK_DAYS } from '../limits';
import { addDays, daysInRange, manilaDay, manilaTimeInput, manilaToUtc, weekdayOf } from '../time';
import { ApiError } from './transport';
import type { BulkResult, Shift, User } from './types';

type Span = Pick<Shift, 'staffId' | 'start' | 'end'>;

const invalid = (message: string) => new ApiError(400, 'VALIDATION_ERROR', message);
const isDay = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const isTime = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const keyOf = (s: Span) => `${s.staffId}|${s.start}|${s.end}`;

function days(from: unknown, to: unknown): string[] {
  if (!isDay(from) || !isDay(to) || from > to) throw invalid('Bad date range.');
  const count = daysInRange(from, to);
  if (count > MAX_BULK_DAYS) throw invalid('Date range is too long.');
  return Array.from({ length: count }, (_, n) => addDays(from, n));
}

function span(day: string, startTime: unknown, endTime: unknown): { start: string; end: string } {
  if (!isTime(startTime) || !isTime(endTime) || startTime === endTime) throw invalid('Bad times.');
  return {
    start: manilaToUtc(day, startTime),
    end: manilaToUtc(endTime < startTime ? addDays(day, 1) : day, endTime),
  };
}

/** Bulk shift rules from API_CONTRACT.md. Returns the outcome and the shifts as they would be once saved. */
export function mockBulkShifts(
  path: string,
  rawBody: unknown,
  shifts: Shift[],
  users: User[],
  newId: () => string,
): { result: BulkResult; next: Shift[] } {
  const body = (rawBody ?? {}) as Record<string, unknown>;
  if (typeof body.preview !== 'boolean') throw invalid('preview is required.');
  const result: BulkResult = { preview: body.preview, shifts: [], skipped: [] };
  const today = manilaDay(new Date());
  const taken = new Set(shifts.map(keyOf));
  const staff = users.find((u) => u.id === body.staffId && u.role === 'staff');
  const wholeTeam = path === '/shifts/copy-week' && body.staffId === undefined;
  if (!staff && !wholeTeam) throw invalid('Unknown staff member.');

  const added: Shift[] = [];
  function add(shift: Omit<Shift, 'id'>) {
    const { note, ...at } = shift;
    if (manilaDay(at.start) < today) return;
    if (!users.find((u) => u.id === at.staffId)?.active) {
      result.skipped.push({ ...at, reason: 'STAFF_INACTIVE' });
    } else if (taken.has(keyOf(at))) {
      result.skipped.push({ ...at, reason: 'DUPLICATE' });
    } else {
      taken.add(keyOf(at));
      result.shifts.push({ ...at, note });
      added.push({ ...at, note, id: result.preview ? '' : newId() });
    }
  }

  if (path === '/shifts/bulk') {
    const weekdays = body.weekdays;
    if (!Array.isArray(weekdays) || !weekdays.length || !weekdays.every((d) => Number.isInteger(d) && d >= 1 && d <= 7)) {
      throw invalid('Bad weekdays.');
    }
    if (!staff!.active) throw invalid('Staff member is inactive.');
    for (const day of days(body.fromDate, body.toDate)) {
      const times = span(day, body.startTime, body.endTime);
      if (weekdays.includes(weekdayOf(day))) add({ staffId: staff!.id, ...times, note: (body.note as string) || null });
    }
    return { result, next: [...shifts, ...added] };
  }

  if (path === '/shifts/copy-week') {
    const { sourceWeekStart: source, targetFromDate, targetToDate } = body;
    const targets = days(targetFromDate, targetToDate);
    if (!isDay(source) || weekdayOf(source) !== 1 || weekdayOf(targets[0]) !== 1 || targets.length % 7 !== 0) {
      throw invalid('Weeks run from Monday to Sunday.');
    }
    for (const day of targets) {
      const sourceDay = addDays(source, weekdayOf(day) - 1);
      for (const s of shifts) {
        if (manilaDay(s.start) !== sourceDay || (staff && s.staffId !== staff.id)) continue;
        const start = manilaToUtc(day, manilaTimeInput(s.start));
        const end = new Date(Date.parse(start) + Date.parse(s.end) - Date.parse(s.start)).toISOString();
        add({ staffId: s.staffId, start, end, note: s.note });
      }
    }
    return { result, next: [...shifts, ...added] };
  }

  const range = days(body.fromDate, body.toDate);
  const affected = shifts.filter((s) => {
    const day = manilaDay(s.start);
    return s.staffId === staff!.id && day >= today && day >= range[0] && day <= range[range.length - 1];
  });

  if (path === '/shifts/bulk-delete') {
    result.shifts = affected.map(({ id: _id, ...s }) => s);
    return { result, next: shifts.filter((s) => !affected.includes(s)) };
  }

  span(range[0], body.startTime, body.endTime);
  const changed = new Map<string, Shift>();
  for (const s of affected) {
    const { id, ...rest } = s;
    const updated = { ...rest, ...span(manilaDay(s.start), body.startTime, body.endTime) };
    taken.delete(keyOf(s));
    if (taken.has(keyOf(updated))) {
      taken.add(keyOf(s));
      result.skipped.push({ staffId: updated.staffId, start: updated.start, end: updated.end, reason: 'DUPLICATE' });
    } else {
      taken.add(keyOf(updated));
      result.shifts.push(updated);
      changed.set(id, { ...updated, id });
    }
  }
  return { result, next: shifts.map((s) => changed.get(s.id) ?? s) };
}
