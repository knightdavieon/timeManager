import type { TimeEntry } from '../api';
import { crossesMidnight, formatManilaDateTime, formatMinutes, manilaTimeInput, minutesBetween } from '../time';
import { FLAG_TEXT } from './syncFlags';

/** The contract closes entries either at Manila midnight or at the end of a scheduled overnight shift. */
function autoClosedLabel(clockOut: string | null): string {
  const atMidnight = clockOut !== null && manilaTimeInput(clockOut) === '00:00';
  return `Automatically closed at ${atMidnight ? 'midnight' : 'scheduled shift end'} — review needed`;
}

function Received({ at }: { at: string | null }) {
  return at ? <span className="entry-note muted">Received {formatManilaDateTime(at)}</span> : null;
}

interface Props {
  entries: TimeEntry[];
  label: string;
  /** For the owner: lateness, sync marks, and when the server got each punch. */
  showChecks?: boolean;
}

export function EntriesTable({ entries, label, showChecks = false }: Props) {
  const sorted = [...entries].sort((a, b) => Date.parse(a.clockIn) - Date.parse(b.clockIn));
  return (
    <table aria-label={label}>
      <thead>
        <tr>
          <th>Clock in</th>
          <th>Clock out</th>
          <th>Full entry length</th>
          {showChecks && <th>Checks</th>}
        </tr>
      </thead>
      <tbody>
        {sorted.map((e) => (
          <tr key={e.id}>
            <td>
              {formatManilaDateTime(e.clockIn)}
              {showChecks && <Received at={e.clockInReceivedAt} />}
            </td>
            <td>
              {e.clockOut ? formatManilaDateTime(e.clockOut) : <span className="badge open">Not clocked out yet</span>}
              {showChecks && <Received at={e.clockOutReceivedAt} />}
              {e.clockOut && crossesMidnight(e.clockIn, e.clockOut) && (
                <span className="entry-note muted">Continued past midnight</span>
              )}
              {e.autoClosed && (
                <span className="entry-note">
                  <span className="badge open">{autoClosedLabel(e.clockOut)}</span>
                </span>
              )}
            </td>
            <td>{e.clockOut ? formatMinutes(minutesBetween(e.clockIn, e.clockOut)) : '—'}</td>
            {showChecks && (
              <td>
                {e.lateMinutes != null && (
                  <span className="entry-note">
                    <span className="badge open">Late by {e.lateMinutes} minutes</span>
                  </span>
                )}
                {e.flags?.map((f) => (
                  <span key={f} className="entry-note">
                    <span className="badge open">{FLAG_TEXT[f] ?? f}</span>
                  </span>
                ))}
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
