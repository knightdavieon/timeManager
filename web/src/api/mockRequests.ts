import { cutoffFor } from '../cutoff';
import { addDays, manilaDay, manilaToUtc } from '../time';
import { newEntry } from './mockOffline';
import { ApiError } from './transport';
import type { Correction, CorrectionInput, Leave, LeaveInput, StaffRequest, TimeEntry } from './types';

/** dayEntries is worked out when listing. */
type StoredCorrection = Omit<Correction, 'dayEntries'>;
type Decision = 'approve' | 'reject';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const invalid = (message: string) => new ApiError(400, 'VALIDATION_ERROR', message);

/** Corrections and leave in the mock. It does not work out lateness again after a correction. */
export function createMockRequests(entries: TimeEntry[], seed: boolean, cutoffDay: () => number) {
  const corrections: StoredCorrection[] = [];
  const leave: Leave[] = [];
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

  function addCorrection(person: { id: string; name: string }, input: CorrectionInput): StoredCorrection {
    const { date, clockIn, clockOut, reason } = input;
    const correction: StoredCorrection = {
      ...base(person, reason),
      date,
      clockIn,
      clockOut,
      originalClockIn: null,
      originalClockOut: null,
      replacedEntries: [],
    };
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
    // Extra hours beside the ones Bea has from 3:57 PM that day. They overlap by a minute, so
    // approving without replacing those is a conflict.
    ask(bea, ago(2), '15:00', '15:58', 'I came in early to help.');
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

  const overlaps = (e: TimeEntry, c: StoredCorrection) =>
    Date.parse(e.clockIn) < Date.parse(c.clockOut) &&
    (e.clockOut ? Date.parse(e.clockOut) : Infinity) > Date.parse(c.clockIn);

  const dayEntries = (c: StoredCorrection) =>
    entries
      .filter((e) => e.userId === c.staffId && (manilaDay(e.clockIn) === c.date || overlaps(e, c)))
      .sort((a, b) => Date.parse(a.clockIn) - Date.parse(b.clockIn));

  function apply(c: StoredCorrection, replaceEntryIds: string[] | undefined): void {
    const offered = dayEntries(c);
    if (!Array.isArray(replaceEntryIds) || replaceEntryIds.some((id) => !offered.some((e) => e.id === id))) {
      throw invalid('Choose records from that day.');
    }
    const replaced = offered.filter((e) => replaceEntryIds.includes(e.id));
    if (offered.some((e) => !replaced.includes(e) && overlaps(e, c))) {
      throw new ApiError(409, 'PUNCH_CONFLICT', 'These hours overlap other hours.');
    }
    for (const e of replaced) entries.splice(entries.indexOf(e), 1);
    // Not punches, so there is no received time.
    entries.push({
      ...newEntry(`e-${c.id}`, c.staffId, c.clockIn, c.clockOut),
      clockInReceivedAt: null,
      clockOutReceivedAt: null,
    });
    c.replacedEntries = replaced.map(({ clockIn, clockOut }) => ({ clockIn, clockOut }));
    c.originalClockIn = replaced[0]?.clockIn ?? null;
    c.originalClockOut = replaced[0]?.clockOut ?? null;
  }

  return {
    listCorrections: (): Correction[] => corrections.map((c) => ({ ...c, dayEntries: dayEntries(c) })),
    leave,

    fileCorrection(person: { id: string; name: string }, input: CorrectionInput): { id: string } {
      const { date, clockIn, clockOut, reason } = input;
      if (!DAY.test(date ?? '') || !reason?.trim()) throw invalid('Date and reason are required.');
      if (!(Date.parse(clockOut) > Date.parse(clockIn))) throw invalid('Clock out must be after clock in.');
      const current = cutoffFor(manilaDay(new Date()), cutoffDay());
      if (date < current.from || date > current.to) {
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

    decideCorrection(id: string, decision: Decision, ownerName: string, replaceEntryIds?: string[]): void {
      const correction = findOpen(corrections, id);
      if (decision === 'approve') apply(correction, replaceEntryIds);
      close(correction, decision, ownerName);
    },

    decideLeave: (id: string, decision: Decision, ownerName: string): void =>
      close(findOpen(leave, id), decision, ownerName),
  };
}
