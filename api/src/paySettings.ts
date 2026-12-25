import type { PaySettings } from '@prisma/client';
import { z } from 'zod';
import { prisma } from './db';

export type PayRules = Omit<PaySettings, 'id' | 'savedAt'>;

const DEFAULTS: PayRules = {
  cutoffDay: 15,
  overtimeMinimum: 60,
  roundingStep: 30,
  nightStart: '22:00',
  nightEnd: '05:00',
  overtimePay: 5000,
  nightPayPerHour: 0,
  restDayPercent: 0,
  regularHolidayWorkedPercent: 0,
  regularHolidayOffPercent: 0,
  specialHolidayWorkedPercent: 0,
};

/** Centavos, at most a million pesos, so that a slip of the keyboard is refused. */
export const centavos = z.number().int().min(0).max(100_000_000);

const percent = z.number().int().min(0).max(1000);
const minutes = z.number().int().min(1).max(24 * 60);
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be a time like 22:00');

export const paySettingsSchema = z
  .object({
    cutoffDay: z.number().int().min(1).max(27), // so that February has a second cutoff too
    overtimeMinimum: minutes,
    roundingStep: minutes,
    nightStart: clockTime,
    nightEnd: clockTime,
    overtimePay: centavos,
    nightPayPerHour: centavos,
    restDayPercent: percent,
    regularHolidayWorkedPercent: percent,
    regularHolidayOffPercent: percent,
    specialHolidayWorkedPercent: percent,
  })
  .refine((b) => b.nightStart !== b.nightEnd, { path: ['nightEnd'], error: 'must differ from nightStart' });

export async function getPaySettings(): Promise<PayRules> {
  const saved = await prisma.paySettings.findFirst({ orderBy: { id: 'desc' } });
  if (!saved) return DEFAULTS;
  const { id: _id, savedAt: _savedAt, ...rules } = saved;
  return rules;
}
