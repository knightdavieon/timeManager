import { ApiError, type ApiRequest, type Transport } from './transport';
import type { User } from './types';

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
