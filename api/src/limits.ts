import { sha256 } from './tokens';

export type Limit = { max: number; windowMs: number };

/** Until when `times` (in ms, oldest first) reach the limit, or null if they do not now. The window slides. */
export function lockedUntil(times: number[], { max, windowMs }: Limit): Date | null {
  if (times.length < max) return null;
  const until = times[times.length - max] + windowMs;
  return until > Date.now() ? new Date(until) : null;
}

const MAX_KEYS = 10_000;

/** Counts failures per key in memory, so a restart clears them. Keys are kept as hashes. */
export class FailureCounter {
  /** Latest failure last, also between keys. */
  private failures = new Map<string, number[]>();

  constructor(private limit: Limit) {}

  isBlocked(key: string): boolean {
    return lockedUntil(this.failures.get(sha256(key)) ?? [], this.limit) !== null;
  }

  record(key: string) {
    const hash = sha256(key);
    const times = [...(this.failures.get(hash) ?? []), Date.now()].slice(-this.limit.max);
    this.failures.delete(hash); // so that it moves to the end
    this.failures.set(hash, times);
    for (const [k, list] of this.failures) {
      if (list[list.length - 1] > Date.now() - this.limit.windowMs && this.failures.size <= MAX_KEYS) break;
      this.failures.delete(k);
    }
  }

  /** For tests. */
  clear() {
    this.failures.clear();
  }
}
