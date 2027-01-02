// Types mirror API_CONTRACT.md (v1). Times are ISO 8601 UTC strings.

export type Role = 'owner' | 'staff';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
}

/** The user object returned by POST /auth/login. */
export interface SessionUser {
  id: string;
  name: string;
  role: Role;
}

export interface LoginResponse {
  token: string;
  user: SessionUser;
}

export interface ClockStatus {
  clockedIn: boolean;
  since: string | null;
}

export interface TimeEntry {
  id: string;
  userId: string;
  clockIn: string;
  clockOut: string | null;
  deviceId: string;
  /** The server closed this entry because nobody clocked out. */
  autoClosed: boolean;
  /** When the server got each punch. Later than the punch itself if it was saved on the tablet. */
  clockInReceivedAt: string | null;
  clockOutReceivedAt: string | null;
  flags: SyncFlag[];
  /** Minutes after the scheduled start, or null when not late. */
  lateMinutes: number | null;
}

/** SYNC_GAP: received over an hour after the punch. CLOCK_WRONG: the tablet's clock was over 5 minutes off. */
export type SyncFlag = 'SYNC_GAP' | 'CLOCK_WRONG';

export type PunchAction = 'in' | 'out';

/** "unknown": the punch was saved, but nobody answered In or Out. */
export type SavedAction = PunchAction | 'unknown';

export interface Shift {
  id: string;
  staffId: string;
  start: string;
  end: string;
  note: string | null;
}

/*
 * Bulk shift requests. Dates are Manila calendar dates "YYYY-MM-DD", times are Manila "HH:mm",
 * and ranges include both ends.
 */
export interface BulkAddInput {
  staffId: string;
  fromDate: string;
  toDate: string;
  /** 1 (Monday) to 7 (Sunday). */
  weekdays: number[];
  startTime: string;
  endTime: string;
  note?: string;
}

export interface CopyWeekInput {
  /** A Monday. */
  sourceWeekStart: string;
  /** A Monday. */
  targetFromDate: string;
  /** A Sunday. */
  targetToDate: string;
  /** Left out to copy everyone. */
  staffId?: string;
}

export interface BulkUpdateInput {
  staffId: string;
  fromDate: string;
  toDate: string;
  startTime: string;
  endTime: string;
}

export interface BulkDeleteInput {
  staffId: string;
  fromDate: string;
  toDate: string;
}

export interface BulkSkipped {
  staffId: string;
  start: string;
  end: string;
  reason: 'DUPLICATE' | 'STAFF_INACTIVE';
}

export interface BulkResult {
  preview: boolean;
  shifts: Omit<Shift, 'id'>[];
  skipped: BulkSkipped[];
}

export interface Device {
  id: string;
  name: string;
  createdAt: string;
  lastSeenAt: string | null;
  revoked: boolean;
  lastSyncAt: string | null;
  /** Punches still on the tablet at its last sync. */
  pendingCount: number | null;
}

export interface PairingCode {
  code: string;
  expiresAt: string;
}

export interface KioskStaff {
  id: string;
  name: string;
}

export interface WhoIsIn {
  name: string;
  since: string;
}

export interface PunchResult {
  staffName: string;
  action: PunchAction;
  at: string;
}

/** RSA-OAEP SHA-256 public key: SPKI, base64. */
export interface PinKey {
  id: string;
  publicKey: string;
}

export interface KioskConfig {
  pinKey: PinKey;
  serverTime: string;
}

/** A punch saved on the tablet, in the shape the sync endpoint takes. */
export interface SavedPunch {
  id: string;
  staffId: string;
  action: SavedAction;
  punchedAt: string;
  pinKeyId: string;
  encryptedPin: string;
}

export interface SyncInput {
  sentAt: string;
  /** How many stay on the tablet after this request. */
  pendingCount: number;
  punches: SavedPunch[];
}

export type PunchIssueReason =
  | 'WRONG_PIN'
  | 'UNMATCHED'
  | 'STAFF_INACTIVE'
  | 'FUTURE_TIME'
  | 'UNKNOWN_KEY'
  | 'NO_ACTION'
  | 'OVERLAP'
  /** A clock in by someone who had not signed, or the one punch after it. */
  | 'NOT_SIGNED';

export interface PunchIssue {
  id: string;
  staffId: string;
  staffName: string;
  action: SavedAction;
  punchedAt: string;
  receivedAt: string;
  deviceId: string;
  reason: PunchIssueReason;
  flags: SyncFlag[];
  status: 'open' | 'approved' | 'rejected';
  /** The owner's name. */
  decidedBy: string | null;
  decidedAt: string | null;
}

/** What a correction asks for, from the kiosk. `date` is a Manila date; the times are UTC. */
export interface CorrectionInput {
  date: string;
  clockIn: string;
  clockOut: string;
  reason: string;
}

/** Manila dates, both included. */
export interface LeaveInput {
  fromDate: string;
  toDate: string;
  reason: string;
}

/** What every request waiting for the owner has in common. */
export interface StaffRequest {
  id: string;
  staffId: string;
  staffName: string;
  reason: string;
  status: 'open' | 'approved' | 'rejected';
  createdAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
}

export interface Correction extends StaffRequest, CorrectionInput {
  /** From the earliest replaced record. Null when none was replaced. */
  originalClockIn: string | null;
  originalClockOut: string | null;
  /** The person's records that started on `date` or overlap the requested times. */
  dayEntries: TimeEntry[];
  /** Old values of the records an approval replaced. */
  replacedEntries: Pick<TimeEntry, 'clockIn' | 'clockOut'>[];
}

export interface Leave extends StaffRequest, LeaveInput {}

export interface TimesheetRow {
  staffId: string;
  name: string;
  entries: TimeEntry[];
  totalMinutes: number;
}

/** Owner pay rules. Money is in centavos. Percents are extra, on top of the daily rate. */
export interface PaySettings {
  /** The first cutoff of a month is day 1 to this day, the second is the rest of the month. */
  cutoffDay: number;
  /** Minutes. */
  overtimeMinimum: number;
  /** Minutes. */
  roundingStep: number;
  /** Manila "HH:mm". */
  nightStart: string;
  nightEnd: string;
  overtimePay: number;
  nightPayPerHour: number;
  restDayPercent: number;
  regularHolidayWorkedPercent: number;
  regularHolidayOffPercent: number;
  specialHolidayWorkedPercent: number;
}

export interface HolidayInput {
  /** Manila date. */
  date: string;
  name: string;
  type: 'regular' | 'special';
}

export interface Holiday extends HolidayInput {
  id: string;
}

export interface DailyRate {
  /** Centavos. */
  dailyRate: number;
  /** Manila date. */
  effectiveFrom: string;
}

export type PayFlag = 'SHORT_UNDECIDED' | 'REST_DAY_UNDECIDED' | 'NEEDS_CHECKING';

export interface PayrollDay {
  /** Manila date the shift starts on. */
  date: string;
  /** Null on a rest day. */
  shift: Pick<Shift, 'start' | 'end'> | null;
  entries: TimeEntry[];
  workedMinutes: number;
  shortMinutes: number;
  offsetMinutes: number;
  overtimeMinutes: number;
  leave: boolean;
  /** The contract does not give its shape. Taken to be the holiday record. */
  holiday: Partial<HolidayInput> | null;
  /** Centavos. Null while pending, or when there is no amount. */
  pay: number | null;
  flags: PayFlag[];
}

export interface PayrollTotals {
  workedMinutes: number;
  shortMinutes: number;
  offsetMinutes: number;
  overtimeMinutes: number;
  nightMinutes: number;
  restDayMinutes: number;
  regularHolidayMinutes: number;
  specialHolidayMinutes: number;
  /** Centavos. */
  pay: number | null;
  /** The contract does not say if this is a yes/no or a count, so only test whether it is set. */
  pending: boolean | number;
}

export interface PayrollPerson {
  staffId: string;
  name: string;
  days: PayrollDay[];
  totals: PayrollTotals;
}

export interface Payroll {
  from: string;
  to: string;
  /** A tablet has unsent punches, or has not synced since the cutoff ended. */
  unsyncedWarning: boolean;
  staff: PayrollPerson[];
}

export interface ShortDecisionInput {
  staffId: string;
  date: string;
  /** Centavos. 0 pays the full day. */
  deduct: number;
}

export interface RestDayDecisionInput {
  staffId: string;
  date: string;
  /** Centavos, up to the full daily rate plus the rest day and holiday percents. */
  pay: number;
}

export type DocumentType = 'contract' | 'nda';

/** What the owner edits. Version 0 is the starting text, not published yet. */
export interface OwnerDocument {
  type: DocumentType;
  title: string;
  text: string;
  version: number;
  publishedAt: string | null;
}

export interface PublishInput {
  title: string;
  text: string;
  /** People who signed an earlier version must sign this one too. */
  requireResign: boolean;
}

export type EmploymentType = 'probationary' | 'regular' | 'part-time';

export interface Employment {
  position: string | null;
  /** Manila date. */
  startDate: string | null;
  employmentType: EmploymentType | null;
}

/** A document as one person sees it, with their own details filled in. */
export interface MyDocument {
  type: DocumentType;
  title: string;
  text: string;
  version: number;
  /** Changes when the version or any filled-in detail changes. Sent back when signing. */
  revision: string;
  /** Details this document uses that the owner has not set, such as "startDate". */
  missing: string[];
  status: 'unpublished' | 'to_sign' | 'signed';
  signedAt: string | null;
}

export interface SignInput {
  version: number;
  revision: string;
  fullName: string;
  address: string;
  /** Base64 PNG. */
  signature: string;
}

/** A signed record. It never changes. */
export interface SignedDocument {
  id: string;
  staffId: string;
  staffName: string;
  type: DocumentType;
  version: number;
  title: string;
  /** Exactly as it was signed. */
  text: string;
  fullName: string;
  address: string;
  /** Base64 PNG. */
  signature: string;
  signedAt: string;
}

/** One active person and one published document. */
export interface SignatureStatus {
  staffId: string;
  staffName: string;
  type: DocumentType;
  status: 'signed' | 'needs_to_sign';
  /** The version they signed last. Null if never signed. */
  version: number | null;
  signedAt: string | null;
}

export type LogoType = 'image/png' | 'image/jpeg';

export interface ApiErrorBody {
  error: { code: string; message: string };
}

/* v1.5: owners, locks, employee links and personal details. */

export interface OwnerRow {
  id: string;
  name: string;
  email: string;
  status: 'main' | 'co_owner' | 'removed' | 'invited';
  /** Both are null except for "invited". */
  invitationId: string | null;
  expiresAt: string | null;
}

/** The link's secret and the code. The server returns them only once. */
export interface OwnerInvitation {
  id: string;
  token: string;
  code: string;
  expiresAt: string;
}

export interface OwnerEvent {
  at: string;
  /** The contract does not list the words, so an unknown one is shown as it is. */
  action: string;
  by: string | null;
  name: string;
  email: string;
}

export interface LoginLock {
  userId: string;
  name: string;
  email: string;
  scope: 'one_place' | 'everywhere';
  lockedUntil: string;
  wrongTries: number;
}

export interface TabletLock {
  deviceId: string;
  name: string;
  lockedUntil: string;
}

export interface Locks {
  tablets: TabletLock[];
  logins: LoginLock[];
}

export interface UnlockRecord {
  at: string;
  by: string;
  kind: 'tablet' | 'login';
  name: string;
}

export interface NewEmployeeLink {
  id: string;
  token: string;
  expiresAt: string;
}

export interface EmployeeLink {
  id: string;
  label: string | null;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  status: 'open' | 'waiting' | 'approved' | 'rejected' | 'cancelled' | 'expired';
}

export interface PersonalDetails {
  phone: string | null;
  address: string | null;
  emergencyName: string | null;
  emergencyPhone: string | null;
}

export interface JoinInput {
  token: string;
  /** The same one again saves nothing new. */
  requestId: string;
  name: string;
  email: string;
  password: string;
  pin: string;
  phone: string;
  address: string;
  emergencyName: string;
  emergencyPhone: string;
}

export interface Application {
  id: string;
  label: string | null;
  name: string;
  email: string;
  phone: string;
  address: string;
  emergencyName: string;
  emergencyPhone: string;
  sentAt: string;
}

export interface ApproveInput {
  position: string;
  /** Manila date. */
  startDate: string;
  employmentType: EmploymentType;
  /** Centavos. */
  dailyRate: number;
}
