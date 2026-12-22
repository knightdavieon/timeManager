import { createHash, randomBytes, randomInt } from 'node:crypto';

// Plain SHA-256 is enough for device tokens: they are 256-bit random values, not user-chosen.
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export const newDeviceToken = () => randomBytes(32).toString('base64url');

/** 10 digits: typeable on a number pad, too many to guess in the 10 minutes a code lives. */
export const newPairingCode = () =>
  Array.from({ length: 10 }, () => randomInt(10)).join('');
