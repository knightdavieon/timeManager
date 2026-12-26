import { useCallback, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Api, Correction, Device, Payroll, PayrollDay, PunchIssue, TimeEntry, TimesheetRow } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { Brand } from '../../branding/Logo';
import { DataTable } from '../../components/DataTable';
import { DateRangeInputs, rangeProblem, thisWeek, type DayRange } from '../../components/DateRange';
import { ErrorText } from '../../components/ErrorText';
import { Icon } from '../../components/Icon';
import { FLAG_TEXT } from '../../components/syncFlags';
import { cutoffFor, previousCutoff } from '../../cutoff';
import { useLoad } from '../../hooks';
import { formatPesos } from '../../money';
import {
  dayRange,
  daysInRange,
  formatDay,
  formatDayWithYear,
  formatManilaDateTime,
  formatManilaTime,
  formatMinutes,
  formatSpan,
  manilaDay,
  minutesInRange,
} from '../../time';
import { dayEnded, lacksAmount, mayHoldPunches, openReasons, payrollFor, plural } from './payStatus';
import { StaffFilter } from './StaffFilter';

/** Also stops a half-typed year from asking for hundreds of reports. */
const MAX_DAYS = 92;

interface Choice {
  range: DayRange;
  /** Empty for everyone. */
  staffId: string;
}

const inRange = (day: string, { first, last }: DayRange) => first <= day && day <= last;

/** Hours a person asked to have corrected, not decided yet. */
const openCorrections = (corrections: Correction[], staffId: string, range: DayRange) =>
  corrections.filter((c) => c.staffId === staffId && c.status === 'open' && inRange(c.date, range)).length;

const correctionReason = (n: number) => `${plural(n, 'correction request')} not decided yet.`;

/** One person's paper. Printing starts the next person on a new page. */
function Paper({ name, title, range, asOf, reasons, children }: {
  name: string;
  title: string;
  range: DayRange;
  asOf: Date;
  /** Why this is not final. */
  reasons: string[];
  children: ReactNode;
}) {
  return (
    <section className="paper" aria-label={name}>
      <div className="paper-head">
        <div>
          <h2>{name}</h2>
          <p>
            {title}, {formatDayWithYear(range.first)} to {formatDayWithYear(range.last)}
          </p>
          <p className="muted">As of {formatManilaDateTime(asOf)}. All times are Manila time.</p>
        </div>
        <Brand />
      </div>
      {reasons.length > 0 && (
        <div className="not-final">
          <strong>NOT FINAL</strong>
          <ul>
            {reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}
      {children}
    </section>
  );
}

/** The button and the papers, or why there are none. */
function Printout({ loading, error, onRetry, papers, skipped }: {
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  papers: ReactNode[] | null;
  /** People left out because they have nothing in these dates. */
  skipped: string[];
}) {
  const ready = !loading && !error && !!papers?.length;
  return (
    <>
      <div className="no-print">
        <div className="toolbar">
          <button type="button" className="primary" disabled={!ready} onClick={() => window.print()}>
            <Icon name="print" size={20} />
            Print or save as PDF
          </button>
          <span className="muted">To save a PDF, choose it as the printer in the next window.</span>
        </div>
        {loading && <p className="muted">Loading timesheets…</p>}
        <ErrorText>{error}</ErrorText>
        {error && (
          <button type="button" onClick={onRetry}>
            Try again
          </button>
        )}
        {ready && <h2>Preview</h2>}
        {!loading && !error && papers?.length === 0 && <p className="muted">Nothing to print for these dates.</p>}
        {!loading && !error && skipped.length > 0 && (
          <p className="muted">Nothing in these dates, so not printed: {skipped.join(', ')}.</p>
        )}
      </div>
      {ready && <div>{papers}</div>}
    </>
  );
}

/* Staff view: times and hours. It never loads a pay report, so no amount can end up in it. */

interface StaffData extends Choice {
  asOf: Date;
  rows: TimesheetRow[];
  issues: PunchIssue[];
  corrections: Correction[];
  devices: Device[];
}

async function loadStaffView(api: Api, { range, staffId }: Choice): Promise<StaffData> {
  const [rows, issues, corrections, devices] = await Promise.all([
    api.timesheet({ ...dayRange(range.first, range.last), staffId }),
    api.listPunchIssues(),
    api.listCorrections(),
    api.listDevices(),
  ]);
  return { range, staffId, asOf: new Date(), rows, issues, corrections, devices };
}

function staffReasons(row: TimesheetRow, { range, asOf, issues, corrections, devices }: StaffData): string[] {
  const end = new Date(dayRange(range.first, range.last).to);
  const open = row.entries.filter((e) => !e.clockOut).length;
  const closed = row.entries.filter((e) => e.autoClosed).length;
  const held = issues.filter(
    (i) => i.staffId === row.staffId && i.status === 'open' && inRange(manilaDay(i.punchedAt), range),
  ).length;
  const asked = openCorrections(corrections, row.staffId, range);
  const reasons: string[] = [];
  if (asOf < end) reasons.push('These dates have not ended.');
  if (open) reasons.push(`${plural(open, 'record')} without a clock-out, not counted in the total.`);
  if (closed) reasons.push(`${plural(closed, 'record')} closed automatically. The finish time must be checked.`);
  if (held) reasons.push(`${plural(held, 'punch', 'punches')} waiting for a check, not counted.`);
  if (asked) reasons.push(correctionReason(asked));
  // Until the dates end, only punches known to be waiting count. After that, every tablet must have synced.
  if (mayHoldPunches(devices, asOf < end ? new Date(0) : end)) reasons.push('Some punches may still be on a tablet.');
  return reasons;
}

function StaffRow({ entry: e, bounds }: { entry: TimeEntry; bounds: { from: string; to: string } }) {
  return (
    <tr role="row">
      <td role="cell">{formatManilaDateTime(e.clockIn)}</td>
      <td role="cell">
        {e.clockOut ? formatManilaDateTime(e.clockOut) : <span className="unsettled">Not clocked out yet</span>}
        {e.autoClosed && <span className="unsettled">Closed automatically, not final</span>}
      </td>
      <td role="cell">
        {e.clockOut ? (
          formatMinutes(minutesInRange(e.clockIn, e.clockOut, bounds))
        ) : (
          <span className="unsettled">Not final</span>
        )}
      </td>
    </tr>
  );
}

function StaffPaper({ row, data }: { row: TimesheetRow; data: StaffData }) {
  const reasons = staffReasons(row, data);
  const entries = [...row.entries].sort((a, b) => Date.parse(a.clockIn) - Date.parse(b.clockIn));
  return (
    <Paper name={row.name} title="Timesheet" range={data.range} asOf={data.asOf} reasons={reasons}>
      {entries.length === 0 ? (
        <p>No time recorded in these dates.</p>
      ) : (
        <DataTable label={`Times for ${row.name}`} heads={['Clock in', 'Clock out', 'Hours']}>
          {entries.map((e) => (
            <StaffRow key={e.id} entry={e} bounds={dayRange(data.range.first, data.range.last)} />
          ))}
        </DataTable>
      )}
      <p className="paper-total">
        Total hours{reasons.length > 0 && ' so far, not final'}: {formatMinutes(row.totalMinutes)}
      </p>
      <p className="muted">
        Only time inside these dates is counted. Seconds are added up in the total, so it can be a few minutes more than
        the rows.
      </p>
    </Paper>
  );
}

function StaffView({ range, staffId }: Choice) {
  const { api } = useAuth();
  const { data, error, loading, reload } = useLoad(
    useCallback(() => loadStaffView(api, { range, staffId }), [api, range, staffId]),
  );
  // Everyone is a stack of papers, so leave out the empty ones. One chosen person is always printed.
  const empty = (row: TimesheetRow) =>
    !data?.staffId && row.entries.length === 0 && !hasWaiting(row.staffId, data!);
  return (
    <Printout
      loading={loading}
      error={error}
      onRetry={() => void reload()}
      papers={data && data.rows.filter((r) => !empty(r)).map((r) => <StaffPaper key={r.staffId} row={r} data={data} />)}
      skipped={data ? data.rows.filter(empty).map((r) => r.name) : []}
    />
  );
}

const hasWaiting = (staffId: string, { issues, corrections, range }: StaffData) =>
  openCorrections(corrections, staffId, range) > 0 ||
  issues.some((i) => i.staffId === staffId && i.status === 'open' && inRange(manilaDay(i.punchedAt), range));

/* Full details: the pay report, day by day. */

interface FullData extends Choice {
  asOf: Date;
  reports: Payroll[];
  corrections: Correction[];
}

async function loadFull(api: Api, { range, staffId }: Choice): Promise<FullData> {
  const [reports, corrections] = await Promise.all([payrollFor(api, range.first, range.last), api.listCorrections()]);
  return { range, staffId, asOf: new Date(), reports, corrections };
}

interface FullPerson {
  staffId: string;
  name: string;
  days: PayrollDay[];
  reasons: string[];
}

/** The server also lists days with nothing on them. */
const hasContent = (d: PayrollDay) =>
  !!d.shift || d.entries.length > 0 || d.leave || !!d.holiday || d.flags.length > 0 || !!d.pay;

function fullPeople({ range, staffId, asOf, reports, corrections }: FullData): FullPerson[] {
  const names = new Map(reports.flatMap((r) => r.staff.map((p) => [p.staffId, p.name])));
  return [...names]
    .filter(([id]) => !staffId || id === staffId)
    .map(([id, name]) => {
      const own = reports.map((r) => ({ ...r, staff: r.staff.filter((p) => p.staffId === id) }));
      const asked = openCorrections(corrections, id, range);
      // Over whole cutoffs: overtime on a day outside these dates can still fill short time inside them.
      const reasons = own.flatMap((r) =>
        openReasons(r, asOf).map((text) =>
          reports.length > 1 ? `${formatDay(r.from)} to ${formatDay(r.to)}: ${text}` : text,
        ),
      );
      return {
        staffId: id,
        name,
        days: own.flatMap((r) => r.staff.flatMap((p) => p.days)).filter((d) => inRange(d.date, range) && hasContent(d)),
        reasons: asked ? [...reasons, correctionReason(asked)] : reasons,
      };
    });
}

const PENDING_TEXT: Record<string, string> = {
  NEEDS_CHECKING: 'needs checking',
  SHORT_UNDECIDED: 'short time not decided',
  REST_DAY_UNDECIDED: 'rest day pay not decided',
};

function PayCell({ day: d, asOf }: { day: PayrollDay; asOf: Date }) {
  if (d.flags.length > 0) {
    return <span className="unsettled">Pending: {d.flags.map((f) => PENDING_TEXT[f] ?? 'needs checking').join(', ')}</span>;
  }
  if (d.pay === null) {
    return <span className="unsettled">{lacksAmount(d, asOf) ? 'Not final: no daily rate' : 'Not final'}</span>;
  }
  return (
    <>
      {formatPesos(d.pay)}
      {d.leave && <span className="entry-note">Approved leave, unpaid</span>}
    </>
  );
}

function RecordedTimes({ entry: e }: { entry: TimeEntry }) {
  const marks = [
    e.autoClosed && 'Closed automatically',
    e.lateMinutes != null && `Late by ${plural(e.lateMinutes, 'minute')}`,
    ...(e.flags ?? []).map((f) => FLAG_TEXT[f] ?? f),
  ].filter(Boolean);
  return (
    <span className="entry-note">
      {e.clockOut ? formatSpan(e.clockIn, e.clockOut) : `${formatManilaTime(e.clockIn)}, not clocked out yet`}
      {marks.length > 0 && <span className="unsettled">{marks.join('. ')}</span>}
    </span>
  );
}

function FullRow({ day: d, asOf }: { day: PayrollDay; asOf: Date }) {
  const open = d.flags.includes('NEEDS_CHECKING') || !dayEnded(d, asOf);
  const minutes = (n: number) => (
    <td role="cell">
      {formatMinutes(n)}
      {open && <span className="unsettled">Not final</span>}
    </td>
  );
  return (
    <tr role="row">
      <td role="cell">
        {formatDay(d.date)}
        {d.holiday && <span className="entry-note">{d.holiday.name ?? 'Holiday'}</span>}
      </td>
      <td role="cell">{d.shift ? formatSpan(d.shift.start, d.shift.end) : 'Rest day'}</td>
      <td role="cell">
        {d.entries.length === 0 && 'No record'}
        {d.entries.map((e) => (
          <RecordedTimes key={e.id} entry={e} />
        ))}
      </td>
      {minutes(d.workedMinutes)}
      {minutes(d.shortMinutes)}
      {minutes(d.offsetMinutes)}
      {minutes(d.overtimeMinutes)}
      <td role="cell">
        <PayCell day={d} asOf={asOf} />
      </td>
    </tr>
  );
}

const FULL_HEADS = ['Date', 'Shift', 'Recorded', 'Worked', 'Short', 'Offset', 'Overtime', 'Pay'];

function FullPaper({ person, data }: { person: FullPerson; data: FullData }) {
  const { name, days, reasons } = person;
  const sum = (value: (d: PayrollDay) => number) => days.reduce((n, d) => n + value(d), 0);
  const notFinal = reasons.length > 0;
  return (
    <Paper name={name} title="Timesheet, full details" range={data.range} asOf={data.asOf} reasons={reasons}>
      {days.length === 0 ? (
        <p>Nothing recorded or scheduled in these dates.</p>
      ) : (
        <DataTable label={`Days for ${name}`} heads={FULL_HEADS}>
          {days.map((d) => (
            <FullRow key={d.date} day={d} asOf={data.asOf} />
          ))}
        </DataTable>
      )}
      <p className="paper-total">
        Worked {formatMinutes(sum((d) => d.workedMinutes))}, short {formatMinutes(sum((d) => d.shortMinutes))}, offset{' '}
        {formatMinutes(sum((d) => d.offsetMinutes))}, overtime {formatMinutes(sum((d) => d.overtimeMinutes))}
        {notFinal && ' (not final)'}
      </p>
      <p className="paper-total">
        {notFinal ? 'Pay so far, not final' : 'Total pay'}: {formatPesos(sum((d) => d.pay ?? 0))}
      </p>
      <p className="muted">
        Worked hours follow the pay rules: early arrival does not count, and a night shift belongs to the day it starts.
        They can differ from the recorded times.
      </p>
    </Paper>
  );
}

function FullView({ range, staffId }: Choice) {
  const { api } = useAuth();
  const { data, error, loading, reload } = useLoad(
    useCallback(() => loadFull(api, { range, staffId }), [api, range, staffId]),
  );
  const people = data ? fullPeople(data) : [];
  const empty = (p: FullPerson) => !data?.staffId && p.days.length === 0;
  return (
    <Printout
      loading={loading}
      error={error}
      onRetry={() => void reload()}
      papers={data && people.filter((p) => !empty(p)).map((p) => <FullPaper key={p.staffId} person={p} data={data} />)}
      skipped={people.filter(empty).map((p) => p.name)}
    />
  );
}

type View = 'staff' | 'full';
const VIEWS: { view: View; label: string; about: string }[] = [
  { view: 'staff', label: 'Staff view', about: 'Times and hours only. Safe to hand to staff.' },
  { view: 'full', label: 'Full details', about: 'Times, flags, short time, offset, overtime and pay. For the owner.' },
];

export function PrintTimesheetsPage() {
  const { api } = useAuth();
  const [range, setRange] = useState(thisWeek);
  const [staffId, setStaffId] = useState('');
  // The one without money, so that is what a hurried owner prints.
  const [view, setView] = useState<View>('staff');
  const staff = useLoad(api.listStaff);
  const settings = useLoad(api.getPaySettings);

  const tooLong = !rangeProblem(range) && daysInRange(range.first, range.last) > MAX_DAYS;
  const problem = rangeProblem(range) ?? (tooLong ? `Choose at most ${MAX_DAYS} days.` : null);

  function pickCutoff(previous: boolean) {
    const cutoffDay = settings.data!.cutoffDay;
    const current = cutoffFor(manilaDay(new Date()), cutoffDay);
    const { from, to } = previous ? previousCutoff(current, cutoffDay) : current;
    setRange({ first: from, last: to });
  }

  const Chosen = view === 'staff' ? StaffView : FullView;
  return (
    <>
      <div className="no-print">
        <Link className="textlink" to="/owner/timesheet">
          Back to the timesheet
        </Link>
        <h1>Print timesheets</h1>
        <div className="card">
          <fieldset className="weekdays">
            <legend>What to print</legend>
            {VIEWS.map((v) => (
              <label key={v.view}>
                <input type="radio" name="view" checked={view === v.view} onChange={() => setView(v.view)} />
                <span>
                  {v.label}
                  <span className="entry-note muted">{v.about}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="toolbar" role="group" aria-label="Period">
            <button type="button" disabled={!settings.data} onClick={() => pickCutoff(false)}>
              This cutoff
            </button>
            <button type="button" disabled={!settings.data} onClick={() => pickCutoff(true)}>
              Previous cutoff
            </button>
          </div>
          <div className="fields">
            <DateRangeInputs value={range} onChange={setRange} />
            <StaffFilter staff={staff.data} value={staffId} onChange={setStaffId} />
          </div>
          <ErrorText>{problem ?? staff.error}</ErrorText>
        </div>
      </div>
      {!problem && <Chosen range={range} staffId={staffId} />}
    </>
  );
}
