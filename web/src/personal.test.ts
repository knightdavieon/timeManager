import { describe, expect, it } from 'vitest';
import { isPhone, personalProblem } from './personal';

describe('phone rule, the same as on the server', () => {
  it.each(['5550000', '0917 555 0000', '+63 2 555 000', '-555-00-00-', '12345678901234567890'])('accepts "%s"', (text) => {
    expect(isPhone(text)).toBe(true);
  });

  it.each([
    ['empty', ''],
    ['6 digits', '123456'],
    ['6 digits filled up with other characters', '+12 34-56   '],
    ['no digits', '+ - + - +'],
    ['letters', '0917 555 000a'],
    ['other characters', '(02) 555 0000'],
    ['21 digits', '123456789012345678901'],
    ['21 characters with few digits', '0917   555   0000    '],
  ])('refuses %s', (_why, text) => {
    expect(isPhone(text)).toBe(false);
  });

  it('says what to do, for both phone fields', () => {
    for (const key of ['phone', 'emergencyPhone'] as const) {
      expect(personalProblem(key, '1 2 3 4')).toMatch(/at least 7 digits/);
      expect(personalProblem(key, '0917 555 0000')).toBeNull();
    }
  });
});
