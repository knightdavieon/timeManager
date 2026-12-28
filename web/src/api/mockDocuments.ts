import { DOCUMENT_NAMES, EMPLOYMENT_TYPES, unfilledBrackets, unknownFillIns } from '../documents';
import { MAX_SIGNATURE_BYTES } from '../limits';
import { addDays, crossesMidnight, manilaDay, manilaToUtc } from '../time';
import { STARTING_TEXTS } from './mockDocumentTexts';
import { ApiError } from './transport';
import type {
  DocumentType,
  Employment,
  MyDocument,
  OwnerDocument,
  PublishInput,
  PunchIssue,
  Shift,
  SignatureStatus,
  SignedDocument,
  SignInput,
  TimeEntry,
} from './types';

const TYPES: DocumentType[] = ['contract', 'nda'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PNG_START = 'iVBORw0KGgo';
/** An overnight entry stays open this long after its shift ends. */
const GRACE_MS = 60 * 60_000;

const invalid = (message: string) => new ApiError(400, 'VALIDATION_ERROR', message);
const notFound = () => new ApiError(404, 'NOT_FOUND', 'Not found.');

interface Person {
  id: string;
  name: string;
}

interface Version extends OwnerDocument {
  publishedAt: string;
  requireResign: boolean;
}

interface Sources {
  /** Everyone who clocks in, also inactive people. */
  staff: () => (Person & { active: boolean })[];
  shifts: () => Shift[];
  entries: TimeEntry[];
  issues: PunchIssue[];
  rateOn: (staffId: string, date: string) => number | undefined;
}

/** A punch by this person. One that went straight into the entries has only a time. */
type OwnPunch = Pick<PunchIssue, 'staffId' | 'punchedAt'> &
  Partial<Pick<PunchIssue, 'action' | 'reason' | 'status' | 'decidedAt'>>;

/** Documents and signing. In memory only, like the rest of the mock. */
export function createMockDocuments({ staff, shifts, entries, issues, rateOn }: Sources) {
  const versions: Record<DocumentType, Version[]> = { contract: [], nda: [] };
  const employment = new Map<string, Employment>();
  const signed: SignedDocument[] = [];
  const now = () => new Date().toISOString();

  const jobOf = (staffId: string): Employment =>
    employment.get(staffId) ?? { position: null, startDate: null, employmentType: null };

  /** The version in force at that time, and the oldest one a signature still counts for. */
  function inForce(type: DocumentType, at: string) {
    const published = versions[type].filter((v) => v.publishedAt <= at);
    const oldest = published.filter((v) => v.requireResign).at(-1)?.version ?? 1;
    return { current: published.at(-1), oldest };
  }

  const isSigned = (staffId: string, type: DocumentType, at: string) =>
    signed.some(
      (s) => s.staffId === staffId && s.type === type && s.signedAt <= at && s.version >= inForce(type, at).oldest,
    );

  const lastSigned = (staffId: string, type: DocumentType) =>
    signed.filter((s) => s.staffId === staffId && s.type === type).at(-1);

  function details(person: Person): Record<string, string | null> {
    const { position, startDate, employmentType } = jobOf(person.id);
    const today = manilaDay(new Date());
    const rate = rateOn(person.id, startDate && startDate > today ? startDate : today);
    return {
      name: person.name,
      position,
      startDate:
        startDate &&
        new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', dateStyle: 'long' }).format(new Date(`${startDate}T00:00:00Z`)),
      employmentType,
      dailyRate: rate === undefined ? null : (rate / 100).toFixed(2),
    };
  }

  function mine(person: Person, type: DocumentType): MyDocument {
    const doc = inForce(type, now()).current;
    if (!doc) {
      const title = DOCUMENT_NAMES[type];
      return { type, title, text: '', version: 0, revision: '0', missing: [], status: 'unpublished', signedAt: null };
    }
    const values = details(person);
    const used = Object.keys(values).filter((f) => doc.text.includes(`{{${f}}}`));
    const done = isSigned(person.id, type, now());
    return {
      type,
      title: doc.title,
      // A function, so a "$" in a name is not read as a pattern.
      text: used.reduce((text, f) => text.replaceAll(`{{${f}}}`, () => values[f] ?? 'not set yet'), doc.text),
      version: doc.version,
      revision: JSON.stringify([doc.version, ...used.map((f) => values[f])]),
      missing: used.filter((f) => !values[f]),
      status: done ? 'signed' : 'to_sign',
      signedAt: done ? lastSigned(person.id, type)!.signedAt : null,
    };
  }

  function typeOf(type: string): DocumentType {
    if (!TYPES.includes(type as DocumentType)) throw notFound();
    return type as DocumentType;
  }

  /** When the server would close a forgotten clock-out for a clock in at that time. */
  function dueToClose(staffId: string, at: string): number {
    const overnight = shifts().find(
      (s) =>
        s.staffId === staffId &&
        crossesMidnight(s.start, s.end) &&
        manilaDay(s.start) === manilaDay(at) &&
        s.end > at,
    );
    if (overnight) return Date.parse(overnight.end) + GRACE_MS;
    return Date.parse(manilaToUtc(addDays(manilaDay(at), 1), '00:00'));
  }

  const mustSign = (staffId: string, at: string) =>
    TYPES.every((type) => inForce(type, at).current) && TYPES.some((type) => !isSigned(staffId, type, at));

  /** The person's own punches before that time, oldest first: held or decided ones, and times in their entries. */
  function punchesBefore(staffId: string, at: string): OwnPunch[] {
    // For these two reasons it may have been anyone.
    const own: OwnPunch[] = issues.filter(
      (i) => i.staffId === staffId && i.reason !== 'WRONG_PIN' && i.reason !== 'UNKNOWN_KEY',
    );
    const known = new Set(own.map((i) => Date.parse(i.punchedAt)));
    const recorded = entries
      .filter((e) => e.userId === staffId)
      // Times from a correction have no received time: they are not punches.
      .flatMap((e) => [e.clockInReceivedAt && e.clockIn, e.clockOutReceivedAt && e.clockOut])
      .filter((time) => time !== null)
      // An approved punch is in both lists.
      .filter((time) => !known.has(Date.parse(time)))
      .map((punchedAt) => ({ staffId, punchedAt }));
    return [...own, ...recorded]
      .filter((p) => Date.parse(p.punchedAt) < Date.parse(at))
      .sort((a, b) => Date.parse(a.punchedAt) - Date.parse(b.punchedAt));
  }

  /**
   * Until when the last of these punches holds the next one, or null if it does not. It must be open, or have
   * been open at `openAt` when that is given. An unanswered punch passes on the limit of the one before it.
   */
  function holdsUntil(punches: OwnPunch[], openAt?: string): number | null {
    const last = punches.at(-1);
    if (!last?.reason || last.action === 'out') return null;
    const decidedLater = openAt && last.decidedAt && Date.parse(last.decidedAt) > Date.parse(openAt);
    if (last.status !== 'open' && !decidedLater) return null;
    if (last.reason === 'NOT_SIGNED') return dueToClose(last.staffId, last.punchedAt);
    if (last.reason !== 'NO_ACTION') return null;
    const passedOn = holdsUntil(punches.slice(0, -1), last.punchedAt);
    if (passedOn !== null && Date.parse(last.punchedAt) < passedOn) return passedOn;
    return mustSign(last.staffId, last.punchedAt) ? dueToClose(last.staffId, last.punchedAt) : null;
  }

  return {
    list: (): OwnerDocument[] =>
      TYPES.map((type) => {
        const doc = versions[type].at(-1);
        if (!doc) return { type, title: DOCUMENT_NAMES[type], text: STARTING_TEXTS[type], version: 0, publishedAt: null };
        const { requireResign: _, ...shown } = doc;
        return shown;
      }),

    publish(name: string, body: Partial<PublishInput>): OwnerDocument {
      const type = typeOf(name);
      const { title, text, requireResign } = body ?? {};
      if (!title?.trim() || !text?.trim() || typeof requireResign !== 'boolean') throw invalid('A title and text are required.');
      const problems = [...unfilledBrackets(`${title}\n${text}`), ...unknownFillIns(`${title}\n${text}`)];
      if (problems.length) throw invalid(`Fill in or remove: ${problems.join(', ')}`);
      const saved = { type, title, text, version: versions[type].length + 1, publishedAt: now() };
      versions[type].push({ ...saved, requireResign });
      return saved;
    },

    employment(method: string, staffId: string, body: unknown): Employment {
      if (!staff().some((s) => s.id === staffId)) throw notFound();
      if (method === 'GET') return jobOf(staffId);
      const { position, startDate, employmentType } = (body ?? {}) as Partial<Employment>;
      if (startDate && !DAY.test(startDate)) throw invalid('The start date is not a date.');
      if (employmentType && !EMPLOYMENT_TYPES.includes(employmentType)) throw invalid('Unknown employment type.');
      const saved: Employment = {
        position: position?.trim() || null,
        startDate: startDate || null,
        employmentType: employmentType || null,
      };
      employment.set(staffId, saved);
      return saved;
    },

    status: (): SignatureStatus[] =>
      staff()
        .filter((s) => s.active)
        .flatMap((s) =>
          TYPES.filter((type) => versions[type].length > 0).map((type) => {
            const last = lastSigned(s.id, type);
            return {
              staffId: s.id,
              staffName: s.name,
              type,
              status: isSigned(s.id, type, now()) ? ('signed' as const) : ('needs_to_sign' as const),
              version: last?.version ?? null,
              signedAt: last?.signedAt ?? null,
            };
          }),
        ),

    signatures: (staffId: string | null) => signed.filter((s) => !staffId || s.staffId === staffId),

    mine: (person: Person) => TYPES.map((type) => mine(person, type)),

    sign(person: Person, name: string, body: Partial<SignInput>): void {
      const doc = mine(person, typeOf(name));
      if (doc.status === 'unpublished') throw notFound();
      if (doc.status === 'signed') throw new ApiError(409, 'ALREADY_SIGNED', 'Already signed.');
      const { version, revision, fullName, address, signature } = body ?? {};
      if (!fullName?.trim() || !address?.trim()) throw invalid('A full name and address are required.');
      if (!signature?.startsWith(PNG_START) || (signature.length * 3) / 4 > MAX_SIGNATURE_BYTES) {
        throw invalid('The signature must be a PNG of at most 200 KB.');
      }
      if (version !== doc.version || revision !== doc.revision) {
        throw new ApiError(409, 'VERSION_CHANGED', 'The document changed.');
      }
      if (doc.missing.length) throw new ApiError(409, 'DETAILS_MISSING', `Not set: ${doc.missing.join(', ')}`);
      signed.push({
        id: `sig-${signed.length + 1}`,
        staffId: person.id,
        staffName: person.name,
        type: doc.type,
        version: doc.version,
        title: doc.title,
        text: doc.text,
        fullName: fullName.trim(),
        address: address.trim(),
        signature,
        signedAt: now(),
      });
    },

    /** Both documents were published by then, and this person had not signed one of them. */
    mustSign,

    /** Whether the person's last punch before `at` makes this one wait for the owner too. */
    holdsNext(staffId: string, at: string): boolean {
      const until = holdsUntil(punchesBefore(staffId, at));
      return until !== null && Date.parse(at) < until;
    },
  };
}
