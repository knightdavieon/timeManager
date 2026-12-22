import { ApiError, type ApiRequest, type Transport } from './transport';
import type { PunchResult, User } from './types';

/**
 * In-browser fake backend that follows API_CONTRACT.md for the endpoints
 * the UI uses so far. Data lives in memory and resets on page reload.
 * Demo credentials are fake and only exist in mock mode.
 */

interface MockUser extends User {
  password: string;
}

export const MOCK_CREDENTIALS = {
  owner: { email: 'owner@cafe.test', password: 'owner1234' },
  staff: { email: 'staff@cafe.test', password: 'staff1234' },
  inactive: { email: 'inactive@cafe.test', password: 'inactive1234' },
} as const;

/** Fake kiosk data. The pairing code is reusable here so the demo can be re-paired after a reload. */
export const MOCK_KIOSK = {
  pairingCode: '123456',
  pins: { 'u-staff': '1234', 'u-staff2': '5678' } as Record<string, string>,
  deviceToken: 'mock-device-token',
  revokedDeviceToken: 'mock-device-revoked',
} as const;

const MAX_PIN_FAILURES = 5;
const PIN_FAILURE_WINDOW_MS = 5 * 60_000;

function seedUsers(): MockUser[] {
  return [
    { id: 'u-owner', name: 'Olivia Owner', role: 'owner', active: true, ...MOCK_CREDENTIALS.owner },
    { id: 'u-staff', name: 'Sam Staff', role: 'staff', active: true, ...MOCK_CREDENTIALS.staff },
    { id: 'u-staff2', name: 'Bea Barista', role: 'staff', active: true, email: 'bea@cafe.test', password: 'bea12345' },
    { id: 'u-inactive', name: 'Ian Inactive', role: 'staff', active: false, ...MOCK_CREDENTIALS.inactive },
  ];
}

const TOKEN_PREFIX = 'mock-token-';

function publicUser(u: MockUser): User {
  const { id, name, email, role, active } = u;
  return { id, name, email, role, active };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function createMockTransport(options: { delayMs?: number } = {}): Transport {
  const delayMs = options.delayMs ?? 250;
  const users = seedUsers();
  /** staffId -> clock-in time */
  const clockedIn = new Map<string, string>();
  let pinFailures: number[] = [];

  function requireDevice(req: ApiRequest): void {
    if (req.deviceToken === MOCK_KIOSK.revokedDeviceToken) {
      throw new ApiError(401, 'DEVICE_REVOKED', 'This device has been revoked.');
    }
    if (req.deviceToken !== MOCK_KIOSK.deviceToken) {
      throw new ApiError(401, 'DEVICE_NOT_PAIRED', 'This device is not paired.');
    }
  }

  function punch(req: ApiRequest): PunchResult {
    const { staffId, pin } = (req.body ?? {}) as { staffId?: string; pin?: string };
    const now = Date.now();
    pinFailures = pinFailures.filter((t) => now - t < PIN_FAILURE_WINDOW_MS);
    if (pinFailures.length >= MAX_PIN_FAILURES) {
      throw new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Too many wrong PINs.');
    }
    const u = users.find((x) => x.id === staffId);
    if (u && !u.active) throw new ApiError(403, 'STAFF_INACTIVE', 'This staff member is inactive.');
    if (!u || !pin || MOCK_KIOSK.pins[u.id] !== pin) {
      pinFailures.push(now);
      throw new ApiError(401, 'INVALID_PIN', 'Wrong PIN.');
    }
    const at = new Date(now).toISOString();
    const action = clockedIn.has(u.id) ? 'out' : 'in';
    if (action === 'in') clockedIn.set(u.id, at);
    else clockedIn.delete(u.id);
    return { staffName: u.name, action, at };
  }

  function authUser(req: ApiRequest): MockUser {
    const id = req.token?.startsWith(TOKEN_PREFIX) ? req.token.slice(TOKEN_PREFIX.length) : null;
    const u = id ? users.find((x) => x.id === id) : undefined;
    if (!u) throw new ApiError(401, 'UNAUTHORIZED', 'Please log in.');
    if (!u.active) throw new ApiError(401, 'ACCOUNT_DISABLED', 'This account has been disabled.');
    return u;
  }

  function requireOwner(req: ApiRequest): MockUser {
    const u = authUser(req);
    if (u.role !== 'owner') throw new ApiError(403, 'FORBIDDEN', 'Owner access required.');
    return u;
  }

  function handle(req: ApiRequest): unknown {
    const path = req.path.split('?')[0];
    const key = `${req.method} ${path}`;

    switch (key) {
      case 'POST /auth/login': {
        const { email, password } = (req.body ?? {}) as { email?: string; password?: string };
        if (!email || !password) {
          throw new ApiError(400, 'VALIDATION_ERROR', 'Email and password are required.');
        }
        const u = users.find((x) => x.email.toLowerCase() === email.trim().toLowerCase());
        if (!u || u.password !== password) {
          throw new ApiError(401, 'INVALID_CREDENTIALS', 'Wrong email or password.');
        }
        if (!u.active) throw new ApiError(401, 'ACCOUNT_DISABLED', 'This account has been disabled.');
        return { token: TOKEN_PREFIX + u.id, user: { id: u.id, name: u.name, role: u.role } };
      }
      case 'GET /me':
        return publicUser(authUser(req));
      case 'GET /staff':
        requireOwner(req);
        return users.map(publicUser);
      case 'POST /devices/pair': {
        const { code, name } = (req.body ?? {}) as { code?: string; name?: string };
        if (!code || !name) throw new ApiError(400, 'VALIDATION_ERROR', 'Code and name are required.');
        // The contract names no error code for a bad pairing code; this one is mock-only.
        if (code !== MOCK_KIOSK.pairingCode) throw new ApiError(400, 'VALIDATION_ERROR', 'Pairing code not accepted.');
        return { deviceToken: MOCK_KIOSK.deviceToken };
      }
      case 'GET /kiosk/staff':
        requireDevice(req);
        return users.filter((u) => u.role === 'staff' && u.active).map(({ id, name }) => ({ id, name }));
      case 'GET /kiosk/who-is-in':
        requireDevice(req);
        return [...clockedIn].map(([id, since]) => ({ name: users.find((u) => u.id === id)!.name, since }));
      case 'POST /kiosk/punch':
        requireDevice(req);
        return punch(req);
      default:
        throw new ApiError(404, 'NOT_FOUND', `Mock mode does not implement ${key} yet.`);
    }
  }

  return async (req) => {
    if (delayMs > 0) await sleep(delayMs);
    // Return copies so callers cannot mutate mock state.
    const result = handle(req);
    return result === undefined ? undefined : structuredClone(result);
  };
}
