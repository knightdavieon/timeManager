import type { Api, Device, Payroll, PayrollDay } from '../../api';
import { cutoffFor, nextCutoff } from '../../cutoff';
import { addDays, manilaToUtc } from '../../time';

/*
 * When a total on the dashboard or on paper is not final yet, and why.
 * The server decides pay. Nothing here works out an amount.
 */

/** The shift, or without one the Manila day, has ended. */
export function dayEnded(d: Pick<PayrollDay, 'date' | 'shift'>, now: Date): boolean {
  return now.getTime() >= Date.parse(d.shift?.end ?? manilaToUtc(addDays(d.date, 1), '00:00'));
}

/** Worked and over, nothing to review, and still no amount. Usually nobody has set a daily rate. */
export const lacksAmount = (d: PayrollDay, now: Date) =>
  d.pay === null && d.flags.length === 0 && d.workedMinutes > 0 && dayEnded(d, now);

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Why the pay of these people in this report can still change. Empty when it is final. */
export function openReasons(report: Payroll, now: Date): string[] {
  const days = report.staff.flatMap((p) => p.days);
  const flagged = days.filter((d) => d.flags.length > 0).length;
  const noAmount = days.filter((d) => lacksAmount(d, now)).length;
  const ended = now.getTime() >= Date.parse(manilaToUtc(addDays(report.to, 1), '00:00'));
  const reasons: string[] = [];
  if (!ended) reasons.push('The cutoff has not ended.');
  if (flagged) reasons.push(`${plural(flagged, 'day')} still ${flagged === 1 ? 'needs' : 'need'} a check or a decision.`);
  if (noAmount) reasons.push(`${plural(noAmount, 'worked day')} ${noAmount === 1 ? 'has' : 'have'} no pay amount. Check the daily rates.`);
  if (report.unsyncedWarning) reasons.push('Some punches may still be on a tablet.');
  if (reasons.length === 0 && report.staff.some((p) => p.totals.pending || p.totals.pay === null)) {
    reasons.push('Some days are pending.');
  }
  return reasons;
}

/** The reports of every cutoff that touches these Manila days. The server reports one cutoff at a time. */
export async function payrollFor(api: Api, first: string, last: string): Promise<Payroll[]> {
  const { cutoffDay } = await api.getPaySettings();
  const cutoffs = [cutoffFor(first, cutoffDay)];
  while (cutoffs[cutoffs.length - 1].to < last) cutoffs.push(nextCutoff(cutoffs[cutoffs.length - 1], cutoffDay));
  return Promise.all(cutoffs.map((c) => api.payroll(c.from, c.to)));
}

/** A tablet in use may still hold punches from before `until`. */
export function mayHoldPunches(devices: Device[], until: Date): boolean {
  return devices.some(
    (d) => !d.revoked && ((d.pendingCount ?? 0) > 0 || !d.lastSyncAt || Date.parse(d.lastSyncAt) < until.getTime()),
  );
}
