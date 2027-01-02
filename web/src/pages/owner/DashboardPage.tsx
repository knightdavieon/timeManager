import { useCallback, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Api } from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { ErrorText } from '../../components/ErrorText';
import { useLoad } from '../../hooks';
import { formatPesos } from '../../money';
import {
  addDays,
  dayRange,
  formatDay,
  formatDayWithYear,
  formatManilaDateTime,
  formatManilaTime,
  formatMinutes,
  formatSpan,
  manilaDay,
  weekStart,
} from '../../time';
import { tabletProblem, todayStatus, weekHours, type ChartDay } from './dashboardData';
import { openReasons, payrollFor, plural } from './payStatus';

/** Loads one thing by itself. Its error stays with it, and it never shows a number it does not have. */
function Loaded<T>({ what, load, children }: {
  what: string;
  /** Must not change between renders. */
  load: (api: Api) => Promise<T>;
  children: (data: T) => ReactNode;
}) {
  const { api } = useAuth();
  const { data, error, loading, reload } = useLoad(useCallback(() => load(api), [api, load]));
  if (data !== null) return children(data);
  if (loading) return <p className="muted">Loading {what}…</p>;
  return (
    <>
      <ErrorText>{error}</ErrorText>
      <button type="button" aria-label={`Try again: ${what}`} onClick={() => void reload()}>
        Try again
      </button>
    </>
  );
}

function Widget({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card" aria-label={title}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

const sheetFor = (api: Api, day: string) => api.timesheet(dayRange(day, day));

function ClockedIn({ now }: { now: Date }) {
  const load = useCallback((api: Api) => sheetFor(api, manilaDay(now)), [now]);
  return (
    <Widget title="Clocked in now">
      <Loaded what="who is clocked in" load={load}>
        {(rows) => {
          const open = rows.flatMap((r) => r.entries.filter((e) => !e.clockOut).map((e) => ({ ...e, name: r.name })));
          if (open.length === 0) return <p className="muted">Nobody is clocked in.</p>;
          return (
            <ul className="people">
              {open.map((e) => (
                <li key={e.id}>
                  <strong>{e.name}</strong>
                  <span className="muted">since {formatManilaDateTime(e.clockIn)}</span>
                </li>
              ))}
            </ul>
          );
        }}
      </Loaded>
    </Widget>
  );
}

function LateAndMissing({ now }: { now: Date }) {
  const load = useCallback(
    async (api: Api) => {
      const day = manilaDay(now);
      const [rows, shifts, staff, leave] = await Promise.all([
        sheetFor(api, day),
        api.listShifts(dayRange(day, day)),
        api.listStaff(),
        api.listLeave(),
      ]);
      return todayStatus({ rows, shifts, staff, leave }, now);
    },
    [now],
  );
  return (
    <Widget title="Late or not in today">
      <Loaded what="today’s shifts" load={load}>
        {({ late, notIn, later }) => (
          <>
            {late.length + notIn.length === 0 && <p>Nobody is late or missing.</p>}
            {notIn.length > 0 && (
              <>
                <h3>Not in yet</h3>
                <ul className="people">
                  {notIn.map(({ shift, name, ended }) => (
                    <li key={shift.id}>
                      <strong>{name}</strong>
                      <span className="muted">
                        Shift {formatSpan(shift.start, shift.end)}
                        {ended && ', ended with no clock-in'}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {late.length > 0 && (
              <>
                <h3>Late</h3>
                <ul className="people">
                  {late.map((l) => (
                    <li key={l.id}>
                      <strong>{l.name}</strong>
                      <span className="muted">
                        {plural(l.minutes, 'minute')} late, in at {formatManilaTime(l.clockIn)}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {later > 0 && <p className="muted">{plural(later, 'shift')} still to start today.</p>}
            <p className="muted">Punches still on a tablet or waiting in Punch issues are not counted here.</p>
          </>
        )}
      </Loaded>
    </Widget>
  );
}

function OpenCount({ label, to, load }: {
  label: string;
  to: string;
  load: (api: Api) => Promise<{ status: string }[]>;
}) {
  return (
    <Loaded what={label.toLowerCase()} load={load}>
      {(items) => (
        <Link className="btn count" to={to}>
          <span>{label}</span> <strong>{items.filter((i) => i.status === 'open').length}</strong>
        </Link>
      )}
    </Loaded>
  );
}

const loadIssues = (api: Api) => api.listPunchIssues();
const loadCorrections = (api: Api) => api.listCorrections();
const loadLeave = (api: Api) => api.listLeave();
/** The server lists only those still waiting. */
const loadApplications = async (api: Api) => (await api.listApplications()).map(() => ({ status: 'open' }));

function ThisCutoff({ now }: { now: Date }) {
  const load = useCallback(
    async (api: Api) => {
      const today = manilaDay(now);
      const [report] = await payrollFor(api, today, today);
      return report;
    },
    [now],
  );
  return (
    <Widget title="This cutoff">
      <Loaded what="this cutoff" load={load}>
        {(report) => {
          const totals = report.staff.map((p) => p.totals);
          const sum = (minutes: (t: (typeof totals)[number]) => number) => totals.reduce((n, t) => n + minutes(t), 0);
          const reasons = openReasons(report, now);
          // A missing amount is not zero, so without it there is no total.
          const payKnown = totals.every((t) => t.pay !== null);
          return (
            <>
              <p className="muted">
                {formatDayWithYear(report.from)} to {formatDayWithYear(report.to)}, everyone together
              </p>
              <dl className="figures">
                <div>
                  <dt>Hours worked</dt>
                  <dd className="pay">{formatMinutes(sum((t) => t.workedMinutes))}</dd>
                </div>
                <div>
                  <dt>Overtime</dt>
                  <dd className="pay">{formatMinutes(sum((t) => t.overtimeMinutes))}</dd>
                </div>
                <div>
                  <dt>Estimated pay (labor cost){reasons.length > 0 && ', so far'}</dt>
                  <dd className="pay">{payKnown ? formatPesos(sum((t) => t.pay ?? 0)) : 'Not known yet'}</dd>
                </div>
              </dl>
              {reasons.length > 0 && (
                <p className="notice">
                  <strong>These totals are not final.</strong> {reasons.join(' ')} Days without an amount are not in the
                  pay yet.
                </p>
              )}
              <Link className="textlink" to="/owner/payroll">
                Open payroll
              </Link>
            </>
          );
        }}
      </Loaded>
    </Widget>
  );
}

const loadDevices = (api: Api) => api.listDevices();

function Tablets({ now }: { now: Date }) {
  return (
    <Widget title="Tablets">
      <Loaded what="tablets" load={loadDevices}>
        {(devices) => {
          const used = devices.filter((d) => !d.revoked);
          return (
            <>
              {used.length === 0 && <p className="notice">No tablet is paired, so nobody can clock in.</p>}
              {used.map((d) => {
                const problem = tabletProblem(d, now);
                return problem ? (
                  <p key={d.id} className="notice">
                    <strong>{problem}</strong> Connect it to the internet. Hours and pay may be missing punches.
                  </p>
                ) : (
                  <p key={d.id}>
                    <strong>{d.name}</strong> last synced {formatManilaDateTime(d.lastSyncAt!)}
                    {d.pendingCount === 0 && ', nothing unsynced then'}.
                  </p>
                );
              })}
              <Link className="textlink" to="/owner/devices">
                Open devices
              </Link>
            </>
          );
        }}
      </Loaded>
    </Widget>
  );
}

function HoursChart({ days, today }: { days: ChartDay[]; today: string }) {
  const most = Math.max(1, ...days.map((d) => d.minutes ?? 0));
  return (
    <ol className="chart" aria-label="Hours worked each day">
      {days.map(({ day, minutes }) => {
        const [weekday, date] = formatDay(day).split(', ');
        return (
          <li key={day} className={day === today ? 'today' : undefined}>
            <span className="chart-value">{minutes === null ? '—' : formatMinutes(minutes)}</span>
            <span className="chart-track" aria-hidden="true">
              {!!minutes && <span className="chart-bar" style={{ height: `${(minutes / most) * 100}%` }} />}
            </span>
            <span className="chart-day">
              {weekday}
              <br />
              {date}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function WeekChart({ now }: { now: Date }) {
  const today = manilaDay(now);
  const monday = weekStart(today);
  const load = useCallback((api: Api) => api.timesheet(dayRange(monday, addDays(monday, 6))), [monday]);
  return (
    <Widget title="Hours this week">
      <Loaded what="hours this week" load={load}>
        {(rows) => {
          const entries = rows.flatMap((r) => r.entries);
          const open = entries.filter((e) => !e.clockOut).length;
          const closed = entries.filter((e) => e.autoClosed).length;
          return (
            <>
              <p className="muted">
                Recorded hours of everyone together, by Manila day. {formatMinutes(rows.reduce((n, r) => n + r.totalMinutes, 0))} so
                far.
              </p>
              <HoursChart days={weekHours(rows, monday, now)} today={today} />
              {open > 0 && <p className="muted">Not final: {plural(open, 'record')} without a clock-out, not counted yet.</p>}
              {closed > 0 && (
                <p className="muted">
                  Not final: {plural(closed, 'record')} closed automatically. The real finish time may be different.
                </p>
              )}
            </>
          );
        }}
      </Loaded>
    </Widget>
  );
}

export function DashboardPage() {
  const [now, setNow] = useState(() => new Date());
  return (
    <>
      <div className="section-head">
        <h1>Dashboard</h1>
        <div className="toolbar">
          <span className="muted">As of {formatManilaDateTime(now)}</span>
          <button type="button" onClick={() => setNow(new Date())}>
            Refresh
          </button>
        </div>
      </div>
      {/* A new key loads every widget again, so no old number stays beside a new one. */}
      <div className="widgets" key={now.getTime()}>
        <ClockedIn now={now} />
        <LateAndMissing now={now} />
        <Widget title="Waiting for you">
          <OpenCount label="Punch issues" to="/owner/punch-issues" load={loadIssues} />
          <OpenCount label="Corrections" to="/owner/requests" load={loadCorrections} />
          <OpenCount label="Leave requests" to="/owner/requests" load={loadLeave} />
          <OpenCount label="New employees" to="/owner/new-employees" load={loadApplications} />
        </Widget>
        <Tablets now={now} />
        <ThisCutoff now={now} />
        <WeekChart now={now} />
      </div>
    </>
  );
}
