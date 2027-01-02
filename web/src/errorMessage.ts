import { ApiError } from './api';

const MESSAGES: Record<string, string> = {
  NETWORK_ERROR: 'Cannot reach the server. Check your connection and try again.',
  UNAUTHORIZED: 'Your session has ended. Please log in again.',
  ACCOUNT_DISABLED: 'This account has been disabled. Ask the owner for help.',
  INVALID_CURRENT_PASSWORD: 'Your current password is wrong. Your password was not changed.',
  STAFF_CLOCKED_IN:
    'This person is still clocked in. Clock them out first. They can clock out on the kiosk tablet with their PIN, then you can deactivate them here.',
  CANNOT_DEACTIVATE_SELF: 'You cannot deactivate your own account.',
  LOGO_INVALID: 'That file is not a PNG or JPEG image. Choose a different file.',
  LOGO_TOO_LARGE: 'That image is over 1 MB. Choose a smaller one.',
  PUNCH_CONFLICT:
    'This punch does not fit the hours already recorded. It may overlap other hours, or its matching clock in or clock out may be missing. Nothing was changed and it is still waiting. Check the timesheet, then reject it if it is not needed.',
  ALREADY_DECIDED: 'This punch was already approved or rejected. The list now shows the latest.',
  OUTSIDE_CUTOFF: 'These dates are not one cutoff. The cutoff day may have changed. Reload the page and try again.',
  VERSION_CHANGED: 'The text changed while you were reading it, so your signature was not saved. Read the new text, then sign it.',
  ALREADY_SIGNED: 'You already signed this document.',
  DETAILS_MISSING: 'Some of your details are not set yet, so this cannot be signed. Ask the owner to complete them.',
  TOO_MANY_ATTEMPTS: 'Too many wrong passwords. Wait 15 minutes, then try again. Nothing was changed.',
  CANNOT_CHANGE_OWNER: 'An owner account cannot be changed by another owner.',
  NOT_MAIN_OWNER: 'Only the main owner can do that.',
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
