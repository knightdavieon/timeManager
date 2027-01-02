import { ApiError, type ApiRequest, type Transport } from './transport';
import { MAX_LOGO_BYTES } from '../limits';
import { addDays, manilaDay, manilaToUtc, minutesInRange, weekStart } from '../time';
import { mockBulkShifts } from './mockBulk';
import { createMockDocuments } from './mockDocuments';
import { createMockOffline, newEntry } from './mockOffline';
import { createMockPayroll, seedPayroll } from './mockPayroll';
import { createMockPeople } from './mockPeople';
import { createMockRequests } from './mockRequests';
import type { CorrectionInput, Device, LeaveInput, PunchAction, PunchIssue, PunchResult, Shift, SyncInput, TimeEntry, User } from './types';

/**
 * In-browser fake backend that follows API_CONTRACT.md for the endpoints
 * the UI uses so far. Data lives in memory and resets on page reload.
 * Demo credentials are fake and only exist in mock mode.
 */

export interface MockUser extends User {
  password: string;
  pin?: string;
  /** Goes up on an owner reset, which makes older tokens invalid. */
  session?: number;
}

export const MOCK_CREDENTIALS = {
  owner: { email: 'owner@cafe.test', password: 'owner1234' },
  coOwner: { email: 'marco@cafe.test', password: 'marco1234' },
  staff: { email: 'staff@cafe.test', password: 'staff1234' },
  inactive: { email: 'inactive@cafe.test', password: 'inactive1234' },
} as const;

/** Fake kiosk data. The pairing code is reusable here so the demo can be re-paired after a reload. */
export const MOCK_KIOSK = {
  pairingCode: '123456',
  expiredCode: '000001',
  usedCode: '000002',
  pins: { 'u-staff': '1234', 'u-staff2': '5678' } as Record<string, string>,
  deviceToken: 'mock-device-token',
  revokedDeviceToken: 'mock-device-revoked',
} as const;

/** How each allowed image type starts, in base64. */
const LOGO_SIGNATURES: Record<string, string> = { 'image/png': 'iVBORw0KGgo', 'image/jpeg': '/9j/' };

const MAX_PIN_FAILURES = 5;
const PIN_FAILURE_WINDOW_MS = 5 * 60_000;

/** Wrong passwords per email. The mock has one address, so both limits count the same failures. */
const LOGIN_LIMITS = [
  { max: 5, windowMs: 15 * 60_000, scope: 'one_place' as const },
  { max: 20, windowMs: 60 * 60_000, scope: 'everywhere' as const },
];

/** When a lock after `max` failures inside the window ends, or null when there is none. */
function lockEnd(failures: number[], max: number, windowMs: number): number | null {
  const recent = failures.filter((t) => Date.now() - t < windowMs);
  return recent.length < max ? null : recent[recent.length - max] + windowMs;
}

function seedUsers(): MockUser[] {
  return [
    { id: 'u-owner', name: 'Olivia Owner', role: 'owner', active: true, ...MOCK_CREDENTIALS.owner },
    { id: 'u-staff', name: 'Sam Staff', role: 'staff', active: true, pin: MOCK_KIOSK.pins['u-staff'], ...MOCK_CREDENTIALS.staff },
    {
      id: 'u-staff2',
      name: 'Bea Barista',
      role: 'staff',
      active: true,
      pin: MOCK_KIOSK.pins['u-staff2'],
      email: 'bea@cafe.test',
      password: 'bea12345',
    },
    { id: 'u-owner2', name: 'Marco Coowner', role: 'owner', active: true, ...MOCK_CREDENTIALS.coOwner },
    { id: 'u-inactive', name: 'Ian Inactive', role: 'staff', active: false, ...MOCK_CREDENTIALS.inactive },
  ];
}

const DEVICE_ID = 'd-counter';

/** Demo shifts, entries and punch issues for the current Manila week. Bea is still clocked in. */
function seedActivity(): { shifts: Shift[]; entries: TimeEntry[]; issues: PunchIssue[] } {
  const today = manilaDay(new Date());
  const monday = weekStart(today);
  const at = (day: string, time: string) => manilaToUtc(day, time);
  const shifts: Shift[] = [0, 1, 2, 3, 4].flatMap((n) => {
    const day = addDays(monday, n);
    return [
      { id: `s-sam-${n}`, staffId: 'u-staff', start: at(day, '08:00'), end: at(day, '16:00'), note: n ? null : 'Opening' },
      { id: `s-bea-${n}`, staffId: 'u-staff2', start: at(day, '16:00'), end: at(addDays(day, 1), '00:30'), note: null },
    ];
  });
  const closed = (id: string, userId: string, clockIn: string, clockOut: string): TimeEntry => ({
    ...newEntry(id, userId, clockIn, clockOut),
    autoClosed: true,
    clockOutReceivedAt: null,
  });
  const yesterday = addDays(today, -1);
  const dayBefore = addDays(today, -2);
  const entries = [
    // Punched in without a connection, on a tablet with a wrong clock.
    {
      ...newEntry('e-sam-1', 'u-staff', at(yesterday, '08:25'), at(yesterday, '16:05')),
      clockInReceivedAt: at(yesterday, '10:10'),
      flags: ['SYNC_GAP', 'CLOCK_WRONG'] as TimeEntry['flags'],
      lateMinutes: 25,
    },
    // Forgot to clock out, closed at midnight.
    closed('e-sam-2', 'u-staff', at(dayBefore, '07:58'), at(yesterday, '00:00')),
    // Forgot to clock out of an overnight shift, closed at its scheduled end.
    closed('e-bea-2', 'u-staff2', at(dayBefore, '15:57'), at(yesterday, '00:30')),
  ];
  entries.push(newEntry('e-bea-open', 'u-staff2', new Date(Date.now() - 2 * 3_600_000).toISOString()));
  const threeDaysAgo = addDays(today, -3);
  const issue = (id: string, action: PunchIssue['action'], time: string, reason: PunchIssue['reason']): PunchIssue => ({
    id,
    staffId: 'u-staff',
    staffName: 'Sam Staff',
    action,
    punchedAt: at(threeDaysAgo, time),
    receivedAt: at(threeDaysAgo, '18:00'),
    deviceId: DEVICE_ID,
    reason,
    flags: ['SYNC_GAP'],
    status: 'open',
    decidedBy: null,
    decidedAt: null,
  });
  const justNow = new Date(Date.now() - 5 * 60_000).toISOString();
  const issues: PunchIssue[] = [
    // Sam has later hours, so approving the clock in approves the clock out too. The other way round is a conflict.
    issue('i-sam-in', 'in', '08:02', 'WRONG_PIN'),
    issue('i-sam-out', 'out', '16:01', 'UNMATCHED'),
    // Bea is clocked in, so this one fits only as a clock out.
    {
      ...issue('i-bea-unknown', 'unknown', '16:00', 'NO_ACTION'),
      staffId: 'u-staff2',
      staffName: 'Bea Barista',
      punchedAt: justNow,
      receivedAt: justNow,
      flags: [],
    },
  ];
  // The cutoff before this one, for the payroll report. It ends before the days above.
  const sample = seedPayroll(today);
  return { shifts: [...sample.shifts, ...shifts], entries: [...entries, ...sample.entries], issues };
}

const TOKEN_PREFIX = 'mock-token-';

const tokenFor = (u: MockUser) => TOKEN_PREFIX + u.id + (u.session ? `.${u.session}` : '');

function publicUser(u: MockUser): User {
  const { id, name, email, role, active } = u;
  return { id, name, email, role, active };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function createMockTransport(options: { delayMs?: number; seedActivity?: boolean } = {}): Transport {
  const delayMs = options.delayMs ?? 250;
  const users = seedUsers();
  const seeded = options.seedActivity === false ? { shifts: [], entries: [], issues: [] } : seedActivity();
  let shifts: Shift[] = seeded.shifts;
  const entries: TimeEntry[] = seeded.entries;
  const issues: PunchIssue[] = seeded.issues;
  const offline = createMockOffline(users, entries, issues, {
    mustSign: (staffId, at) => documents.mustSign(staffId, at),
    holdsNext: (staffId, at) => documents.holdsNext(staffId, at),
  });
  /** Online punches by their id, so repeating one returns the first result. */
  const punched = new Map<string, { staffId: string; result: PunchResult | 'held' }>();
  const devices: Device[] = [
    {
      id: DEVICE_ID,
      name: 'Counter tablet',
      createdAt: '2026-12-01T01:00:00.000Z',
      lastSeenAt: new Date().toISOString(),
      revoked: false,
      lastSyncAt: new Date().toISOString(),
      pendingCount: 0,
    },
  ];
  const payroll = createMockPayroll({
    staff: () => users.filter((u) => u.role === 'staff'),
    shifts: () => shifts,
    entries,
    issues,
    devices,
    leave: () => requests.leave,
  });
  const requests = createMockRequests(entries, options.seedActivity !== false, payroll.cutoffDay);
  const documents = createMockDocuments({
    staff: () => users.filter((u) => u.role === 'staff'),
    shifts: () => shifts,
    entries,
    issues,
    rateOn: payroll.rateOn,
  });
  let logo: Blob | null = null;
  let nextId = 1;
  const openEntry = (userId: string) => entries.find((e) => e.userId === userId && !e.clockOut);
  let pinFailures: number[] = [];
  const loginFailures = new Map<string, number[]>();

  function loginLock(email: string) {
    const failures = loginFailures.get(email.trim().toLowerCase()) ?? [];
    const ends = LOGIN_LIMITS.flatMap(({ max, windowMs, scope }) => {
      const until = lockEnd(failures, max, windowMs);
      return until === null ? [] : [{ until, scope }];
    });
    if (ends.length === 0) return null;
    return {
      until: Math.max(...ends.map((e) => e.until)),
      scope: ends.at(-1)!.scope,
      wrongTries: failures.filter((t) => Date.now() - t < 60 * 60_000).length,
    };
  }

  const people = createMockPeople({
    users,
    devices,
    seed: options.seedActivity !== false,
    authUser,
    requireOwner,
    tabletLock: () => lockEnd(pinFailures, MAX_PIN_FAILURES, PIN_FAILURE_WINDOW_MS),
    clearTablet: () => void (pinFailures = []),
    loginLock,
    clearLogin: (email) => void loginFailures.delete(email.trim().toLowerCase()),
    setJob: (staffId, { position, startDate, employmentType, dailyRate }) => {
      documents.employment('PUT', staffId, { position, startDate, employmentType });
      payroll.handle('PUT', `/staff/${staffId}/rate`, new URLSearchParams(), { dailyRate, effectiveFrom: startDate });
    },
  });

  function requireDevice(req: ApiRequest): void {
    if (
      req.deviceToken === MOCK_KIOSK.revokedDeviceToken ||
      (req.deviceToken === MOCK_KIOSK.deviceToken && devices[0].revoked)
    ) {
      throw new ApiError(401, 'DEVICE_REVOKED', 'This device has been revoked.');
    }
    if (req.deviceToken !== MOCK_KIOSK.deviceToken) {
      throw new ApiError(401, 'DEVICE_NOT_PAIRED', 'This device is not paired.');
    }
  }

  /** Punches and kiosk requests share the lockout. */
  function checkPin(staffId?: string, pin?: string): MockUser {
    const now = Date.now();
    pinFailures = pinFailures.filter((t) => now - t < PIN_FAILURE_WINDOW_MS);
    if (pinFailures.length >= MAX_PIN_FAILURES) {
      throw new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Too many wrong PINs.');
    }
    const u = users.find((x) => x.id === staffId);
    if (u && !u.active) throw new ApiError(403, 'STAFF_INACTIVE', 'This staff member is inactive.');
    if (!u || !pin || u.pin !== pin) {
      pinFailures.push(now);
      throw new ApiError(401, 'INVALID_PIN', 'Wrong PIN.');
    }
    return u;
  }

  const punchHeld = () =>
    new ApiError(409, 'PUNCH_HELD', 'Saved for an owner to review. You are not clocked in.');

  function punch(req: ApiRequest): PunchResult {
    const { id, staffId, pin } = (req.body ?? {}) as { id?: string; staffId?: string; pin?: string };
    const first = id ? punched.get(id) : undefined;
    if (first && first.staffId !== staffId) throw invalid('This id belongs to another punch.');
    if (first?.result === 'held') throw punchHeld();
    if (first) return first.result;
    const u = checkPin(staffId, pin);
    const at = new Date().toISOString();
    const open = openEntry(u.id);
    if (!open && documents.holdsNext(u.id, at)) {
      issues.push({
        id: id ?? `i-${nextId++}`,
        staffId: u.id,
        staffName: u.name,
        action: 'out',
        punchedAt: at,
        receivedAt: at,
        deviceId: DEVICE_ID,
        reason: 'NOT_SIGNED',
        flags: [],
        status: 'open',
        decidedBy: null,
        decidedAt: null,
      });
      if (id) {
        punched.set(id, { staffId: u.id, result: 'held' });
        offline.remember(id);
      }
      throw punchHeld();
    }
    if (!open && documents.mustSign(u.id, at)) {
      throw new ApiError(403, 'SIGNATURE_REQUIRED', 'Sign your documents first.');
    }
    if (open) Object.assign(open, { clockOut: at, clockOutReceivedAt: at });
    else entries.push(newEntry(`e-${nextId++}`, u.id, at));
    const result: PunchResult = { staffName: u.name, action: open ? 'out' : 'in', at };
    if (id) {
      punched.set(id, { staffId: u.id, result });
      offline.remember(id);
    }
    return result;
  }

  function authUser(req: ApiRequest): MockUser {
    const u = users.find((x) => tokenFor(x) === req.token);
    if (!u) throw new ApiError(401, 'UNAUTHORIZED', 'Please log in.');
    if (!u.active) throw new ApiError(401, 'ACCOUNT_DISABLED', 'This account has been disabled.');
    return u;
  }

  function requireStaff(req: ApiRequest): MockUser {
    const u = authUser(req);
    if (u.role !== 'staff') throw new ApiError(403, 'FORBIDDEN', 'Staff only.');
    return u;
  }

  function requireOwner(req: ApiRequest): MockUser {
    const u = authUser(req);
    if (u.role !== 'owner') throw new ApiError(403, 'FORBIDDEN', 'Owner access required.');
    return u;
  }

  const invalid = (message: string) => new ApiError(400, 'VALIDATION_ERROR', message);
  const notFound = () => new ApiError(404, 'NOT_FOUND', 'Not found.');

  function checkEmail(email: string, exceptId?: string): void {
    if (users.some((u) => u.id !== exceptId && u.email.toLowerCase() === email.toLowerCase())) {
      throw new ApiError(409, 'EMAIL_TAKEN', 'A user with this email already exists.');
    }
  }

  function checkShift(s: Shift): Shift {
    if (!users.some((u) => u.id === s.staffId && u.role === 'staff')) throw invalid('Unknown staff member.');
    if (!(Date.parse(s.end) > Date.parse(s.start))) throw invalid('End must be after start.');
    return s;
  }

  /** Routes with an :id. All of them are owner only. */
  function handleItem(req: ApiRequest, resource: string, id: string, action?: string): unknown {
    requireOwner(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const route = `${req.method} ${resource}${action ? `/${action}` : ''}`;

    if (route === 'DELETE devices') {
      const d = devices.find((x) => x.id === id);
      if (!d) throw notFound();
      d.revoked = true;
      return undefined;
    }
    if (route === 'PUT shifts' || route === 'DELETE shifts') {
      const existing = shifts.find((x) => x.id === id);
      if (!existing) throw notFound();
      if (req.method === 'DELETE') {
        shifts = shifts.filter((x) => x !== existing);
        return undefined;
      }
      const next = checkShift({ ...existing, ...(body as Partial<Shift>), id });
      return Object.assign(existing, next, { note: next.note || null });
    }

    const u = users.find((x) => x.id === id);
    if (!u) throw notFound();
    if (route === 'PUT staff') {
      const { name, email, active } = body as Partial<User>;
      if (active === false && u.role === 'owner') {
        throw new ApiError(400, 'CANNOT_DEACTIVATE_SELF', 'You cannot deactivate yourself.');
      }
      if (active === false && openEntry(id)) {
        throw new ApiError(400, 'STAFF_CLOCKED_IN', 'This staff member is clocked in.');
      }
      if (email !== undefined) checkEmail(email, id);
      if (name !== undefined) u.name = name;
      if (email !== undefined) u.email = email;
      if (active !== undefined) u.active = active;
      return publicUser(u);
    }
    if (route === 'PUT staff/pin') {
      if (!/^\d{4,6}$/.test(String(body.pin))) throw invalid('PIN must be 4 to 6 digits.');
      u.pin = String(body.pin);
      return undefined;
    }
    if (route === 'PUT staff/password') {
      if (String(body.newPassword ?? '').length < 8) throw invalid('Password must be at least 8 characters.');
      u.password = String(body.newPassword);
      u.session = (u.session ?? 0) + 1;
      return undefined;
    }
    throw notFound();
  }

  function handle(req: ApiRequest): unknown {
    const [path, search] = req.path.split('?');
    const query = new URLSearchParams(search);
    const inRange = (iso: string) => {
      const t = Date.parse(iso);
      const from = query.get('from');
      const to = query.get('to');
      return (!from || t >= Date.parse(from)) && (!to || t < Date.parse(to));
    };
    const bounds = {
      from: query.get('from') ?? '1970-01-01T00:00:00Z',
      to: query.get('to') ?? '2999-01-01T00:00:00Z',
    };
    /** An overnight entry belongs to every range it touches. */
    const touchesRange = (e: TimeEntry) =>
      Date.parse(e.clockIn) < Date.parse(bounds.to) &&
      (e.clockOut ? Date.parse(e.clockOut) : Date.now()) > Date.parse(bounds.from);
    const minutesOf = (e: TimeEntry) => (e.clockOut ? minutesInRange(e.clockIn, e.clockOut, bounds) : 0);
    const account = /^\/staff\/([^/]+)/.exec(path);
    if (account && req.method !== 'GET') {
      const owner = requireOwner(req);
      const target = users.find((u) => u.id === decodeURIComponent(account[1]));
      if (target?.role === 'owner' && target !== owner) {
        throw new ApiError(403, 'CANNOT_CHANGE_OWNER', 'Another owner cannot be changed.');
      }
    }
    const answered = people.handle(req);
    if (answered) return answered.value;
    if (/^\/(pay-settings|holidays|payroll)(\/|$)/.test(path) || /^\/staff\/[^/]+\/rates?$/.test(path)) {
      requireOwner(req);
      return payroll.handle(req.method, path, query, req.body);
    }
    const job = /^\/staff\/([^/]+)\/employment$/.exec(path);
    if (job && (req.method === 'GET' || req.method === 'PUT')) {
      requireOwner(req);
      return documents.employment(req.method, decodeURIComponent(job[1]), req.body);
    }
    const toPublish = /^\/documents\/([^/]+)$/.exec(path);
    if (toPublish && req.method === 'PUT') {
      requireOwner(req);
      return documents.publish(decodeURIComponent(toPublish[1]), req.body as object);
    }
    const toSign = /^\/me\/documents\/([^/]+)\/sign$/.exec(path);
    if (toSign && req.method === 'POST') {
      return documents.sign(requireStaff(req), decodeURIComponent(toSign[1]), req.body as object);
    }
    const item = /^\/(staff|shifts|devices)\/([^/]+)(?:\/(pin|password))?$/.exec(path);
    if (item && req.method !== 'POST') return handleItem(req, item[1], decodeURIComponent(item[2]), item[3]);
    const decision = /^\/punch-issues\/([^/]+)\/(approve|reject)$/.exec(path);
    if (decision && req.method === 'POST') {
      const owner = requireOwner(req);
      const { action } = (req.body ?? {}) as { action?: PunchAction };
      return offline.decide(decodeURIComponent(decision[1]), decision[2] as 'approve' | 'reject', owner.name, action);
    }
    const request = /^\/(corrections|leave)\/([^/]+)\/(approve|reject)$/.exec(path);
    if (request && req.method === 'POST') {
      const owner = requireOwner(req);
      const id = decodeURIComponent(request[2]);
      const decision = request[3] as 'approve' | 'reject';
      if (request[1] === 'leave') return requests.decideLeave(id, decision, owner.name);
      const { replaceEntryIds } = (req.body ?? {}) as { replaceEntryIds?: string[] };
      return requests.decideCorrection(id, decision, owner.name, replaceEntryIds);
    }
    const key = `${req.method} ${path}`;

    switch (key) {
      case 'POST /auth/login': {
        const { email, password } = (req.body ?? {}) as { email?: string; password?: string };
        if (!email || !password) {
          throw new ApiError(400, 'VALIDATION_ERROR', 'Email and password are required.');
        }
        const address = email.trim().toLowerCase();
        const now = Date.now();
        const failures = loginFailures.get(address) ?? [];
        // Checked before the password, so the right one is refused too.
        if (loginLock(address)) {
          throw new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Too many attempts.');
        }
        const u = users.find((x) => x.email.toLowerCase() === address);
        if (people.isWaiting(address, password)) {
          throw new ApiError(401, 'APPROVAL_PENDING', 'Waiting for an owner to approve.');
        }
        if (!u || u.password !== password) {
          loginFailures.set(address, [...failures, now]);
          throw new ApiError(401, 'INVALID_CREDENTIALS', 'Wrong email or password.');
        }
        if (!u.active) throw new ApiError(401, 'ACCOUNT_DISABLED', 'This account has been disabled.');
        return { token: tokenFor(u), user: { id: u.id, name: u.name, role: u.role } };
      }
      case 'GET /me':
        return publicUser(authUser(req));
      case 'GET /staff':
        requireOwner(req);
        return users.map(publicUser);
      case 'POST /staff': {
        requireOwner(req);
        const { name, email, password } = (req.body ?? {}) as Record<string, string | undefined>;
        if (!name || !email || !password || password.length < 8) throw invalid('Name, email and password are required.');
        checkEmail(email);
        const created: MockUser = { id: `u-new-${nextId++}`, name, email, password, role: 'staff', active: true };
        users.push(created);
        return publicUser(created);
      }
      case 'PUT /me/password': {
        const u = authUser(req);
        const { currentPassword, newPassword } = (req.body ?? {}) as Record<string, string | undefined>;
        people.checkOwnPassword(u, currentPassword);
        if (!newPassword || newPassword.length < 8) throw invalid('Password must be at least 8 characters.');
        u.password = newPassword;
        return undefined;
      }
      case 'GET /me/clock-status': {
        const open = openEntry(authUser(req).id);
        return { clockedIn: open !== undefined, since: open?.clockIn ?? null };
      }
      case 'GET /me/entries': {
        const { id } = authUser(req);
        return entries.filter((e) => e.userId === id && touchesRange(e));
      }
      case 'GET /shifts': {
        const u = authUser(req);
        const staffId = u.role === 'owner' ? query.get('staffId') : u.id;
        return shifts.filter((s) => (!staffId || s.staffId === staffId) && inRange(s.start));
      }
      case 'POST /shifts': {
        requireOwner(req);
        const body = req.body as Omit<Shift, 'id'>;
        const shift = checkShift({ ...body, id: `s-new-${nextId++}`, note: body.note || null });
        shifts.push(shift);
        return shift;
      }
      case 'POST /shifts/bulk':
      case 'POST /shifts/copy-week':
      case 'POST /shifts/bulk-update':
      case 'POST /shifts/bulk-delete': {
        requireOwner(req);
        const { result, next } = mockBulkShifts(path, req.body, shifts, users, () => `s-new-${nextId++}`);
        if (!result.preview) shifts = next;
        return result;
      }
      case 'GET /timesheet': {
        requireOwner(req);
        const staffId = query.get('staffId');
        return users
          .filter((u) => u.role === 'staff' && (!staffId || u.id === staffId))
          .map((u) => {
            const own = entries.filter((e) => e.userId === u.id && touchesRange(e));
            // Open entries count as 0 until clock-out.
            return { staffId: u.id, name: u.name, entries: own, totalMinutes: own.reduce((n, e) => n + minutesOf(e), 0) };
          });
      }
      case 'GET /documents':
        requireOwner(req);
        return documents.list();
      case 'GET /signatures':
        requireOwner(req);
        return documents.signatures(query.get('staffId'));
      case 'GET /signatures/status':
        requireOwner(req);
        return documents.status();
      case 'GET /me/documents':
        return documents.mine(requireStaff(req));
      case 'GET /me/signatures':
        return documents.signatures(requireStaff(req).id);
      case 'GET /branding/logo':
        if (!logo) throw notFound();
        return logo;
      case 'PUT /settings/logo': {
        requireOwner(req);
        const { contentType, data } = (req.body ?? {}) as { contentType?: string; data?: string };
        const signature = LOGO_SIGNATURES[contentType ?? ''];
        if (!signature || !data?.startsWith(signature)) throw new ApiError(400, 'LOGO_INVALID', 'Not a PNG or JPEG.');
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        if (bytes.length > MAX_LOGO_BYTES) throw new ApiError(400, 'LOGO_TOO_LARGE', 'Logo is over 1 MB.');
        logo = new Blob([bytes], { type: contentType });
        return undefined;
      }
      case 'DELETE /settings/logo':
        requireOwner(req);
        logo = null;
        return undefined;
      case 'GET /devices':
        requireOwner(req);
        return devices;
      case 'POST /devices/pairing-code':
        requireOwner(req);
        return { code: MOCK_KIOSK.pairingCode, expiresAt: new Date(Date.now() + 10 * 60_000).toISOString() };
      case 'POST /devices/pair': {
        const { code, name } = (req.body ?? {}) as { code?: string; name?: string };
        if (!code || !name) throw new ApiError(400, 'VALIDATION_ERROR', 'Code and name are required.');
        if (code === MOCK_KIOSK.expiredCode) throw new ApiError(400, 'PAIRING_CODE_EXPIRED', 'Code expired.');
        if (code === MOCK_KIOSK.usedCode) throw new ApiError(400, 'PAIRING_CODE_USED', 'Code already used.');
        if (code !== MOCK_KIOSK.pairingCode) throw new ApiError(400, 'PAIRING_CODE_INVALID', 'Unknown code.');
        devices[0].revoked = false;
        // No key on plain HTTP, where the browser has no encryption. Online use still works.
        return offline
          .pinKey()
          .catch(() => undefined)
          .then((pinKey) => ({ deviceToken: MOCK_KIOSK.deviceToken, pinKey }));
      }
      case 'GET /punch-issues':
        requireOwner(req);
        return issues;
      case 'GET /corrections':
        requireOwner(req);
        return requests.listCorrections();
      case 'GET /leave':
        requireOwner(req);
        return requests.leave;
      case 'POST /kiosk/corrections':
      case 'POST /kiosk/leave': {
        requireDevice(req);
        const { staffId, pin, ...input } = (req.body ?? {}) as { staffId?: string; pin?: string };
        const u = checkPin(staffId, pin);
        return path === '/kiosk/leave'
          ? requests.fileLeave(u, input as LeaveInput)
          : requests.fileCorrection(u, input as CorrectionInput);
      }
      case 'GET /kiosk/config':
        requireDevice(req);
        return offline.pinKey().then((pinKey) => ({ pinKey, serverTime: new Date().toISOString() }));
      case 'POST /kiosk/punches/sync': {
        requireDevice(req);
        const body = req.body as SyncInput;
        return offline.sync(body).then((result) => {
          Object.assign(devices[0], { lastSyncAt: new Date().toISOString(), pendingCount: body.pendingCount });
          return result;
        });
      }
      case 'GET /kiosk/staff':
        requireDevice(req);
        return users.filter((u) => u.role === 'staff' && u.active).map(({ id, name }) => ({ id, name }));
      case 'GET /kiosk/who-is-in':
        requireDevice(req);
        return entries
          .filter((e) => !e.clockOut)
          .map((e) => ({ user: users.find((u) => u.id === e.userId)!, since: e.clockIn }))
          .filter(({ user }) => user.active)
          .map(({ user, since }) => ({ name: user.name, since }));
      case 'POST /kiosk/punch':
        requireDevice(req);
        return punch(req);
      default:
        throw new ApiError(404, 'NOT_FOUND', `Mock mode does not implement ${key} yet.`);
    }
  }

  return async (req) => {
    if (delayMs > 0) await sleep(delayMs);
    // Lets the browser's offline switch work in mock mode too.
    if (!navigator.onLine) throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server.');
    // Return copies so callers cannot mutate mock state.
    const result = await handle(req);
    return result === undefined || result instanceof Blob ? result : structuredClone(result);
  };
}
