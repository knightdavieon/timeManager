import type { DailyRate, Holiday, LeaveRequest, RestDayDecision, Shift, ShortDecision, TimeEntry } from '@prisma/client';
import { addDays, daysBetween, manilaDate, nextManilaMidnight, toManilaDate } from './manila';
import type { PayRules } from './paySettings';

// The contract's "Day rules", for one person and one cutoff. No database access here.

const MINUTE_MS = 60_000;
/** An unreviewed punch this close to a shift can belong to it, even on another calendar day. */
const PUNCH_MARGIN_MS = 2 * 60 * MINUTE_MS;
/** On a rest day: from here the daily rate, from half of it half the rate, and below that the owner decides. */
const FULL_REST_DAY_MINUTES = 480;
const HALF_REST_DAY_MINUTES = 240;

export type PayFlag = 'SHORT_UNDECIDED' | 'REST_DAY_UNDECIDED' | 'NEEDS_CHECKING';

export interface PayInput {
  /** Every Manila date of the cutoff, in order. */
  dates: string[];
  now: Date;
  rules: PayRules;
  active: boolean;
  holidays: Holiday[];
  /** The person's records. Shifts and entries also from just outside the cutoff, ordered by time. */
  shifts: Shift[];
  entries: TimeEntry[];
  /** Times of the punches the owner has not reviewed yet. */
  openPunches: Date[];
  /** Approved leave only. */
  leave: Pick<LeaveRequest, 'fromDate' | 'toDate'>[];
  rates: Pick<DailyRate, 'id' | 'dailyRate' | 'effectiveFrom'>[];
  decisions: Pick<ShortDecision, 'id' | 'date' | 'shortMinutes' | 'deduct'>[];
  restDayDecisions: Pick<RestDayDecision, 'id' | 'date' | 'workedMinutes' | 'pay'>[];
}

export interface PayDay {
  date: string;
  shift: Shift | null;
  entries: TimeEntry[];
  leave: boolean;
  holiday: Holiday | null;
  /** Work on a day without a shift. */
  restDayWork: boolean;
  workedMinutes: number;
  nightMinutes: number;
  shortMinutes: number;
  /** The part of shortMinutes that overtime filled. */
  offsetMinutes: number;
  /** Counted overtime, including what went into offsets. */
  overtimeMinutes: number;
  /** Too little work on a rest day for a fixed amount, so the owner decides the pay. */
  ownerDecides: boolean;
  /** Included in fullPay. */
  nightPay: number;
  /** The most the day can pay, before an owner's decision; null if it cannot be worked out (yet). */
  fullPay: number | null;
  /** null while pending. */
  pay: number | null;
  flags: PayFlag[];
}

interface Span {
  start: number;
  end: number;
}
const length = (spans: Span[]) => spans.reduce((sum, s) => sum + s.end - s.start, 0);
const clip = (spans: Span[], from: number, to: number): Span[] =>
  spans
    .map((s) => ({ start: Math.max(s.start, from), end: Math.min(s.end, to) }))
    .filter((s) => s.end > s.start);
const minutesOf = (ms: number) => Math.floor(ms / MINUTE_MS);
const roundDown = (minutes: number, step: number) => Math.floor(minutes / step) * step;

/** The first `ms` milliseconds of the spans, which are in time order. */
function firstPart(spans: Span[], ms: number): Span[] {
  const part: Span[] = [];
  for (const { start, end } of spans) {
    if (ms <= 0) break;
    const taken = Math.min(ms, end - start);
    part.push({ start, end: start + taken });
    ms -= taken;
  }
  return part;
}

function nightMs(spans: Span[], { nightStart, nightEnd }: PayRules): number {
  if (!spans.length) return 0;
  const time = (hhmm: string) => (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))) * MINUTE_MS;
  const from = time(nightStart);
  const to = time(nightEnd) + (nightEnd < nightStart ? 24 * 60 * MINUTE_MS : 0);
  let ms = 0;
  // From the night that began the evening before.
  let midnight = addDays(manilaDate(toManilaDate(new Date(spans[0].start))), -1);
  for (; midnight.getTime() < spans[spans.length - 1].end; midnight = addDays(midnight, 1)) {
    ms += length(clip(spans, midnight.getTime() + from, midnight.getTime() + to));
  }
  return ms;
}

const overlaps = (e: TimeEntry, s: Shift, now: Date) => e.clockIn < s.end && (e.clockOut ?? now) > s.start;

/** The rate in force on a date: the latest one that had started, and of equal dates the last one saved. */
function rateOn(date: string, rates: PayInput['rates']): number | null {
  const started = rates.filter((r) => r.effectiveFrom <= date);
  started.sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || b.id - a.id);
  return started[0]?.dailyRate ?? null;
}

/** One day before offsets and decisions: `pay` is still null and nothing is flagged as undecided. */
function workOutDay(date: string, input: PayInput): PayDay {
  const { now, rules, shifts, leave, holidays } = input;
  const ownShifts = shifts.filter((s) => toManilaDate(s.start) === date);
  const shift = ownShifts.at(0) ?? null;
  // An entry belongs to the shifts it overlaps, otherwise to the date it starts.
  const entries = input.entries.filter((e) => {
    const matching = shifts.filter((s) => overlaps(e, s, now));
    return matching.length ? matching.some((s) => ownShifts.includes(s)) : toManilaDate(e.clockIn) === date;
  });
  const onLeave = leave.some((l) => l.fromDate <= date && date <= l.toDate);
  const holiday = holidays.find((h) => h.date === date) ?? null;

  const start = shift ? shift.start.getTime() : -Infinity; // coming early does not count
  const end = shift ? Math.max(...ownShifts.map((s) => s.end.getTime())) : Infinity;
  // One entry can run into the next day's shift. From there on its time belongs to that day.
  const nextStart = shifts.find((s) => shift && s.start > shift.start && !ownShifts.includes(s))?.start.getTime();
  const spans = entries.flatMap((e) =>
    e.clockOut ? clip([{ start: e.clockIn.getTime(), end: e.clockOut.getTime() }], start, nextStart ?? Infinity) : [],
  );

  const holidayPercent =
    holiday?.type === 'regular' ? rules.regularHolidayWorkedPercent : holiday ? rules.specialHolidayWorkedPercent : 0;
  const restPercent = shift ? 0 : rules.restDayPercent;
  const unreviewed = input.openPunches.some(
    (t) =>
      toManilaDate(t) === date ||
      ownShifts.some(
        (s) => t.getTime() >= s.start.getTime() - PUNCH_MARGIN_MS && t.getTime() <= s.end.getTime() + PUNCH_MARGIN_MS,
      ),
  );
  const needsChecking =
    unreviewed ||
    entries.some((e) => !e.clockOut || e.autoClosed) ||
    // The contract has no rule for these, so no amount is worked out for them: work on leave, several
    // shifts on one day, and a shift that overlaps the next day's.
    (entries.length > 0 && (onLeave || ownShifts.length > 1 || (nextStart !== undefined && nextStart < end)));
  const over = now >= (shift ? new Date(end) : nextManilaMidnight(manilaDate(date)));

  const afterEnd = clip(spans, end, Infinity);
  let shortMinutes = 0;
  let overtimeMinutes = 0;
  // Not from times that may still change: they would settle the pay of other days through offsets.
  if (shift && over && !needsChecking && entries.length) {
    const during = clip(spans, start, end);
    const short = during.length
      ? Math.min(...during.map((s) => s.start)) - start + (end - Math.max(...during.map((s) => s.end)))
      : end - start;
    shortMinutes = roundDown(minutesOf(short), rules.roundingStep);
    const overtime = minutesOf(length(afterEnd));
    if (overtime >= rules.overtimeMinimum) overtimeMinutes = roundDown(overtime, rules.roundingStep);
  }
  // Time after the shift counts only as far as it is counted overtime.
  const counted = [...clip(spans, start, end), ...firstPart(afterEnd, overtimeMinutes * MINUTE_MS)];
  const workedMinutes = minutesOf(length(counted));
  const nightMinutes = minutesOf(nightMs(counted, rules));

  const rate = rateOn(date, input.rates);
  const share = (percent: number) => (rate === null ? null : Math.round((rate * percent) / 100));
  const ownerDecides =
    !shift && over && !needsChecking && workedMinutes > 0 && workedMinutes < HALF_REST_DAY_MINUTES;
  const halfDay = !shift && workedMinutes >= HALF_REST_DAY_MINUTES && workedMinutes < FULL_REST_DAY_MINUTES;
  const nightPay = Math.round((nightMinutes * rules.nightPayPerHour) / 60);
  let fullPay: number | null;
  if (needsChecking) fullPay = null;
  else if (onLeave) fullPay = 0;
  else if (!over) fullPay = null;
  else if (shift ? entries.length : workedMinutes) {
    const base = share((100 + holidayPercent + restPercent) * (halfDay ? 0.5 : 1));
    fullPay = base === null ? null : base + nightPay;
  } else if (!shift && holiday?.type === 'regular' && rules.regularHolidayOffPercent && rate !== null) {
    // When someone left is not recorded, so for inactive staff this cannot be known.
    fullPay = input.active ? share(rules.regularHolidayOffPercent) : null;
  } else fullPay = 0; // missed, or a rest day without work

  return {
    date,
    shift,
    entries,
    leave: onLeave,
    holiday,
    restDayWork: !shift && workedMinutes > 0,
    workedMinutes,
    nightMinutes,
    shortMinutes,
    offsetMinutes: 0,
    overtimeMinutes,
    ownerDecides,
    nightPay,
    fullPay,
    pay: null,
    flags: needsChecking ? ['NEEDS_CHECKING'] : [],
  };
}

/** The decision that was saved last for a date. */
const latestOn = <T extends { id: number; date: string }>(date: string, decisions: T[]): T | undefined =>
  decisions.filter((d) => d.date === date).sort((a, b) => b.id - a.id)[0];

/** The most an owner can decide to pay for a rest day. Night pay is added to it, not part of it. */
export const restDayLimit = (day: PayDay) => (day.fullPay === null ? null : day.fullPay - day.nightPay);

export function workOutDays(input: PayInput): PayDay[] {
  const { rules, decisions, restDayDecisions } = input;
  const days = input.dates.map((date) => workOutDay(date, input));

  // Offsets: each short day in date order takes the earliest overtime left, from before or after it.
  const overtimeLeft = new Map(days.map((d) => [d, d.overtimeMinutes]));
  for (const short of days) {
    for (const source of days) {
      const minutes = Math.min(short.shortMinutes - short.offsetMinutes, overtimeLeft.get(source)!);
      short.offsetMinutes += minutes;
      overtimeLeft.set(source, overtimeLeft.get(source)! - minutes);
    }
  }

  for (const day of days) {
    if (day.fullPay !== null && overtimeLeft.get(day)! >= rules.overtimeMinimum) day.fullPay += rules.overtimePay;
    day.pay = day.fullPay;
    if (day.ownerDecides) {
      const decision = latestOn(day.date, restDayDecisions);
      const limit = restDayLimit(day);
      // Decided for other worked minutes, or for more than the day can now pay: ask again.
      if (!decision || decision.workedMinutes !== day.workedMinutes || (limit !== null && decision.pay > limit)) {
        day.pay = null;
        day.flags.push('REST_DAY_UNDECIDED');
      } else if (limit !== null) day.pay = decision.pay + day.nightPay;
    }
    const left = day.shortMinutes - day.offsetMinutes;
    if (!left) continue;
    const decision = latestOn(day.date, decisions);
    // Decided for another amount of short time, or for more than the day now pays: ask again.
    if (!decision || decision.shortMinutes !== left || (day.fullPay !== null && decision.deduct > day.fullPay)) {
      day.pay = null;
      day.flags.push('SHORT_UNDECIDED');
    } else if (day.fullPay !== null) day.pay = day.fullPay - decision.deduct;
  }
  return days;
}

/** All dates from one to another, both included. */
export function datesBetween(from: string, to: string): string[] {
  const dates: string[] = [];
  const count = daysBetween(manilaDate(from), manilaDate(to)) + 1;
  for (let i = 0; i < count; i++) dates.push(toManilaDate(addDays(manilaDate(from), i)));
  return dates;
}
