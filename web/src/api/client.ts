import type { Transport } from './transport';
import type {
  Application,
  ApproveInput,
  BulkAddInput,
  BulkDeleteInput,
  BulkResult,
  BulkUpdateInput,
  ClockStatus,
  CopyWeekInput,
  Correction,
  CorrectionInput,
  DailyRate,
  Device,
  DocumentType,
  EmployeeLink,
  Employment,
  Holiday,
  HolidayInput,
  JoinInput,
  KioskConfig,
  KioskStaff,
  Leave,
  LeaveInput,
  Locks,
  LoginResponse,
  LogoType,
  MyDocument,
  NewEmployeeLink,
  OwnerDocument,
  OwnerEvent,
  OwnerInvitation,
  OwnerRow,
  PairingCode,
  Payroll,
  PaySettings,
  PersonalDetails,
  PinKey,
  PublishInput,
  PunchAction,
  PunchIssue,
  PunchResult,
  Shift,
  RestDayDecisionInput,
  ShortDecisionInput,
  SignatureStatus,
  SignedDocument,
  SignInput,
  SyncInput,
  TimeEntry,
  TimesheetRow,
  UnlockRecord,
  User,
  WhoIsIn,
} from './types';

/** A kiosk request without an answer by then counts as unclear, and the punch is saved on the tablet. */
export const KIOSK_TIMEOUT_MS = 8_000;

/** Reading documents decides where staff land after login, so it must not hang. */
export const DOCUMENTS_TIMEOUT_MS = 15_000;
/** Signing and publishing must end in a clear answer, also when a phone loses its signal. */
export const SIGN_TIMEOUT_MS = 60_000;
/** Links are often opened on a phone with a weak signal. Waiting must end in a clear answer. */
export const LINK_TIMEOUT_MS = 30_000;

type Query = Record<string, string | undefined>;

function qs(query: Query): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== '') params.set(k, v);
  }
  const s = params.toString();
  return s ? `?${s}` : '';
}

export interface RangeQuery {
  from?: string;
  to?: string;
}

/**
 * Typed client for every endpoint in API_CONTRACT.md.
 * `getToken` supplies the current bearer token; `getDeviceToken` the kiosk device token.
 */
export function createApi(
  transport: Transport,
  getToken: () => string | null = () => null,
  getDeviceToken: () => string | null = () => null,
) {
  const user = <T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown, timeoutMs?: number) =>
    transport({ method, path, body, token: getToken(), ...(timeoutMs && { timeoutMs }) }) as Promise<T>;
  /** Links work without a login, so a session on the same phone is never sent or ended. */
  const open = <T>(path: string, body: unknown) =>
    transport({ method: 'POST', path, body, timeoutMs: LINK_TIMEOUT_MS }) as Promise<T>;
  const kiosk = <T>(method: 'GET' | 'POST', path: string, body?: unknown) =>
    transport({ method, path, body, deviceToken: getDeviceToken(), timeoutMs: KIOSK_TIMEOUT_MS }) as Promise<T>;

  return {
    // Auth
    login: (email: string, password: string) =>
      transport({ method: 'POST', path: '/auth/login', body: { email, password } }) as Promise<LoginResponse>,

    // Own account
    me: () => user<User>('GET', '/me'),
    changePassword: (currentPassword: string, newPassword: string) =>
      user<void>('PUT', '/me/password', { currentPassword, newPassword }),
    clockStatus: () => user<ClockStatus>('GET', '/me/clock-status'),
    myEntries: (q: RangeQuery = {}) => user<TimeEntry[]>('GET', `/me/entries${qs({ ...q })}`),

    // Staff (owner)
    listStaff: () => user<User[]>('GET', '/staff'),
    createStaff: (body: { name: string; email: string; password: string }) => user<User>('POST', '/staff', body),
    updateStaff: (id: string, body: { name?: string; email?: string; active?: boolean }) =>
      user<User>('PUT', `/staff/${encodeURIComponent(id)}`, body),
    setStaffPin: (id: string, pin: string) => user<void>('PUT', `/staff/${encodeURIComponent(id)}/pin`, { pin }),
    resetStaffPassword: (id: string, newPassword: string) =>
      user<void>('PUT', `/staff/${encodeURIComponent(id)}/password`, { newPassword }),

    // Devices
    createPairingCode: () => user<PairingCode>('POST', '/devices/pairing-code'),
    listDevices: () => user<Device[]>('GET', '/devices'),
    revokeDevice: (id: string) => user<void>('DELETE', `/devices/${encodeURIComponent(id)}`),
    pairDevice: (code: string, name: string) =>
      transport({ method: 'POST', path: '/devices/pair', body: { code, name } }) as Promise<{
        deviceToken: string;
        pinKey: PinKey;
      }>,

    // Saved punches that could not be applied (owner)
    listPunchIssues: () => user<PunchIssue[]>('GET', '/punch-issues'),
    /** `action` answers a NO_ACTION punch. The server saves it even when it then answers PUNCH_CONFLICT. */
    approvePunchIssue: (id: string, action?: PunchAction) =>
      user<void>('POST', `/punch-issues/${encodeURIComponent(id)}/approve`, action && { action }),
    rejectPunchIssue: (id: string) => user<void>('POST', `/punch-issues/${encodeURIComponent(id)}/reject`),

    // Requests from staff (owner)
    listCorrections: () => user<Correction[]>('GET', '/corrections'),
    /** `replaceEntryIds` come from the request's dayEntries. An empty list adds the hours as a new record. */
    approveCorrection: (id: string, replaceEntryIds: string[]) =>
      user<void>('POST', `/corrections/${encodeURIComponent(id)}/approve`, { replaceEntryIds }),
    rejectCorrection: (id: string) => user<void>('POST', `/corrections/${encodeURIComponent(id)}/reject`),
    listLeave: () => user<Leave[]>('GET', '/leave'),
    decideLeave: (id: string, decision: 'approve' | 'reject') =>
      user<void>('POST', `/leave/${encodeURIComponent(id)}/${decision}`),

    // Kiosk
    kioskStaff: () => kiosk<KioskStaff[]>('GET', '/kiosk/staff'),
    whoIsIn: () => kiosk<WhoIsIn[]>('GET', '/kiosk/who-is-in'),
    kioskConfig: () => kiosk<KioskConfig>('GET', '/kiosk/config'),
    /** Repeating an `id` never records a second punch. */
    punch: (staffId: string, pin: string, id: string) =>
      kiosk<PunchResult>('POST', '/kiosk/punch', { id, staffId, pin }),
    syncPunches: (body: SyncInput) => kiosk<{ received: string[] }>('POST', '/kiosk/punches/sync', body),

    /** Unlike a punch, these have no id of their own: sending one twice files it twice. */
    requestCorrection: (staffId: string, pin: string, body: CorrectionInput) =>
      kiosk<{ id: string }>('POST', '/kiosk/corrections', { staffId, pin, ...body }),
    requestLeave: (staffId: string, pin: string, body: LeaveInput) =>
      kiosk<{ id: string }>('POST', '/kiosk/leave', { staffId, pin, ...body }),

    // Shifts
    listShifts: (q: RangeQuery & { staffId?: string } = {}) => user<Shift[]>('GET', `/shifts${qs({ ...q })}`),
    createShift: (body: { staffId: string; start: string; end: string; note?: string }) =>
      user<Shift>('POST', '/shifts', body),
    updateShift: (id: string, body: Partial<Omit<Shift, 'id'>>) =>
      user<Shift>('PUT', `/shifts/${encodeURIComponent(id)}`, body),
    deleteShift: (id: string) => user<void>('DELETE', `/shifts/${encodeURIComponent(id)}`),

    // Bulk shifts (owner). preview: true saves nothing.
    bulkAddShifts: (body: BulkAddInput, preview: boolean) =>
      user<BulkResult>('POST', '/shifts/bulk', { ...body, preview }),
    copyWeek: (body: CopyWeekInput, preview: boolean) =>
      user<BulkResult>('POST', '/shifts/copy-week', { ...body, preview }),
    bulkUpdateShifts: (body: BulkUpdateInput, preview: boolean) =>
      user<BulkResult>('POST', '/shifts/bulk-update', { ...body, preview }),
    bulkDeleteShifts: (body: BulkDeleteInput, preview: boolean) =>
      user<BulkResult>('POST', '/shifts/bulk-delete', { ...body, preview }),

    // Timesheet (owner)
    timesheet: (q: RangeQuery & { staffId?: string } = {}) =>
      user<TimesheetRow[]>('GET', `/timesheet${qs({ ...q })}`),

    // Pay (owner). Dates are Manila dates "YYYY-MM-DD", money is in centavos.
    getPaySettings: () => user<PaySettings>('GET', '/pay-settings'),
    savePaySettings: (body: PaySettings) => user<PaySettings>('PUT', '/pay-settings', body),
    listHolidays: (year: string) => user<Holiday[]>('GET', `/holidays${qs({ year })}`),
    addHoliday: (body: HolidayInput) => user<Holiday>('POST', '/holidays', body),
    deleteHoliday: (id: string) => user<void>('DELETE', `/holidays/${encodeURIComponent(id)}`),
    listRates: (staffId: string) => user<DailyRate[]>('GET', `/staff/${encodeURIComponent(staffId)}/rates`),
    setRate: (staffId: string, body: DailyRate) =>
      user<DailyRate>('PUT', `/staff/${encodeURIComponent(staffId)}/rate`, body),
    /** `from` and `to` are the first and last day of one cutoff. */
    payroll: (from: string, to: string) => user<Payroll>('GET', `/payroll${qs({ from, to })}`),
    decideShortTime: (body: ShortDecisionInput) => user<void>('POST', '/payroll/short-decisions', body),
    /** A later decision replaces it. */
    decideRestDay: (body: RestDayDecisionInput) => user<void>('POST', '/payroll/rest-day-decisions', body),
    exportPayroll: (from: string, to: string) =>
      transport({
        method: 'GET',
        path: `/payroll/export${qs({ from, to })}`,
        token: getToken(),
        blob: true,
      }) as Promise<Blob>,

    // Documents and signing (owner)
    listDocuments: () => user<OwnerDocument[]>('GET', '/documents'),
    /** Saves a new version. */
    publishDocument: (type: DocumentType, body: PublishInput) =>
      user<OwnerDocument>('PUT', `/documents/${encodeURIComponent(type)}`, body, SIGN_TIMEOUT_MS),
    getEmployment: (staffId: string) => user<Employment>('GET', `/staff/${encodeURIComponent(staffId)}/employment`),
    setEmployment: (staffId: string, body: Employment) =>
      user<Employment>('PUT', `/staff/${encodeURIComponent(staffId)}/employment`, body),
    signatureStatus: () => user<SignatureStatus[]>('GET', '/signatures/status'),
    listSignatures: (staffId: string) => user<SignedDocument[]>('GET', `/signatures${qs({ staffId })}`),

    // Documents and signing (staff, own only)
    myDocuments: () => user<MyDocument[]>('GET', '/me/documents', undefined, DOCUMENTS_TIMEOUT_MS),
    mySignatures: () => user<SignedDocument[]>('GET', '/me/signatures'),
    /** Safe to repeat: once signed, the server answers ALREADY_SIGNED. */
    signDocument: (type: DocumentType, body: SignInput) =>
      user<void>('POST', `/me/documents/${encodeURIComponent(type)}/sign`, body, SIGN_TIMEOUT_MS),

    // Owners. Adding, removing and restoring are for the main owner only.
    listOwners: () => user<OwnerRow[]>('GET', '/owners'),
    ownerHistory: () => user<OwnerEvent[]>('GET', '/owners/history'),
    /** `password` is the main owner's own. */
    inviteOwner: (body: { name: string; email: string; password: string }) =>
      user<OwnerInvitation>('POST', '/owner-invitations', body, LINK_TIMEOUT_MS),
    cancelOwnerInvitation: (id: string) => user<void>('DELETE', `/owner-invitations/${encodeURIComponent(id)}`),
    changeOwner: (id: string, change: 'remove' | 'restore', body: { password: string; email: string }) =>
      user<void>('POST', `/owners/${encodeURIComponent(id)}/${change}`, body, LINK_TIMEOUT_MS),

    // Locks (owner)
    listLocks: () => user<Locks>('GET', '/locks'),
    unlock: (body: { deviceId: string } | { userId: string }) =>
      user<{ unlocked: boolean }>('POST', '/locks/unlock', body),
    listUnlocks: () => user<UnlockRecord[]>('GET', '/unlocks'),

    // Employee links and applications (owner)
    createEmployeeLink: (label?: string) =>
      user<NewEmployeeLink>('POST', '/employee-links', label ? { label } : {}, LINK_TIMEOUT_MS),
    listEmployeeLinks: () => user<EmployeeLink[]>('GET', '/employee-links'),
    cancelEmployeeLink: (id: string) => user<void>('DELETE', `/employee-links/${encodeURIComponent(id)}`),
    listApplications: () => user<Application[]>('GET', '/applications'),
    approveApplication: (id: string, body: ApproveInput) =>
      user<User>('POST', `/applications/${encodeURIComponent(id)}/approve`, body, LINK_TIMEOUT_MS),
    rejectApplication: (id: string) => user<void>('POST', `/applications/${encodeURIComponent(id)}/reject`),

    // Personal details
    getPersonal: (staffId: string) => user<PersonalDetails>('GET', `/staff/${encodeURIComponent(staffId)}/personal`),
    setPersonal: (staffId: string, body: PersonalDetails) =>
      user<unknown>('PUT', `/staff/${encodeURIComponent(staffId)}/personal`, body),
    myPersonal: () => user<PersonalDetails>('GET', '/me/personal'),

    // Opened from a link, without a login
    checkLink: (token: string) => open<void>('/links/check', { token }),
    join: (body: JoinInput) => open<unknown>('/join', body),
    acceptOwnerInvitation: (body: { token: string; email: string; code: string; password: string }) =>
      open<void>('/owner-invitations/accept', body),

    // Logo. Reading it needs no login; `data` is base64.
    getLogo: () => transport({ method: 'GET', path: '/branding/logo', blob: true }) as Promise<Blob>,
    setLogo: (body: { contentType: LogoType; data: string }) => user<void>('PUT', '/settings/logo', body),
    removeLogo: () => user<void>('DELETE', '/settings/logo'),
  };
}

export type Api = ReturnType<typeof createApi>;
