import { EMPLOYMENT_TYPES } from '../documents';
import { newPunchId as uuid } from '../kiosk/pinCrypto';
import { MAX_NAME, MIN_PASSWORD } from '../limits';
import { PERSONAL_FIELDS, personalProblem } from '../personal';
import type { MockUser } from './mock';
import { ApiError, type ApiRequest } from './transport';
import type {
  Application,
  ApproveInput,
  Device,
  EmployeeLink,
  JoinInput,
  Locks,
  LoginLock,
  OwnerEvent,
  OwnerRow,
  PersonalDetails,
  UnlockRecord,
} from './types';

/** Links that exist from the start, because the mock forgets new ones when a link opens in another tab. */
export const MOCK_LINKS = {
  join: 'demo-join',
  owner: 'demo-owner',
  ownerEmail: 'nina@cafe.test',
  ownerCode: '246810',
} as const;

const LINK_MS = 72 * 3_600_000;
const WINDOW_MS = 15 * 60_000;
const MAX_OWN_PASSWORD = 5;
const MAX_MISMATCHES = 5;
const MAX_TAKEN_EMAILS = 10;
const MAX_INVALID_LINKS = 20;
const NO_DETAILS: PersonalDetails = { phone: null, address: null, emergencyName: null, emergencyPhone: null };

const invalid = (message: string) => new ApiError(400, 'VALIDATION_ERROR', message);
const notFound = () => new ApiError(404, 'NOT_FOUND', 'Not found.');
const decided = () => new ApiError(409, 'ALREADY_DECIDED', 'Already decided.');
const emailTaken = () => new ApiError(409, 'EMAIL_TAKEN', 'This email is already used.');
const tooMany = () => new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Too many attempts.');
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const iso = (ms: number) => new Date(ms).toISOString();

interface Invitation {
  id: string;
  token: string;
  code: string;
  name: string;
  email: string;
  by: string;
  expiresAt: number;
  mismatches: number;
  status: 'open' | 'accepted' | 'cancelled';
}

interface JoinLink {
  id: string;
  token: string;
  label: string | null;
  createdBy: string;
  createdAt: number;
  expiresAt: number;
  takenEmails: number;
  status: 'open' | 'waiting' | 'approved' | 'rejected' | 'cancelled';
  requestId?: string;
  sentAt?: string;
  /** Erased when rejected. */
  form?: JoinInput;
}

interface Sources {
  users: MockUser[];
  devices: Device[];
  /** Whether to start with a waiting person and an open link of each kind. */
  seed: boolean;
  authUser: (req: ApiRequest) => MockUser;
  requireOwner: (req: ApiRequest) => MockUser;
  tabletLock: () => number | null;
  clearTablet: () => void;
  loginLock: (email: string) => Pick<LoginLock, 'scope' | 'wrongTries'> & { until: number } | null;
  clearLogin: (email: string) => void;
  /** Saves the job details and the rate of a new account. */
  setJob: (staffId: string, job: ApproveInput) => void;
}

/** Owners, locks, employee links and personal details. In memory only, like the rest of the mock. */
export function createMockPeople(sources: Sources) {
  const { users, devices, seed, authUser, requireOwner } = sources;
  const removed = new Set<string>();
  const history: OwnerEvent[] = [];
  const unlocks: UnlockRecord[] = [];
  const personal = new Map<string, PersonalDetails>();
  const wrongOwnPasswords = new Map<string, number[]>();
  const invitations: Invitation[] = [];
  const links: JoinLink[] = [];
  let invalidLinks: number[] = [];
  let nextId = 1;

  if (seed) {
    const now = Date.now();
    personal.set('u-staff', {
      phone: '0917 555 0101',
      address: '12 Mabini St, Manila',
      emergencyName: 'Rosa Staff',
      emergencyPhone: '0917 555 0102',
    });
    invitations.push({
      id: 'inv-nina',
      token: MOCK_LINKS.owner,
      code: MOCK_LINKS.ownerCode,
      name: 'Nina New',
      email: MOCK_LINKS.ownerEmail,
      by: 'Olivia Owner',
      expiresAt: now + LINK_MS,
      mismatches: 0,
      status: 'open',
    });
    history.push({ at: iso(now), action: 'invited', by: 'Olivia Owner', name: 'Nina New', email: MOCK_LINKS.ownerEmail });
    const link = { createdBy: 'Olivia Owner', createdAt: now - 3_600_000, expiresAt: now + LINK_MS - 3_600_000, takenEmails: 0 };
    links.push(
      { ...link, id: 'l-open', token: MOCK_LINKS.join, label: 'Evening barista', status: 'open' },
      {
        ...link,
        id: 'l-dina',
        token: 'demo-sent',
        label: 'Dina, barista',
        status: 'waiting',
        requestId: 'r-dina',
        sentAt: iso(now - 1_800_000),
        form: {
          token: 'demo-sent',
          requestId: 'r-dina',
          name: 'Dina Dizon',
          email: 'dina@cafe.test',
          password: 'dina1234',
          pin: '2468',
          phone: '0917 555 0199',
          address: '8 Rizal Ave, Quezon City',
          emergencyName: 'Lorna Dizon',
          emergencyPhone: '+63 917 555 0188',
        },
      },
    );
  }

  const isMain = (u: MockUser) => u === users.find((x) => x.role === 'owner');
  const isOpen = (x: Invitation | JoinLink) => x.status === 'open' && x.expiresAt > Date.now();
  const record = (action: string, by: string | null, who: { name: string; email: string }) =>
    void history.push({ at: iso(Date.now()), action, by, name: who.name, email: who.email });

  const emailUsed = (email: string) =>
    users.some((u) => same(u.email, email)) ||
    invitations.some((i) => isOpen(i) && same(i.email, email)) ||
    links.some((l) => l.status === 'waiting' && same(l.form!.email, email));

  function requireMain(req: ApiRequest): MockUser {
    const u = requireOwner(req);
    if (!isMain(u)) throw new ApiError(403, 'NOT_MAIN_OWNER', 'Main owner only.');
    return u;
  }

  function checkOwnPassword(u: MockUser, password: unknown): void {
    const now = Date.now();
    const wrong = (wrongOwnPasswords.get(u.id) ?? []).filter((t) => now - t < WINDOW_MS);
    if (wrong.length >= MAX_OWN_PASSWORD) throw tooMany();
    if (password !== u.password) {
      wrongOwnPasswords.set(u.id, [...wrong, now]);
      throw new ApiError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect.');
    }
  }

  /** Finds a link that still works, or says why it does not. */
  function findLink<T extends Invitation | JoinLink>(list: T[], token: unknown): T {
    const found = list.find((x) => x.token === token);
    if (!found) {
      const now = Date.now();
      invalidLinks = invalidLinks.filter((t) => now - t < WINDOW_MS);
      if (invalidLinks.length >= MAX_INVALID_LINKS) throw tooMany();
      invalidLinks.push(now);
      throw new ApiError(404, 'LINK_INVALID', 'This link is not valid.');
    }
    if (found.status === 'cancelled') throw new ApiError(410, 'LINK_CANCELLED', 'This link was cancelled.');
    if (found.status !== 'open') throw new ApiError(410, 'LINK_USED', 'This link was already used.');
    if (!isOpen(found)) throw new ApiError(410, 'LINK_EXPIRED', 'This link has expired.');
    return found;
  }

  const ownerRows = (): OwnerRow[] => [
    ...users
      .filter((u) => u.role === 'owner')
      .map(
        (u): OwnerRow => ({
          id: u.id,
          name: u.name,
          email: u.email,
          status: isMain(u) ? 'main' : removed.has(u.id) ? 'removed' : 'co_owner',
          invitationId: null,
          expiresAt: null,
        }),
      ),
    ...invitations
      .filter((i) => i.status === 'open')
      .map(
        (i): OwnerRow => ({
          id: i.id,
          name: i.name,
          email: i.email,
          status: 'invited',
          invitationId: i.id,
          expiresAt: iso(i.expiresAt),
        }),
      ),
  ];

  function invite(req: ApiRequest) {
    const owner = requireMain(req);
    const { name, email, password } = (req.body ?? {}) as Record<string, string | undefined>;
    checkOwnPassword(owner, password);
    if (!name?.trim() || !email?.trim()) throw invalid('A name and an email are required.');
    const person = users.find((u) => same(u.email, email));
    if (person && removed.has(person.id)) throw new ApiError(409, 'OWNER_REMOVED', 'Restore this owner instead.');
    if (emailUsed(email)) throw emailTaken();
    const invitation: Invitation = {
      id: `inv-${nextId++}`,
      token: uuid(),
      code: String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0'),
      name: name.trim(),
      email: email.trim(),
      by: owner.name,
      expiresAt: Date.now() + LINK_MS,
      mismatches: 0,
      status: 'open',
    };
    invitations.push(invitation);
    record('invited', owner.name, invitation);
    const { id, token, code, expiresAt } = invitation;
    return { id, token, code, expiresAt: iso(expiresAt) };
  }

  function cancelInvitation(req: ApiRequest, id: string): void {
    const owner = requireMain(req);
    const found = invitations.find((i) => i.id === id);
    if (!found) throw notFound();
    if (found.status === 'accepted') throw decided();
    if (found.status === 'cancelled') return;
    found.status = 'cancelled';
    record('cancelled', owner.name, found);
  }

  function accept(req: ApiRequest): void {
    const { token, email, code, password } = (req.body ?? {}) as Record<string, string | undefined>;
    const found = findLink(invitations, token);
    if (!password || password.length < MIN_PASSWORD) throw invalid('Password must be at least 8 characters.');
    if (!same(email ?? '', found.email) || code !== found.code) {
      found.mismatches++;
      if (found.mismatches >= MAX_MISMATCHES) {
        found.status = 'cancelled';
        record('cancelled', null, found);
      }
      throw new ApiError(400, 'INVITATION_MISMATCH', 'Wrong email or code.');
    }
    if (users.some((u) => same(u.email, found.email))) throw emailTaken();
    found.status = 'accepted';
    users.push({ id: `u-new-owner-${nextId++}`, name: found.name, email: found.email, password, role: 'owner', active: true });
    record('accepted', found.name, found);
  }

  function changeOwner(req: ApiRequest, id: string, change: string): void {
    const owner = requireMain(req);
    const person = users.find((u) => u.id === id && u.role === 'owner');
    if (!person) throw notFound();
    if (isMain(person)) throw new ApiError(403, 'CANNOT_CHANGE_OWNER', 'The main owner cannot be changed.');
    const { password, email } = (req.body ?? {}) as Record<string, string | undefined>;
    checkOwnPassword(owner, password);
    if (!same(email ?? '', person.email)) throw new ApiError(400, 'EMAIL_MISMATCH', 'The email does not match.');
    const remove = change === 'remove';
    if (removed.has(id) === remove) return;
    person.active = !remove;
    if (remove) {
      removed.add(id);
      // Old sessions stay ended, also after a restore.
      person.session = (person.session ?? 0) + 1;
      for (const i of invitations.filter((x) => isOpen(x) && x.by === person.name)) {
        i.status = 'cancelled';
        record('cancelled', owner.name, i);
      }
    } else removed.delete(id);
    record(remove ? 'removed' : 'restored', owner.name, person);
  }

  const locks = (): Locks => {
    const until = sources.tabletLock();
    return {
      tablets:
        until === null
          ? []
          : devices.filter((d) => !d.revoked).map((d) => ({ deviceId: d.id, name: d.name, lockedUntil: iso(until) })),
      logins: users
        .filter((u) => u.active)
        .flatMap(({ id, name, email }) => {
          const lock = sources.loginLock(email);
          if (!lock) return [];
          const { scope, wrongTries } = lock;
          return [{ userId: id, name, email, scope, lockedUntil: iso(lock.until), wrongTries }];
        }),
    };
  };

  function unlock(req: ApiRequest): { unlocked: boolean } {
    const owner = requireOwner(req);
    const { deviceId, userId } = (req.body ?? {}) as { deviceId?: string; userId?: string };
    const tablet = locks().tablets.find((t) => t.deviceId === deviceId);
    const login = locks().logins.find((l) => l.userId === userId);
    if (!tablet && !login) return { unlocked: false };
    if (tablet) sources.clearTablet();
    else sources.clearLogin(login!.email);
    unlocks.push({
      at: iso(Date.now()),
      by: owner.name,
      kind: tablet ? 'tablet' : 'login',
      name: (tablet ?? login)!.name,
    });
    return { unlocked: true };
  }

  const linkRow = (l: JoinLink): EmployeeLink => ({
    id: l.id,
    label: l.label,
    createdBy: l.createdBy,
    createdAt: iso(l.createdAt),
    expiresAt: iso(l.expiresAt),
    status: l.status === 'open' && !isOpen(l) ? 'expired' : l.status,
  });

  function createLink(req: ApiRequest) {
    const owner = requireOwner(req);
    const now = Date.now();
    const link: JoinLink = {
      id: `l-${nextId++}`,
      token: uuid(),
      label: (req.body as { label?: string } | undefined)?.label?.trim() || null,
      createdBy: owner.name,
      createdAt: now,
      expiresAt: now + LINK_MS,
      takenEmails: 0,
      status: 'open',
    };
    links.push(link);
    return { id: link.id, token: link.token, expiresAt: iso(link.expiresAt) };
  }

  function cancelLink(req: ApiRequest, id: string): void {
    requireOwner(req);
    const link = links.find((l) => l.id === id);
    if (!link) throw notFound();
    if (link.form || link.status === 'approved' || link.status === 'rejected') throw decided();
    link.status = 'cancelled';
  }

  function join(req: ApiRequest): void {
    const body = { ...(req.body as JoinInput) };
    const sent = links.find((l) => l.token === body.token && l.requestId && l.requestId === body.requestId);
    if (sent) return;
    const link = findLink(links, body.token);
    if (!body.requestId) throw invalid('A requestId is required.');
    const name = body.name?.trim();
    if (!name || name.length > MAX_NAME || !/^\S+@\S+$/.test(body.email?.trim() ?? '')) throw invalid('Check the name and email.');
    if ((body.password ?? '').length < MIN_PASSWORD || !/^\d{4,6}$/.test(body.pin ?? '')) throw invalid('Check the password and PIN.');
    for (const { key } of PERSONAL_FIELDS) {
      const value = body[key]?.trim();
      if (!value || personalProblem(key, value)) throw invalid(`Check ${key}.`);
    }
    if (emailUsed(body.email)) {
      link.takenEmails++;
      if (link.takenEmails >= MAX_TAKEN_EMAILS) link.status = 'cancelled';
      throw emailTaken();
    }
    Object.assign(link, { status: 'waiting', requestId: body.requestId, sentAt: iso(Date.now()), form: body });
  }

  const applications = (): Application[] =>
    links
      .filter((l) => l.status === 'waiting')
      .map((l) => {
        const { name, email, phone, address, emergencyName, emergencyPhone } = l.form!;
        return { id: l.id, label: l.label, name, email, phone, address, emergencyName, emergencyPhone, sentAt: l.sentAt! };
      });

  function decide(req: ApiRequest, id: string, decision: string): unknown {
    requireOwner(req);
    const link = links.find((l) => l.id === id && l.sentAt);
    if (!link) throw notFound();
    if (link.status !== 'waiting') throw decided();
    const form = link.form!;
    if (decision === 'reject') {
      link.status = 'rejected';
      link.form = undefined;
      return undefined;
    }
    const job = (req.body ?? {}) as ApproveInput;
    if (
      !job.position?.trim() ||
      !/^\d{4}-\d{2}-\d{2}$/.test(job.startDate ?? '') ||
      !EMPLOYMENT_TYPES.includes(job.employmentType) ||
      !(Number.isInteger(job.dailyRate) && job.dailyRate > 0)
    ) {
      throw invalid('All job details are required.');
    }
    if (users.some((u) => same(u.email, form.email))) throw emailTaken();
    const { name, email, password, pin, phone, address, emergencyName, emergencyPhone } = form;
    const user: MockUser = { id: `u-joined-${nextId++}`, name, email, password, pin, role: 'staff', active: true };
    users.push(user);
    personal.set(user.id, { phone, address, emergencyName, emergencyPhone });
    sources.setJob(user.id, job);
    link.status = 'approved';
    link.form = undefined;
    return { id: user.id, name, email, role: user.role, active: true };
  }

  function savePersonal(id: string, body: unknown): PersonalDetails {
    const saved = { ...NO_DETAILS };
    for (const { key } of PERSONAL_FIELDS) {
      const value = (body as Partial<PersonalDetails> | undefined)?.[key]?.trim() || null;
      if (value && personalProblem(key, value)) throw invalid(`Check ${key}.`);
      saved[key] = value;
    }
    personal.set(id, saved);
    return saved;
  }

  return {
    checkOwnPassword,

    /** True for the right password of someone still waiting for approval. */
    isWaiting: (email: string, password: string) =>
      links.some((l) => l.status === 'waiting' && same(l.form!.email, email) && l.form!.password === password),

    /** Answers a v1.5 route, or returns null when the route is not one of them. */
    handle(req: ApiRequest): { value: unknown } | null {
      const path = req.path.split('?')[0];
      const answer = (value?: unknown) => ({ value });
      const details = /^\/staff\/([^/]+)\/personal$/.exec(path);
      if (details && (req.method === 'GET' || req.method === 'PUT')) {
        requireOwner(req);
        const id = decodeURIComponent(details[1]);
        if (!users.some((u) => u.id === id)) throw notFound();
        return answer(req.method === 'PUT' ? savePersonal(id, req.body) : (personal.get(id) ?? NO_DETAILS));
      }
      const item = /^\/(owner-invitations|owners|employee-links|applications)\/([^/]+)(?:\/(remove|restore|approve|reject))?$/.exec(path);
      if (item) {
        const id = decodeURIComponent(item[2]);
        switch (`${req.method} ${item[1]}${item[3] ? `/${item[3]}` : ''}`) {
          case 'DELETE owner-invitations':
            return answer(cancelInvitation(req, id));
          case 'POST owners/remove':
          case 'POST owners/restore':
            return answer(changeOwner(req, id, item[3]));
          case 'DELETE employee-links':
            return answer(cancelLink(req, id));
          case 'POST applications/approve':
          case 'POST applications/reject':
            return answer(decide(req, id, item[3]));
        }
      }
      switch (`${req.method} ${path}`) {
        case 'GET /owners':
          requireOwner(req);
          return answer(ownerRows());
        case 'GET /owners/history':
          requireOwner(req);
          return answer(history);
        case 'POST /owner-invitations':
          return answer(invite(req));
        case 'POST /owner-invitations/accept':
          return answer(accept(req));
        case 'POST /links/check': {
          const { token } = (req.body ?? {}) as { token?: string };
          findLink<Invitation | JoinLink>([...invitations, ...links], token);
          return answer();
        }
        case 'GET /locks':
          requireOwner(req);
          return answer(locks());
        case 'POST /locks/unlock':
          return answer(unlock(req));
        case 'GET /unlocks':
          requireOwner(req);
          return answer(unlocks);
        case 'POST /employee-links':
          return answer(createLink(req));
        case 'GET /employee-links':
          requireOwner(req);
          return answer(links.map(linkRow));
        case 'POST /join':
          return answer(join(req));
        case 'GET /applications':
          requireOwner(req);
          return answer(applications());
        case 'GET /me/personal':
          return answer(personal.get(authUser(req).id) ?? NO_DETAILS);
        default:
          return null;
      }
    },
  };
}
