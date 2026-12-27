import { cutoffFor, previousCutoff } from '../cutoff';
import { addDays, daysInRange, manilaDay, manilaToUtc, minutesBetween, minutesInRange } from '../time';
import { newEntry } from './mockOffline';
import { ApiError, type HttpMethod } from './transport';
import type {
  DailyRate,
  Device,
  Holiday,
  HolidayInput,
  Leave,
  Payroll,
  PayrollDay,
  PayrollPerson,
  PaySettings,
  PunchIssue,
  RestDayDecisionInput,
  Shift,
  ShortDecisionInput,
  TimeEntry,
} from './types';

const DEFAULTS: PaySettings = {
  cutoffDay: 15,
  overtimeMinimum: 60,
  roundingStep: 30,
  nightStart: '22:00',
  nightEnd: '05:00',
  overtimePay: 5000,
  nightPayPerHour: 0,
  restDayPercent: 0,
  regularHolidayWorkedPercent: 0,
  regularHolidayOffPercent: 0,
  specialHolidayWorkedPercent: 0,
};

/** Minutes worked on a rest day that pay the full and the half daily rate. Less is the owner's choice. */
const REST_FULL = 480;
const REST_HALF = 240;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const invalid = (message: string) => new ApiError(400, 'VALIDATION_ERROR', message);
const notFound = () => new ApiError(404, 'NOT_FOUND', 'Not found.');
const isWhole = (value: unknown, min = 0) => Number.isInteger(value) && (value as number) >= min;
const sum = <T>(list: T[], value: (item: T) => number) => list.reduce((n, x) => n + value(x), 0);

/** Last cutoff: Sam has undecided short time, an unclosed day and short work on a rest day, Bea has overtime that offsets short time. */
export function seedPayroll(today: string): { shifts: Shift[]; entries: TimeEntry[] } {
  const { from } = previousCutoff(cutoffFor(today, DEFAULTS.cutoffDay), DEFAULTS.cutoffDay);
  const shifts: Shift[] = [];
  const entries: TimeEntry[] = [];
  const add = (staffId: string, n: number, clockIn: string, clockOut: string | null) => {
    const day = addDays(from, n);
    const id = `pay-${staffId}-${n}`;
    shifts.push({ id: `s-${id}`, staffId, start: manilaToUtc(day, '08:00'), end: manilaToUtc(day, '16:00'), note: null });
    const out = clockOut ? manilaToUtc(day, clockOut) : manilaToUtc(addDays(day, 1), '00:00');
    entries.push({ ...newEntry(`e-${id}`, staffId, manilaToUtc(day, clockIn), out), autoClosed: !clockOut });
  };
  add('u-staff', 0, '07:55', '16:00');
  add('u-staff', 1, '08:40', '16:00');
  add('u-staff', 2, '08:00', null);
  const restDay = addDays(from, 3);
  entries.push(newEntry('e-pay-rest', 'u-staff', manilaToUtc(restDay, '09:00'), manilaToUtc(restDay, '12:00')));
  add('u-staff2', 0, '09:00', '16:00');
  add('u-staff2', 1, '08:00', '18:00');
  return { shifts, entries };
}

interface Sources {
  staff: () => { id: string; name: string }[];
  shifts: () => Shift[];
  entries: TimeEntry[];
  issues: PunchIssue[];
  devices: Device[];
  leave: () => Leave[];
}

/**
 * Pay settings and a cutoff report good enough to try the screens. The backend decides the real rules.
 * Here shortMinutes and overtimeMinutes are before offset, and offsetMinutes is on the day that was short.
 */
export function createMockPayroll({ staff, shifts, entries, issues, devices, leave }: Sources) {
  let settings = DEFAULTS;
  let nextId = 1;
  const today = () => manilaDay(new Date());
  const holidays: Holiday[] = [
    { id: 'h-1', date: `${today().slice(0, 4)}-12-25`, name: 'Christmas Day', type: 'regular' },
    { id: 'h-2', date: `${today().slice(0, 4)}-08-21`, name: 'Ninoy Aquino Day', type: 'special' },
  ];
  const rates = new Map<string, DailyRate[]>([
    ['u-staff', [{ dailyRate: 60000, effectiveFrom: addDays(today(), -90) }]],
    ['u-staff2', [{ dailyRate: 65050, effectiveFrom: addDays(today(), -90) }]],
  ]);
  /** Centavos to deduct, by "staffId date". */
  const decisions = new Map<string, number>();
  /** Chosen rest day pay, by "staffId date". It counts only while the worked minutes are the same. */
  const restDecisions = new Map<string, { pay: number; workedMinutes: number }>();

  const rateOn = (staffId: string, date: string) =>
    (rates.get(staffId) ?? [])
      .filter((r) => r.effectiveFrom <= date)
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0]?.dailyRate;

  /** Percents on top of the daily rate for a day that was worked. */
  const extraPercent = (d: Pick<PayrollDay, 'shift' | 'holiday'>) =>
    (d.shift ? 0 : settings.restDayPercent) +
    (d.holiday?.type === 'regular' ? settings.regularHolidayWorkedPercent : 0) +
    (d.holiday?.type === 'special' ? settings.specialHolidayWorkedPercent : 0);

  const ownerDecidesRest = (d: PayrollDay) =>
    !d.shift && d.workedMinutes > 0 && d.workedMinutes < REST_HALF && !d.flags.includes('NEEDS_CHECKING');

  function nightMinutes(date: string, worked: { start: string; end: string }[]): number {
    const { nightStart, nightEnd } = settings;
    const overnight = nightEnd <= nightStart ? 1 : 0;
    return sum([-1, 0, 1], (n) => {
      const day = addDays(date, n);
      const night = { from: manilaToUtc(day, nightStart), to: manilaToUtc(addDays(day, overnight), nightEnd) };
      return sum(worked, (w) => minutesInRange(w.start, w.end, night));
    });
  }

  function person({ id, name }: { id: string; name: string }, from: string, to: string): PayrollPerson {
    const { overtimeMinimum, roundingStep } = settings;
    const roundDown = (n: number) => Math.floor(n / roundingStep) * roundingStep;
    const days: (PayrollDay & { night: number })[] = [];
    for (let n = 0; n < daysInRange(from, to); n++) {
      const date = addDays(from, n);
      if (date > today()) break;
      const shift = shifts().find((s) => s.staffId === id && manilaDay(s.start) === date) ?? null;
      const own = entries
        .filter((e) => e.userId === id && manilaDay(e.clockIn) === date)
        .sort((a, b) => a.clockIn.localeCompare(b.clockIn));
      const onLeave = leave().some(
        (l) => l.staffId === id && l.status === 'approved' && l.fromDate <= date && date <= l.toDate,
      );
      const holiday = holidays.find((h) => h.date === date) ?? null;
      const unreviewed = issues.some((i) => i.staffId === id && i.status === 'open' && manilaDay(i.punchedAt) === date);
      const notYet = shift && own.length === 0 && Date.parse(shift.end) > Date.now();
      if (notYet || (!shift && own.length === 0 && !onLeave && !holiday && !unreviewed)) continue;

      const checking = unreviewed || own.some((e) => !e.clockOut || e.autoClosed);
      // Early arrival does not count.
      const worked = own.flatMap((e) => {
        const start = shift && e.clockIn < shift.start ? shift.start : e.clockIn;
        return e.clockOut && e.clockOut > start ? [{ start, end: e.clockOut }] : [];
      });
      let short = 0;
      let overtime = 0;
      if (shift && worked.length > 0 && !checking) {
        const end = worked[worked.length - 1].end;
        const late = Math.max(0, minutesBetween(shift.start, worked[0].start));
        short = roundDown(late + Math.max(0, minutesBetween(end, shift.end)));
        const extra = Math.max(0, minutesBetween(shift.end, end));
        overtime = extra < overtimeMinimum ? 0 : roundDown(extra);
      }
      days.push({
        date,
        shift,
        entries: own,
        workedMinutes: sum(worked, (w) => minutesBetween(w.start, w.end)),
        shortMinutes: onLeave ? 0 : short,
        offsetMinutes: 0,
        overtimeMinutes: overtime,
        leave: onLeave,
        holiday,
        pay: null,
        flags: checking ? ['NEEDS_CHECKING'] : [],
        night: nightMinutes(date, worked),
      });
    }

    const left = new Map(days.map((d) => [d.date, d.overtimeMinutes]));
    for (const d of days) {
      for (const [date, minutes] of left) {
        const used = Math.min(minutes, d.shortMinutes - d.offsetMinutes);
        d.offsetMinutes += used;
        left.set(date, minutes - used);
      }
    }

    for (const d of days) {
      const deduct = decisions.get(`${id} ${d.date}`);
      if (d.shortMinutes > d.offsetMinutes && deduct === undefined) d.flags.push('SHORT_UNDECIDED');
      const chosen = restDecisions.get(`${id} ${d.date}`);
      const restPay = chosen?.workedMinutes === d.workedMinutes ? chosen.pay : undefined;
      const ownerDecides = ownerDecidesRest(d);
      if (ownerDecides && restPay === undefined) d.flags.push('REST_DAY_UNDECIDED');
      const rate = rateOn(id, d.date);
      if (d.flags.length > 0 || rate === undefined) continue;
      const percentOf = (percent: number) => Math.round((rate * percent) / 100);
      if (d.workedMinutes === 0) {
        d.pay = !d.leave && d.holiday?.type === 'regular' ? percentOf(settings.regularHolidayOffPercent) : 0;
        continue;
      }
      const full = 100 + extraPercent(d);
      const base = ownerDecides ? restPay! : percentOf(d.shift || d.workedMinutes >= REST_FULL ? full : full / 2);
      d.pay =
        base +
        (left.get(d.date)! >= Math.max(1, overtimeMinimum) ? settings.overtimePay : 0) +
        Math.round((d.night * settings.nightPayPerHour) / 60) -
        (d.shortMinutes > d.offsetMinutes ? (deduct ?? 0) : 0);
    }

    const worked = (list: PayrollDay[]) => sum(list, (d) => d.workedMinutes);
    return {
      staffId: id,
      name,
      days: days.map(({ night: _night, ...d }) => d),
      totals: {
        workedMinutes: worked(days),
        shortMinutes: sum(days, (d) => d.shortMinutes),
        offsetMinutes: sum(days, (d) => d.offsetMinutes),
        overtimeMinutes: sum(days, (d) => d.overtimeMinutes),
        nightMinutes: sum(days, (d) => d.night),
        restDayMinutes: worked(days.filter((d) => !d.shift)),
        regularHolidayMinutes: worked(days.filter((d) => d.holiday?.type === 'regular')),
        specialHolidayMinutes: worked(days.filter((d) => d.holiday?.type === 'special')),
        pay: sum(days, (d) => d.pay ?? 0),
        pending: days.some((d) => d.flags.length > 0),
      },
    };
  }

  function report(query: URLSearchParams): Payroll {
    const from = query.get('from') ?? '';
    const to = query.get('to') ?? '';
    if (!DAY.test(from) || !DAY.test(to)) throw invalid('Dates are required.');
    const cutoff = cutoffFor(from, settings.cutoffDay);
    if (cutoff.from !== from || cutoff.to !== to) throw new ApiError(400, 'OUTSIDE_CUTOFF', 'Not one cutoff.');
    const ended = Date.parse(manilaToUtc(addDays(to, 1), '00:00'));
    return {
      from,
      to,
      unsyncedWarning: devices.some(
        (d) =>
          !d.revoked &&
          ((d.pendingCount ?? 0) > 0 || (ended <= Date.now() && (!d.lastSyncAt || Date.parse(d.lastSyncAt) < ended))),
      ),
      staff: staff().map((s) => person(s, from, to)),
    };
  }

  /** Quoted, and never starting with a character a spreadsheet reads as a formula. */
  const csvCell = (value: string | number) =>
    `"${String(value).replace(/^(?=[=+\-@\t\r])/, "'").replaceAll('"', '""')}"`;

  function toCsv({ staff: people }: Payroll): Blob {
    const head = ['Name', 'Worked', 'Short', 'Offset', 'Overtime', 'Night', 'Rest day', 'Regular holiday', 'Special holiday'];
    const rows = people.map(({ name, totals: t }) => [
      name,
      ...[
        t.workedMinutes,
        t.shortMinutes,
        t.offsetMinutes,
        t.overtimeMinutes,
        t.nightMinutes,
        t.restDayMinutes,
        t.regularHolidayMinutes,
        t.specialHolidayMinutes,
      ].map((minutes) => (minutes / 60).toFixed(2)),
    ]);
    return new Blob([[head, ...rows].map((r) => `${r.map(csvCell).join(',')}\r\n`).join('')], { type: 'text/csv' });
  }

  function saveSettings(body: unknown): PaySettings {
    const next = { ...settings, ...(body as Partial<PaySettings>) };
    const { nightStart, nightEnd, ...numbers } = next;
    if (!TIME.test(nightStart) || !TIME.test(nightEnd)) throw invalid('Night times must be HH:mm.');
    if (!Object.values(numbers).every((n) => isWhole(n))) throw invalid('Use whole numbers from 0.');
    if (!isWhole(next.cutoffDay, 1) || next.cutoffDay > 27 || next.roundingStep < 1) throw invalid('Out of range.');
    return (settings = next);
  }

  function decideShort({ staffId, date, deduct }: ShortDecisionInput): void {
    if (!isWhole(deduct) || !DAY.test(date ?? '')) throw invalid('A date and an amount are required.');
    const found = staff().find((s) => s.id === staffId);
    if (!found) throw notFound();
    if (decisions.has(`${staffId} ${date}`)) throw new ApiError(409, 'ALREADY_DECIDED', 'Already decided.');
    const { from, to } = cutoffFor(date, settings.cutoffDay);
    const day = person(found, from, to).days.find((d) => d.date === date);
    if (!day?.flags.includes('SHORT_UNDECIDED')) throw invalid('Nothing to decide on that day.');
    if (deduct > (rateOn(staffId, date) ?? 0)) throw invalid('More than the daily rate.');
    decisions.set(`${staffId} ${date}`, deduct);
  }

  function decideRestDay({ staffId, date, pay }: RestDayDecisionInput): void {
    if (!isWhole(pay) || !DAY.test(date ?? '')) throw invalid('A date and an amount are required.');
    const found = staff().find((s) => s.id === staffId);
    if (!found) throw notFound();
    const { from, to } = cutoffFor(date, settings.cutoffDay);
    const day = person(found, from, to).days.find((d) => d.date === date);
    if (!day || !ownerDecidesRest(day)) throw invalid('Nothing to decide on that day.');
    const most = Math.round(((rateOn(staffId, date) ?? 0) * (100 + extraPercent(day))) / 100);
    if (pay > most) throw invalid('More than the daily rate and its percents.');
    restDecisions.set(`${staffId} ${date}`, { pay, workedMinutes: day.workedMinutes });
  }

  return {
    cutoffDay: () => settings.cutoffDay,
    rateOn,

    /** The caller has checked that this is the owner. */
    handle(method: HttpMethod, path: string, query: URLSearchParams, body: unknown): unknown {
      const rate = /^\/staff\/([^/]+)\/(rates?)$/.exec(path);
      if (rate) {
        const staffId = decodeURIComponent(rate[1]);
        if (!staff().some((s) => s.id === staffId)) throw notFound();
        const own = rates.get(staffId) ?? [];
        if (method === 'GET' && rate[2] === 'rates') return own;
        if (method === 'PUT' && rate[2] === 'rate') {
          const { dailyRate, effectiveFrom } = (body ?? {}) as DailyRate;
          if (!isWhole(dailyRate) || !DAY.test(effectiveFrom ?? '')) throw invalid('A rate and a date are required.');
          const saved = { dailyRate, effectiveFrom };
          rates.set(staffId, [...own.filter((r) => r.effectiveFrom !== effectiveFrom), saved]);
          return saved;
        }
      }
      const holiday = /^\/holidays\/([^/]+)$/.exec(path);
      if (holiday && method === 'DELETE') {
        const index = holidays.findIndex((h) => h.id === decodeURIComponent(holiday[1]));
        if (index < 0) throw notFound();
        holidays.splice(index, 1);
        return undefined;
      }
      switch (`${method} ${path}`) {
        case 'GET /pay-settings':
          return settings;
        case 'PUT /pay-settings':
          return saveSettings(body);
        case 'GET /holidays':
          return holidays.filter((h) => h.date.startsWith(`${query.get('year')}-`));
        case 'POST /holidays': {
          const { date, name, type } = (body ?? {}) as HolidayInput;
          if (!DAY.test(date ?? '') || !name?.trim() || !['regular', 'special'].includes(type)) {
            throw invalid('A date, name and type are required.');
          }
          const saved: Holiday = { id: `h-new-${nextId++}`, date, name, type };
          holidays.push(saved);
          return saved;
        }
        case 'GET /payroll':
          return report(query);
        case 'POST /payroll/short-decisions':
          return decideShort((body ?? {}) as ShortDecisionInput);
        case 'POST /payroll/rest-day-decisions':
          return decideRestDay((body ?? {}) as RestDayDecisionInput);
        case 'GET /payroll/export':
          return toCsv(report(query));
        default:
          throw notFound();
      }
    },
  };
}
