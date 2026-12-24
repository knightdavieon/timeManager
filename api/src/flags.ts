export type Flag = 'SYNC_GAP' | 'CLOCK_WRONG';

const SYNC_GAP_MS = 60 * 60 * 1000;
/** A tablet clock may be this far off before it counts as wrong. */
export const CLOCK_TOLERANCE_MS = 5 * 60 * 1000;

export function flagsFor(punchedAt: Date, sentAt: Date, receivedAt: Date): Flag[] {
  const flags: Flag[] = [];
  if (receivedAt.getTime() - punchedAt.getTime() > SYNC_GAP_MS) flags.push('SYNC_GAP');
  if (Math.abs(sentAt.getTime() - receivedAt.getTime()) > CLOCK_TOLERANCE_MS) flags.push('CLOCK_WRONG');
  return flags;
}

// SQLite has no list type, so flags are stored comma-separated.
export const parseFlags = (stored: string) => (stored ? stored.split(',') : []) as Flag[];
export const joinFlags = (...stored: string[]) => [...new Set(stored.flatMap(parseFlags))].join(',');
