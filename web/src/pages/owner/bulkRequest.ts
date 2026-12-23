import type { Api, BulkResult, User } from '../../api';
import { MAX_BULK_DAYS } from '../../limits';
import { addDays, daysInRange, manilaDay, weekStart } from '../../time';

export type BulkMode = 'add' | 'copy' | 'change' | 'delete';

/** Choice in the copy form. The API expects no staffId for this. */
export const EVERYONE = 'everyone';

export interface BulkFormValues {
  mode: BulkMode;
  staffId: string;
  fromDate: string;
  toDate: string;
  weekdays: number[];
  startTime: string;
  endTime: string;
  note: string;
  /** Any day in the week to copy. */
  sourceDay: string;
  /** Any day in the first and last weeks to fill. */
  firstTargetDay: string;
  lastTargetDay: string;
}

export function initialValues(): BulkFormValues {
  const today = manilaDay(new Date());
  return {
    mode: 'add',
    staffId: '',
    fromDate: today,
    toDate: addDays(today, 6),
    weekdays: [1, 2, 3, 4, 5],
    startTime: '09:00',
    endTime: '17:00',
    note: '',
    sourceDay: weekStart(today),
    firstTargetDay: addDays(weekStart(today), 7),
    lastTargetDay: addDays(weekStart(today), 7),
  };
}

/** New shifts are for active staff only. Existing ones can still be changed or deleted. */
export function staffChoices(mode: BulkMode, staff: User[]): User[] {
  return staff.filter((s) => s.role === 'staff' && (s.active || mode === 'change' || mode === 'delete'));
}

function rangeProblem(first: string, last: string): string | null {
  if (first > last) return 'The first date must not be after the last date.';
  if (daysInRange(first, last) > MAX_BULK_DAYS) {
    return `Choose at most ${MAX_BULK_DAYS} days (${Math.floor(MAX_BULK_DAYS / 7)} full weeks) at a time.`;
  }
  return null;
}

export type BulkSend = (api: Api, preview: boolean) => Promise<BulkResult>;

/** Checks the form and returns either what is wrong or the request, which is the same for preview and save. */
export function buildRequest(v: BulkFormValues): { problem: string } | { send: BulkSend } {
  if (!v.staffId) return { problem: v.mode === 'copy' ? 'Choose a staff member or everyone.' : 'Choose a staff member.' };

  if (v.mode === 'copy') {
    if (!v.sourceDay || !v.firstTargetDay || !v.lastTargetDay) return { problem: 'Choose all three weeks.' };
    const body = {
      sourceWeekStart: weekStart(v.sourceDay),
      targetFromDate: weekStart(v.firstTargetDay),
      targetToDate: addDays(weekStart(v.lastTargetDay), 6),
      ...(v.staffId === EVERYONE ? {} : { staffId: v.staffId }),
    };
    if (body.targetFromDate > body.targetToDate) {
      return { problem: 'The first week to fill must not be after the last week to fill.' };
    }
    const problem = rangeProblem(body.targetFromDate, body.targetToDate);
    return problem ? { problem } : { send: (api, preview) => api.copyWeek(body, preview) };
  }

  if (!v.fromDate || !v.toDate) return { problem: 'Choose both dates.' };
  const problem = rangeProblem(v.fromDate, v.toDate);
  if (problem) return { problem };
  const target = { staffId: v.staffId, fromDate: v.fromDate, toDate: v.toDate };
  if (v.mode === 'delete') return { send: (api, preview) => api.bulkDeleteShifts(target, preview) };

  if (!v.startTime || !v.endTime) return { problem: 'Choose a start time and an end time.' };
  if (v.startTime === v.endTime) return { problem: 'The end time must be different from the start time.' };
  const times = { startTime: v.startTime, endTime: v.endTime };
  if (v.mode === 'change') return { send: (api, preview) => api.bulkUpdateShifts({ ...target, ...times }, preview) };

  if (v.weekdays.length === 0) return { problem: 'Choose at least one weekday.' };
  const note = v.note.trim();
  const body = { ...target, ...times, weekdays: v.weekdays, ...(note ? { note } : {}) };
  return { send: (api, preview) => api.bulkAddShifts(body, preview) };
}
