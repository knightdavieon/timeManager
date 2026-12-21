import { describe, expect, it } from 'vitest';
import { formatManilaDate, formatManilaDateTime } from './time';

describe('Manila time formatting', () => {
  it('shifts UTC to Manila (UTC+8) across midnight', () => {
    // 2026-12-31 20:30 UTC is 2027-01-01 04:30 in Manila.
    const iso = '2026-12-31T20:30:00Z';
    expect(formatManilaDate(iso)).toMatch(/January 1, 2027/);
    expect(formatManilaDateTime(iso)).toMatch(/4:30/);
  });
});
