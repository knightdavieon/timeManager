import type { PersonalDetails } from './api';
import { MAX_ADDRESS, MAX_NAME } from './limits';

export type PersonalKey = keyof PersonalDetails;

interface PersonalField {
  key: PersonalKey;
  label: string;
  maxLength: number;
  type: 'text' | 'tel';
  autoComplete: string;
}

/** In the order they are asked and shown. */
export const PERSONAL_FIELDS: PersonalField[] = [
  { key: 'phone', label: 'Phone', maxLength: 20, type: 'tel', autoComplete: 'tel' },
  { key: 'address', label: 'Address', maxLength: MAX_ADDRESS, type: 'text', autoComplete: 'street-address' },
  { key: 'emergencyName', label: 'Emergency contact name', maxLength: MAX_NAME, type: 'text', autoComplete: 'off' },
  { key: 'emergencyPhone', label: 'Emergency contact phone', maxLength: 20, type: 'tel', autoComplete: 'off' },
];

/** 7 to 20 digits, spaces, + or -, as in the contract. */
export const isPhone = (text: string) => /^[\d +-]{7,20}$/.test(text) && /\d/.test(text);

/** What is wrong with a filled-in value, or null. */
export function personalProblem(key: PersonalKey, value: string): string | null {
  if (key === 'phone' || key === 'emergencyPhone') {
    return isPhone(value) ? null : 'Use 7 to 20 digits. Spaces, + and - are fine.';
  }
  const max = key === 'address' ? MAX_ADDRESS : MAX_NAME;
  return value.length > max ? `Use at most ${max} characters.` : null;
}
