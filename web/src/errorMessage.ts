import { ApiError } from './api';

const MESSAGES: Record<string, string> = {
  NETWORK_ERROR: 'Cannot reach the server. Check your connection and try again.',
  UNAUTHORIZED: 'Your session has ended. Please log in again.',
  ACCOUNT_DISABLED: 'This account has been disabled. Ask the owner for help.',
  EMAIL_TAKEN: 'Another account already uses this email.',
};

/** Plain-language text for the owner and staff screens. Never repeats what the user typed. */
export function errorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Something went wrong. Please try again.';
  if (MESSAGES[err.code]) return MESSAGES[err.code];
  if (err.status === 403) return 'You do not have permission to do that.';
  if (err.status === 404) return 'That item no longer exists. Refresh and try again.';
  if (err.status >= 400 && err.status < 500) return 'Some details were not accepted. Check them and try again.';
  return 'Something went wrong. Please try again.';
}
