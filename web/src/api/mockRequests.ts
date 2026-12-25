import { addDays, manilaDay, manilaToUtc } from '../time';
import { newEntry } from './mockOffline';
import { ApiError } from './transport';
import type { Correction, CorrectionInput, Leave, LeaveInput, StaffRequest, TimeEntry } from './types';

type Decision = 'approve' | 'reject';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const invalid = (message: string) => new ApiError(400, 'VALIDATION_ERROR', message);

/** Day 1 to 15 or 16 to month end, as "2026-12-a" or "2026-12-b". The mock has no pay settings yet. */
const cutoffOf = (day: string) => `${day.slice(0, 7)}-${Number(day.slice(8)) <= 15 ? 'a' : 'b'}`;

/** Corrections and leave in the mock. It does not work out lateness again after a correction. */
export function createMockRequests(entries: TimeEntry[], seed: boolean) {
  const corrections: Correction[] = [];
  const leave: Leave[] = [];
  /** The entry each correction changes, if there was one. */
  const targets = new Map<string, TimeEntry>();
  let nextId = 1;

  const base = (person: { id: string; name: string }, reason: string): StaffRequest => ({
    id: `r-${nextId++}`,
    staffId: person.id,
    staffName: person.name,
    reason,
    status: 'open',
    createdAt: new Date().toISOString(),
    decidedBy: null,
    decidedAt: null,
  });

  function addCorrection(person: { id: string; name: string }, input: CorrectionInput): Correction {
    const { date, clockIn, clockOut, reason } = input;
    // With several entries that day, the one starting nearest to the requested time.
    const distance = (e: TimeEntry) => Math.abs(Date.parse(e.clockIn) - Date.parse(clockIn));
    const target = entries
      .filter((e) => e.userId === person.id && manilaDay(e.clockIn) === date)
      .sort((a, b) => distance(a) - distance(b))[0];
    const correction: Correction = {
      ...base(person, reason),
      date,
      clockIn,
      clockOut,
      originalClockIn: target?.clockIn ?? null,
      originalClockOut: target?.clockOut ?? null,
    };
    if (target) targets.set(correction.id, target);
    corrections.push(correction);
    return correction;
  }

  if (seed) {
    const sam = { id: 'u-staff', name: 'Sam Staff' };
    const bea = { id: 'u-staff2', name: 'Bea Barista' };
    const today = manilaDay(new Date());
    const ago = (n: number) => addDays(today, -n);
    const ask = (person: typeof sam, date: string, start: string, end: string, reason: string) =>
      addCorrection(person, { date, clockIn: manilaToUtc(date, start), clockOut: manilaToUtc(date, end), reason });
    ask(sam, ago(2), '07:58', '16:00', 'I forgot to clock out.');
    ask(sam, ago(4), '08:00', '16:00', 'The tablet was off when I came in.');
    // Extra hours beside the ones Bea has from 3:57 PM that day. They overlap by a minute, so this is a conflict.
    ask(bea, ago(2), '15:00', '15:58', 'I came in early to help.');
    targets.delete(corrections[2].id);
    Object.assign(corrections[2], { originalClockIn: null, originalClockOut: null });
    leave.push({ ...base(bea, 'Family event.'), fromDate: addDays(today, 7), toDate: addDays(today, 8) });
  }

  function findOpen<T extends StaffRequest>(list: T[], id: string): T {
    const found = list.find((x) => x.id === id);
    if (!found) throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    if (found.status !== 'open') throw new ApiError(409, 'ALREADY_DECIDED', 'Already decided.');
    return found;
  }

  function close(request: StaffRequest, decision: Decision, ownerName: string): void {
    request.status = decision === 'approve' ? 'approved' : 'rejected';
    request.decidedBy = ownerName;
    request.decidedAt = new Date().toISOString();
  }

  function apply(c: Correction): void {
    const target = targets.get(c.id);
    const overlaps = entries.some(
      (e) =>
        e !== target &&
        e.userId === c.staffId &&
        Date.parse(e.clockIn) < Date.parse(c.clockOut) &&
        (e.clockOut ? Date.parse(e.clockOut) : Infinity) > Date.parse(c.clockIn),
    );
    if (overlaps) throw new ApiError(409, 'PUNCH_CONFLICT', 'These hours overlap other hours.');
    if (target) Object.assign(target, { clockIn: c.clockIn, clockOut: c.clockOut, autoClosed: false, lateMinutes: null });
    else entries.push(newEntry(`e-${c.id}`, c.staffId, c.clockIn, c.clockOut));
  }

  return {
    corrections,
    leave,

    fileCorrection(person: { id: string; name: string }, input: CorrectionInput): { id: string } {
      const { date, clockIn, clockOut, reason } = input;
      if (!DAY.test(date ?? '') || !reason?.trim()) throw invalid('Date and reason are required.');
      if (!(Date.parse(clockOut) > Date.parse(clockIn))) throw invalid('Clock out must be after clock in.');
      if (cutoffOf(date) !== cutoffOf(manilaDay(new Date()))) {
        throw new ApiError(400, 'OUTSIDE_CUTOFF', 'Not in the current cutoff.');
      }
      return { id: addCorrection(person, { date, clockIn, clockOut, reason }).id };
    },

    fileLeave(person: { id: string; name: string }, { fromDate, toDate, reason }: LeaveInput): { id: string } {
      if (!DAY.test(fromDate ?? '') || !DAY.test(toDate ?? '') || fromDate > toDate) throw invalid('Check the dates.');
      if (!reason?.trim()) throw invalid('A reason is required.');
      const request: Leave = { ...base(person, reason), fromDate, toDate };
      leave.push(request);
      return { id: request.id };
    },

    decideCorrection(id: string, decision: Decision, ownerName: string): void {
      const correction = findOpen(corrections, id);
      if (decision === 'approve') apply(correction);
      close(correction, decision, ownerName);
    },

    decideLeave: (id: string, decision: Decision, ownerName: string): void =>
      close(findOpen(leave, id), decision, ownerName),
  };
}
