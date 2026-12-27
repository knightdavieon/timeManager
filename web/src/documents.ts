import type { DocumentType, EmploymentType } from './api';

export const DOCUMENT_NAMES: Record<DocumentType, string> = {
  contract: 'Employment Agreement',
  nda: 'Non-Disclosure Agreement',
};

export const EMPLOYMENT_TYPES: EmploymentType[] = ['probationary', 'regular', 'part-time'];

/** What the server fills in for each person, and what it means. From API_CONTRACT.md. */
export const FILL_INS: Record<string, string> = {
  '{{name}}': 'name on their account',
  '{{position}}': 'position',
  '{{startDate}}': 'start date',
  '{{employmentType}}': 'employment type',
  '{{dailyRate}}': 'daily rate',
};

/** Plain names for the fields in `missing`. */
export const missingText = (fields: string[]) => fields.map((f) => FILL_INS[`{{${f}}}`] ?? f).join(', ');

const unique = (list: string[]) => [...new Set(list)];

/** Blanks such as "[address]" that the owner still has to fill in. */
export const unfilledBrackets = (text: string) => unique(text.match(/\[[^[\]]*\]/g) ?? []);

/** Fill-ins the server does not know. It refuses to publish them. */
export const unknownFillIns = (text: string) =>
  unique(text.match(/\{\{[^{}]*\}\}/g) ?? []).filter((f) => !Object.hasOwn(FILL_INS, f));
