import { useEffect, useState } from 'react';
import { formatManilaClock, formatManilaDate } from '../time';

/** The time by the tablet's own clock, so it runs without a connection. */
export function KioskClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    // Set again at the start of every second, so it does not drift and skip one.
    const timer = setTimeout(() => setNow(new Date()), 1000 - (now.getTime() % 1000));
    return () => clearTimeout(timer);
  }, [now]);

  return (
    <div className="kiosk-clock" role="group" aria-label="Time in Manila">
      <p className="clock-time">{formatManilaClock(now)}</p>
      <p className="clock-date">{formatManilaDate(now)}</p>
    </div>
  );
}
