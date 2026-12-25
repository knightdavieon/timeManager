import { describe, expect, it } from 'vitest';
import { cutoffFor, nextCutoff, previousCutoff } from './cutoff';
import { formatPesos, parsePesos, pesosInput } from './money';

describe('money', () => {
  it('shows centavos as pesos', () => {
    expect(formatPesos(123450)).toBe('₱1,234.50');
    expect(formatPesos(0)).toBe('₱0.00');
  });

  it.each([
    ['650', 65000],
    ['650.5', 65050],
    ['1,250.05', 125005],
    ['₱ 19.99', 1999],
    ['0', 0],
  ])('reads %s as centavos', (text, centavos) => expect(parsePesos(text)).toBe(centavos));

  it.each(['', '1,50', '-5', '1.234', '1e3', 'abc', '12345678', '.5'])('refuses "%s"', (text) =>
    expect(parsePesos(text)).toBeNull(),
  );

  it('fills a text box with what it can read back', () => {
    for (const c of [0, 5, 5000, 65050]) expect(parsePesos(pesosInput(c))).toBe(c);
  });
});

describe('cutoffs', () => {
  it.each([
    ['2026-12-15', 15, '2026-12-01', '2026-12-15'],
    ['2026-12-16', 15, '2026-12-16', '2026-12-31'],
    ['2028-02-29', 15, '2028-02-16', '2028-02-29'],
    ['2026-02-28', 27, '2026-02-28', '2026-02-28'],
    ['2026-04-05', 5, '2026-04-01', '2026-04-05'],
  ])('%s with cutoff day %i', (day, cutoffDay, from, to) => expect(cutoffFor(day, cutoffDay)).toEqual({ from, to }));

  it('steps over a year end both ways', () => {
    const january = { from: '2027-01-01', to: '2027-01-15' };
    const december = { from: '2026-12-16', to: '2026-12-31' };
    expect(previousCutoff(january, 15)).toEqual(december);
    expect(nextCutoff(december, 15)).toEqual(january);
  });
});
