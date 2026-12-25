import { afterEach, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { KioskClock } from './KioskClock';

afterEach(() => {
  vi.useRealTimers();
});

it('runs on the tablet clock and shows Manila time and date, also past midnight', () => {
  vi.useFakeTimers({ now: new Date('2026-12-31T15:59:58.400Z') });
  render(<KioskClock />);
  const clock = screen.getByRole('group', { name: 'Time in Manila' });
  expect(clock).toHaveTextContent(/11:59:58.*PM.*Thursday.*December 31, 2026/);
  act(() => vi.advanceTimersByTime(600));
  expect(clock).toHaveTextContent(/11:59:59.*PM/);
  act(() => vi.advanceTimersByTime(1000));
  expect(clock).toHaveTextContent(/12:00:00.*AM.*Friday.*January 1, 2027/);
  // The tablet slept or its clock was set: the next tick shows the right time.
  vi.setSystemTime(new Date('2027-01-01T01:30:00.000Z'));
  act(() => vi.advanceTimersByTime(1000));
  expect(clock).toHaveTextContent(/9:30:01.*AM/);
});
