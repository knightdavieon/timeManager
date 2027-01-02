import { sha256 } from './tokens';
import { ApiError } from './errors';
import { lockedUntil } from './limits';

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
  const from = sha256(address);
  const failures = failuresOf(email);
  const here = failures.filter((f) => f.address === from);
  if (lockedUntil(failures.map((f) => f.at), PER_EMAIL) || lockedUntil(here.map((f) => f.at), PER_ADDRESS)) {
    throw new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Too many wrong passwords. Try again later');
  }
}

/** Oldest first. Both stores count: an account can be newer than the wrong passwords for its email. */
function failuresOf(email: string): Failure[] {
  const key = sha256(email);
  return [...(accounts.get(key) ?? []), ...(unknownEmails.get(key) ?? [])].sort((a, b) => a.at - b.at);
}

export type LoginLock = { scope: 'one_place' | 'everywhere'; lockedUntil: Date; wrongTries: number };

/** How this login is locked now, or null. With several places locked, until the last one ends. */
export function loginLock(email: string): LoginLock | null {
  const failures = failuresOf(email);
  const wrongTries = failures.filter((f) => f.at > Date.now() - PER_EMAIL.windowMs).length;
  const everywhere = lockedUntil(failures.map((f) => f.at), PER_EMAIL);
  if (everywhere) return { scope: 'everywhere', lockedUntil: everywhere, wrongTries };
  const places = [...new Set(failures.map((f) => f.address))]
    .map((place) => lockedUntil(failures.filter((f) => f.address === place).map((f) => f.at), PER_ADDRESS))
    .filter((until) => until !== null)
    .map((until) => until.getTime());
  return places.length ? { scope: 'one_place', lockedUntil: new Date(Math.max(...places)), wrongTries } : null;
}

/** Forgets the wrong passwords for this login, which lifts both kinds of lock. */
export function clearLoginFailures(email: string) {
  const key = sha256(email);
  accounts.delete(key);
  unknownEmails.delete(key);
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
