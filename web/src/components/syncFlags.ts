import type { SyncFlag } from '../api';

export const FLAG_TEXT: Record<SyncFlag, string> = {
  SYNC_GAP: 'Sent more than 1 hour after the punch',
  CLOCK_WRONG: 'Tablet clock was wrong — check the time',
};
