import { describe, expect, it } from 'vitest';
import {
  crossesMidnight,
  dayRange,
  formatManilaDate,
  formatManilaDateTime,
  formatMinutes,
  formatSpan,
  manilaDay,
  manilaTimeInput,
  manilaToUtc,
  minutesInRange,
  weekStart,
} from './time';

describe('Manila time formatting', () => {
  it('shifts UTC to Manila (UTC+8) across midnight', () => {
    // 2026-12-31 20:30 UTC is 2027-01-01 04:30 in Manila.
    const iso = '2026-12-31T20:30:00Z';
    expect(formatManilaDate(iso)).toMatch(/January 1, 2027/);
    expect(formatManilaDateTime(iso)).toMatch(/4:30/);
  });
});

describe('Manila calendar days', () => {
  it('converts between UTC and Manila form inputs', () => {
    expect(manilaToUtc('2027-01-01', '04:30')).toBe('2026-12-31T20:30:00.000Z');
    expect(manilaDay('2026-12-31T20:30:00Z')).toBe('2027-01-01');
    expect(manilaTimeInput('2026-12-31T20:30:00Z')).toBe('04:30');
  });

  it('starts weeks on Monday', () => {
    expect(weekStart('2026-12-21')).toBe('2026-12-21');
    expect(weekStart('2026-12-27')).toBe('2026-12-21');
    expect(weekStart('2027-01-01')).toBe('2026-12-28');
  });

  it('covers whole Manila days', () => {
    expect(dayRange('2026-12-21', '2026-12-21')).toEqual({
      from: '2026-12-20T16:00:00.000Z',
      to: '2026-12-21T16:00:00.000Z',
    });
  });

  it('names the end day only for overnight spans', () => {
    expect(formatSpan('2026-12-21T01:00:00Z', '2026-12-21T09:00:00Z')).not.toContain('Dec');
    expect(formatSpan('2026-12-21T14:00:00Z', '2026-12-21T18:00:00Z')).toMatch(/Tue, Dec 22/);
  });

  it('knows when time runs past midnight, but not when it ends at midnight', () => {
    expect(crossesMidnight('2026-12-21T14:00:00Z', '2026-12-21T18:00:00Z')).toBe(true);
    expect(crossesMidnight('2026-12-21T08:00:00Z', '2026-12-21T16:00:00Z')).toBe(false);
  });

  it('counts only the minutes inside the range', () => {
    const shift = ['2026-12-21T14:00:00Z', '2026-12-21T18:00:00Z'] as const; // 10 PM to 2 AM
    expect(minutesInRange(...shift, dayRange('2026-12-21', '2026-12-21'))).toBe(120);
    expect(minutesInRange(...shift, dayRange('2026-12-21', '2026-12-22'))).toBe(240);
    expect(minutesInRange(...shift, dayRange('2026-12-25', '2026-12-25'))).toBe(0);
  });

  it('formats minutes', () => {
    expect(formatMinutes(487)).toBe('8h 7m');
  });
});
