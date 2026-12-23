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
}

export interface Shift {
  id: string;
  staffId: string;
  start: string;
  end: string;
  note: string | null;
}

export interface Device {
  id: string;
  name: string;
  createdAt: string;
  lastSeenAt: string | null;
  revoked: boolean;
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
  action: 'in' | 'out';
  at: string;
}

export interface TimesheetRow {
  staffId: string;
  name: string;
  entries: TimeEntry[];
  totalMinutes: number;
}

export type LogoType = 'image/png' | 'image/jpeg';

export interface ApiErrorBody {
  error: { code: string; message: string };
}
