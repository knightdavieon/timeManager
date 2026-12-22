import { ApiError } from '../api';

const NETWORK = 'Cannot reach the server. Check the tablet’s internet connection.';
const GENERIC = 'Something went wrong. Please try again.';

const KIOSK_MESSAGES: Record<string, string> = {
  INVALID_PIN: 'Wrong PIN. Please try again.',
  TOO_MANY_ATTEMPTS: 'Too many wrong PINs on this tablet. Wait a few minutes, then try again.',
  STAFF_INACTIVE: 'This staff account is not active. Please ask the owner for help.',
  DEVICE_NOT_PAIRED: 'This tablet is not paired. Ask the owner for a pairing code.',
  DEVICE_REVOKED: 'This tablet’s access was removed by the owner. Pair it again to keep using it.',
  NETWORK_ERROR: NETWORK,
};

export function kioskErrorMessage(err: unknown): string {
  return (err instanceof ApiError && KIOSK_MESSAGES[err.code]) || GENERIC;
}

/** The contract defines no error codes for pairing, so any 4xx is treated as a code that did not work. */
export function pairingErrorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return GENERIC;
  if (err.code === 'NETWORK_ERROR') return NETWORK;
  if (err.status === 429) return 'Too many tries. Wait a few minutes, then try again.';
  if (err.status >= 400 && err.status < 500) {
    return 'That pairing code did not work. It may be mistyped, expired or already used. Ask the owner for a new code.';
  }
  return GENERIC;
}

export function isDeviceError(err: unknown): boolean {
  return err instanceof ApiError && (err.code === 'DEVICE_NOT_PAIRED' || err.code === 'DEVICE_REVOKED');
}

/** True when the server definitely turned the request down, so no punch was recorded. */
export function wasRejected(err: unknown): boolean {
  return err instanceof ApiError && err.status >= 400 && err.status < 500;
}
