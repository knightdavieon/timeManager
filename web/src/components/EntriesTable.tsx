import type { TimeEntry } from '../api';
import { crossesMidnight, formatManilaDateTime, formatMinutes, manilaTimeInput, minutesBetween } from '../time';

/** The contract closes entries either at Manila midnight or at the end of a scheduled overnight shift. */
function autoClosedLabel(clockOut: string | null): string {
  const atMidnight = clockOut !== null && manilaTimeInput(clockOut) === '00:00';
  return `Automatically closed at ${atMidnight ? 'midnight' : 'scheduled shift end'} — review needed`;
}

export function EntriesTable({ entries, label }: { entries: TimeEntry[]; label: string }) {
  const sorted = [...entries].sort((a, b) => Date.parse(a.clockIn) - Date.parse(b.clockIn));
  return (
    <table aria-label={label}>
      <thead>
        <tr>
          <th>Clock in</th>
          <th>Clock out</th>
          <th>Full entry length</th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((e) => (
          <tr key={e.id}>
            <td>{formatManilaDateTime(e.clockIn)}</td>
            <td>
              {e.clockOut ? formatManilaDateTime(e.clockOut) : <span className="badge open">Not clocked out yet</span>}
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
          </tr>
        ))}
      </tbody>
    </table>
  );
}
