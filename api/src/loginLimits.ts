import { sha256 } from './tokens';
import { ApiError } from './errors';

const PER_ADDRESS = { max: 5, windowMs: 15 * 60 * 1000 };
const PER_EMAIL = { max: 20, windowMs: 60 * 60 * 1000 };
const MAX_UNKNOWN_EMAILS = 10_000;

type Failure = { at: number; address: string };

/** Email hash -> its wrong passwords in the last hour, at most PER_EMAIL.max. Latest failure last. */
type Failures = Map<string, Failure[]>;

// Kept apart so that a flood of made-up emails can never push out the count of a real account.
const accounts: Failures = new Map();
const unknownEmails: Failures = new Map();

const running = new Map<string, Promise<unknown>>();

/** For tests. */
export function resetLoginLimits() {
  accounts.clear();
  unknownEmails.clear();
}

export const trackedEmails = () => accounts.size + unknownEmails.size;

/**
 * Runs the login attempts for one email one at a time. Otherwise attempts made at the same moment
 * could all pass the check before any of them is counted.
 */
export async function oneLoginAtATime<T>(email: string, job: () => Promise<T>): Promise<T> {
  const key = sha256(email);
  const result = (running.get(key) ?? Promise.resolve()).then(job);
  const settled = result.catch(() => undefined);
  running.set(key, settled);
  try {
    return await result;
  } finally {
    if (running.get(key) === settled) running.delete(key);
  }
}

/** Throws while the email is blocked, for this address or for everyone. */
export function checkLoginLimits(email: string, address: string) {
  const key = sha256(email);
  const from = sha256(address);
  const now = Date.now();
  const failures = [...(accounts.get(key) ?? []), ...(unknownEmails.get(key) ?? [])];
  const recent = (windowMs: number) => failures.filter((f) => f.at > now - windowMs);
  if (
    recent(PER_EMAIL.windowMs).length >= PER_EMAIL.max ||
    recent(PER_ADDRESS.windowMs).filter((f) => f.address === from).length >= PER_ADDRESS.max
  ) {
    throw new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Too many wrong passwords. Try again later');
  }
}

export function recordLoginFailure(email: string, address: string, isAccount: boolean) {
  const store = isAccount ? accounts : unknownEmails;
  const key = sha256(email);
  const now = Date.now();
  const failures = (store.get(key) ?? []).filter((f) => f.at > now - PER_EMAIL.windowMs);
  failures.push({ at: now, address: sha256(address) });
  store.delete(key); // so that it moves to the end
  store.set(key, failures);

  for (const s of [accounts, unknownEmails]) {
    for (const [k, list] of s) {
      if (list[list.length - 1].at > now - PER_EMAIL.windowMs) break;
      s.delete(k);
    }
  }
  if (unknownEmails.size > MAX_UNKNOWN_EMAILS) {
    unknownEmails.delete(unknownEmails.keys().next().value!);
  }
}
