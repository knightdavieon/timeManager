import { createHash, randomBytes, randomInt } from 'node:crypto';

// Plain SHA-256 is enough for device tokens: they are 256-bit random values, not user-chosen.
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export const newDeviceToken = () => randomBytes(32).toString('base64url');

/** The secret part of an invitation or employee link. Only its hash is stored. */
export const newLinkToken = newDeviceToken;

const digits = (length: number) => Array.from({ length }, () => randomInt(10)).join('');

/** 10 digits: typeable on a number pad, too many to guess in the 10 minutes a code lives. */
export const newPairingCode = () => digits(10);

/** Told to a new co-owner by phone. Short, so wrong tries are limited and it is stored with bcrypt. */
export const newInvitationCode = () => digits(6);
