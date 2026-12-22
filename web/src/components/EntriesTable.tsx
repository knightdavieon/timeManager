import type { TimeEntry } from '../api';
import { formatManilaDateTime, formatMinutes, minutesBetween } from '../time';

export function EntriesTable({ entries, label }: { entries: TimeEntry[]; label: string }) {
  const sorted = [...entries].sort((a, b) => Date.parse(a.clockIn) - Date.parse(b.clockIn));
  return (
    <table aria-label={label}>
      <thead>
        <tr>
          <th>Clock in</th>
          <th>Clock out</th>
          <th>Time worked</th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((e) => (
          <tr key={e.id}>
            <td>{formatManilaDateTime(e.clockIn)}</td>
            <td>{e.clockOut ? formatManilaDateTime(e.clockOut) : <span className="badge open">Not clocked out yet</span>}</td>
            <td>{e.clockOut ? formatMinutes(minutesBetween(e.clockIn, e.clockOut)) : '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
