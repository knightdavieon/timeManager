import { ApiError } from '../api';

const NETWORK = 'Cannot reach the server. Check the tablet’s internet connection.';
const GENERIC = 'Something went wrong. Please try again.';

const KIOSK_MESSAGES: Record<string, string> = {
  INVALID_PIN: 'Wrong PIN. Please try again.',
  TOO_MANY_ATTEMPTS: 'Too many wrong PINs on this tablet. Wait a few minutes, then try again.',
  STAFF_INACTIVE: 'This staff account is not active. Please ask the owner for help.',
  SIGNATURE_REQUIRED:
    'You are not clocked in. You need to sign your documents first. Log in on your own phone, open My documents and sign. Then clock in here again.',
  DEVICE_NOT_PAIRED: 'This tablet is not paired. Ask the owner for a pairing code.',
  DEVICE_REVOKED: 'This tablet’s access was removed by the owner. Pair it again to keep using it.',
  OUTSIDE_CUTOFF: 'That day is not in the current pay period, so it cannot be changed here. Please talk to the owner.',
  VALIDATION_ERROR: 'Some details were not accepted. Check the dates, times and reason, then try again.',
  NETWORK_ERROR: NETWORK,
};

export function kioskErrorMessage(err: unknown): string {
  return (err instanceof ApiError && KIOSK_MESSAGES[err.code]) || GENERIC;
}

const PAIRING_MESSAGES: Record<string, string> = {
  PAIRING_CODE_INVALID: 'That code is not correct. Check it and try again, or ask the owner for a new code.',
  PAIRING_CODE_EXPIRED: 'That code has expired. Ask the owner for a new code.',
  PAIRING_CODE_USED: 'That code has already been used. Ask the owner for a new code.',
  NETWORK_ERROR: NETWORK,
};

export function pairingErrorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return GENERIC;
  if (PAIRING_MESSAGES[err.code]) return PAIRING_MESSAGES[err.code];
  if (err.status >= 400 && err.status < 500) {
    return 'The tablet could not be paired. Check the code and tablet name, then try again.';
  }
  return GENERIC;
}

export function isDeviceError(err: unknown): boolean {
  return err instanceof ApiError && (err.code === 'DEVICE_NOT_PAIRED' || err.code === 'DEVICE_REVOKED');
}

/**
 * True when the server definitely turned the request down, so no punch was recorded.
 * HTTP_ERROR is an answer without the contract's error body, so it may not be from our server at all.
 */
export function wasRejected(err: unknown): boolean {
  return err instanceof ApiError && err.status >= 400 && err.status < 500 && err.code !== 'HTTP_ERROR';
}
