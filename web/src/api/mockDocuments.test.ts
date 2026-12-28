import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { unfilledBrackets, unknownFillIns } from '../documents';
import { encryptPin } from '../kiosk/pinCrypto';
import { manilaToUtc } from '../time';
import { createApi } from './client';
import { createMockTransport, MOCK_KIOSK } from './mock';
import type { DocumentType, SavedAction, SavedPunch } from './types';

const PNG = 'iVBORw0KGgoAAAA=';
const DAY = '2027-01-10';
const BEN = 'u-staff';
const PIN = MOCK_KIOSK.pins[BEN];

const refused = (code: string) => expect.objectContaining({ code });
const at = (time: string, day = DAY) => vi.setSystemTime(new Date(manilaToUtc(day, time)));

function server() {
  const transport = createMockTransport({ delayMs: 0, seedActivity: false });
  const as = (id: string) => createApi(transport, () => `mock-token-${id}`, () => MOCK_KIOSK.deviceToken);
  const owner = as('u-owner');
  const ben = as(BEN);
  let n = 0;
  const publish = (type: DocumentType, text = `${type} for {{name}}`, requireResign = false) =>
    owner.publishDocument(type, { title: type, text, requireResign });
  async function sign(type: DocumentType, api = ben) {
    const { version, revision } = (await api.myDocuments()).find((d) => d.type === type)!;
    await api.signDocument(type, { version, revision, fullName: 'Ben Cruz', address: 'Cebu', signature: PNG });
  }
  const punch = () => ben.punch(BEN, PIN, `online-${n++}`);
  async function saved(action: SavedAction, time: string, day = DAY, pin = PIN): Promise<SavedPunch> {
    const { pinKey } = await ben.kioskConfig();
    const punchedAt = manilaToUtc(day, time);
    return { id: `saved-${n++}`, staffId: BEN, action, punchedAt, pinKeyId: pinKey.id, encryptedPin: await encryptPin(pinKey, pin) };
  }
  const sync = (...punches: SavedPunch[]) =>
    ben.syncPunches({ sentAt: new Date().toISOString(), pendingCount: 0, punches });
  const issues = async () => (await owner.listPunchIssues()).map((i) => [i.action, i.reason, i.status]);
  return { owner, ben, bea: as('u-staff2'), publish, sign, punch, saved, sync, issues };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  at('07:00');
});
afterEach(() => {
  vi.useRealTimers();
});

describe('brackets and fill-ins', () => {
  it('finds each one once, and leaves known fill-ins alone', () => {
    expect(unfilledBrackets('[a] and [a], [b c]\n{{name}} [] ]x[')).toEqual(['[a]', '[b c]', '[]']);
    expect(unknownFillIns('{{name}} {{salary}} {{salary}} {{toString}} {{dailyRate}}')).toEqual(['{{salary}}', '{{toString}}']);
  });
});

describe('mock documents', () => {
  it('starts unpublished with the approved text, and refuses brackets and unknown fill-ins', async () => {
    const { owner, ben, publish } = server();
    const [contract, nda] = await owner.listDocuments();
    expect(contract).toMatchObject({ title: 'Employment Agreement', version: 0, publishedAt: null });
    expect(contract.text).toContain('[Café legal name]');
    expect(nda.text).toContain('2 years');
    await expect(publish('nda', nda.text)).rejects.toThrow('[Café legal name]');
    await expect(publish('nda', 'Pay {{salary}}')).rejects.toThrow('{{salary}}');
    expect((await ben.myDocuments()).map((d) => d.status)).toEqual(['unpublished', 'unpublished']);
    expect(await publish('nda')).toMatchObject({ version: 1 });
    expect(await publish('nda')).toMatchObject({ version: 2 });
  });

  it('fills in details, and lets only the document that lacks one wait', async () => {
    const { owner, ben, publish, sign } = server();
    await publish('contract', '{{position}} {{employmentType}} {{startDate}} {{dailyRate}}');
    await publish('nda');
    await owner.setRate(BEN, { dailyRate: 65000, effectiveFrom: '2027-01-16' });
    const [contract] = await ben.myDocuments();
    expect(contract.text).toBe('not set yet not set yet not set yet 600.00');
    expect(contract.missing).toEqual(['position', 'startDate', 'employmentType']);
    await expect(sign('contract')).rejects.toEqual(refused('DETAILS_MISSING'));
    await sign('nda');
    await owner.setEmployment(BEN, { position: 'Barista', startDate: '2027-01-16', employmentType: 'regular' });
    expect((await ben.myDocuments())[0]).toMatchObject({
      text: 'Barista regular January 16, 2027 650.00',
      missing: [],
    });
  });

  it('refuses a signature for text that changed, and a second one', async () => {
    const { owner, ben, bea, publish, sign } = server();
    await publish('contract', 'Rate {{dailyRate}}');
    const [{ version, revision }] = await ben.myDocuments();
    await owner.setRate(BEN, { dailyRate: 70000, effectiveFrom: DAY });
    const old = { version, revision, fullName: 'Ben', address: 'Cebu', signature: PNG };
    await expect(ben.signDocument('contract', old)).rejects.toEqual(refused('VERSION_CHANGED'));
    await expect(ben.signDocument('contract', { ...old, signature: 'R0lG' })).rejects.toEqual(refused('VALIDATION_ERROR'));
    await sign('contract');
    await expect(sign('contract')).rejects.toEqual(refused('ALREADY_SIGNED'));

    await owner.setRate(BEN, { dailyRate: 90000, effectiveFrom: DAY });
    await publish('contract', 'Second');
    expect(await ben.mySignatures()).toMatchObject([{ text: 'Rate 700.00', version: 1, fullName: 'Ben Cruz' }]);
    expect((await ben.myDocuments())[0].status).toBe('signed');
    expect(await bea.mySignatures()).toEqual([]);
    await expect(ben.listSignatures(BEN)).rejects.toMatchObject({ status: 403 });

    await publish('contract', 'Third', true);
    const status = (await owner.signatureStatus()).find((s) => s.staffId === BEN);
    expect(status).toMatchObject({ type: 'contract', status: 'needs_to_sign', version: 1 });
  });
});

describe('mock clock-in rule', () => {
  it('stops an unsigned clock in only once both are published, and never a clock out', async () => {
    const { publish, punch, sign } = server();
    await publish('nda');
    expect(await punch()).toMatchObject({ action: 'in' });
    await publish('contract');
    expect(await punch()).toMatchObject({ action: 'out' });
    await expect(punch()).rejects.toEqual(refused('SIGNATURE_REQUIRED'));
    await sign('contract');
    await expect(punch()).rejects.toEqual(refused('SIGNATURE_REQUIRED'));
    await sign('nda');
    expect(await punch()).toMatchObject({ action: 'in' });
  });

  it('holds an offline clock in and only the one punch after it', async () => {
    const { owner, ben, publish, sign, punch, saved, sync, issues } = server();
    await publish('nda');
    await publish('contract');
    at('08:00');
    const morning = await saved('in', '08:00');
    at('12:00');
    await sync(morning);
    await sync(morning);
    await sign('nda');
    await sign('contract');
    const lunch = ben.punch(BEN, PIN, 'lunch');
    await expect(lunch).rejects.toEqual(refused('PUNCH_HELD'));
    await expect(ben.punch(BEN, PIN, 'lunch')).rejects.toEqual(refused('PUNCH_HELD'));
    expect(await issues()).toEqual([
      ['in', 'NOT_SIGNED', 'open'],
      ['out', 'NOT_SIGNED', 'open'],
    ]);
    at('13:00');
    expect(await punch()).toMatchObject({ action: 'in' });
    at('17:00');
    expect(await punch()).toMatchObject({ action: 'out' });
    await owner.approvePunchIssue(morning.id);
    const [{ totalMinutes }] = await owner.timesheet({ staffId: BEN });
    expect(totalMinutes).toBe(480);
  });

  it('counts the time of the punch, and starts fresh the next day', async () => {
    const { publish, sign, punch, saved, sync, issues } = server();
    await publish('nda');
    await publish('contract');
    const early = await saved('in', '08:00');
    at('08:30');
    await sign('nda');
    await sign('contract');
    at('09:00');
    await sync(early);
    expect(await issues()).toEqual([['in', 'NOT_SIGNED', 'open']]);
    at('08:00', '2027-01-11');
    expect(await punch()).toMatchObject({ action: 'in' });
  });

  it('holds the end of an overnight shift until 60 minutes after it', async () => {
    const start = async () => {
      const s = server();
      at('07:00');
      await s.publish('nda');
      await s.publish('contract');
      await s.owner.createShift({ staffId: BEN, start: manilaToUtc(DAY, '22:00'), end: manilaToUtc('2027-01-11', '06:00') });
      at('23:00');
      await s.sync(await s.saved('in', '22:00'));
      return s;
    };
    const late = await start();
    at('06:10', '2027-01-11');
    await expect(late.punch()).rejects.toEqual(refused('PUNCH_HELD'));
    const later = await start();
    at('07:30', '2027-01-11');
    await expect(later.punch()).rejects.toEqual(refused('SIGNATURE_REQUIRED'));
  });
});

describe('mock rule for the punch after an unanswered one (PUNCH-1)', () => {
  const NEXT = '2027-01-11';

  /** Ben's 8:00 AM clock in is waiting, he signed at 8:30, and each of `times` is a punch with no answer. */
  async function waiting(...times: string[]) {
    const s = server();
    at('07:00');
    await s.publish('nda');
    await s.publish('contract');
    const morning = await s.saved('in', '08:00');
    at('08:30');
    await s.sign('nda');
    await s.sign('contract');
    const unanswered = [];
    for (const time of times) unanswered.push(await s.saved('unknown', time));
    at(times.at(-1) ?? '08:31');
    await s.sync(morning, ...unanswered);
    return { ...s, morning, unanswered };
  }
  const held = (punch: Promise<unknown>) => expect(punch).rejects.toEqual(refused('PUNCH_HELD'));

  it('holds the one punch after it, and the owner can put the day right', async () => {
    const { owner, punch, issues, morning, unanswered } = await waiting('13:00');
    at('17:00');
    await held(punch());
    expect(await issues()).toEqual([
      ['in', 'NOT_SIGNED', 'open'],
      ['unknown', 'NO_ACTION', 'open'],
      ['out', 'NOT_SIGNED', 'open'],
    ]);
    const evening = (await owner.listPunchIssues())[2];
    await owner.approvePunchIssue(morning.id);
    await owner.approvePunchIssue(evening.id);
    await owner.rejectPunchIssue(unanswered[0].id);
    expect((await owner.timesheet({ staffId: BEN }))[0].totalMinutes).toBe(540);
    at('08:00', NEXT);
    expect(await punch()).toMatchObject({ action: 'in' });
  });

  it('holds a saved answer too, once, and passes on from a saved clock in', async () => {
    const { punch, saved, sync, issues } = await waiting('12:00');
    const back = await saved('in', '13:00');
    const home = await saved('out', '17:00');
    at('17:30');
    await sync(back, home);
    await sync(back, home);
    expect((await issues()).slice(2)).toEqual([
      ['in', 'NOT_SIGNED', 'open'],
      ['out', 'NOT_SIGNED', 'open'],
    ]);
    expect(await punch()).toMatchObject({ action: 'in' });
  });

  it('passes the rule along several unanswered punches, until the end of the day', async () => {
    const { punch, issues } = await waiting('12:00', '13:00');
    at('17:00');
    await held(punch());
    expect(await issues()).toHaveLength(4);
    at('17:01');
    expect(await punch()).toMatchObject({ action: 'in' });

    const forgot = await waiting('12:00', '13:00');
    at('08:00', NEXT);
    expect(await forgot.punch()).toMatchObject({ action: 'in' });
  });

  it('keeps the time limit of the waiting clock in on an overnight shift', async () => {
    const night = async (...times: string[]) => {
      const s = server();
      at('07:00');
      await s.publish('nda');
      await s.publish('contract');
      await s.owner.createShift({ staffId: BEN, start: manilaToUtc(DAY, '22:00'), end: manilaToUtc(NEXT, '06:00') });
      const start = await s.saved('in', '22:00');
      at('22:30');
      await s.sign('nda');
      await s.sign('contract');
      const unanswered = [];
      for (const time of times) unanswered.push(await s.saved('unknown', time, NEXT));
      at(times.at(-1)!, NEXT);
      await s.sync(start, ...unanswered);
      return s;
    };
    const home = await night('02:00');
    at('06:10', NEXT);
    await held(home.punch());
    const later = await night('02:00', '06:30');
    at('07:30', NEXT);
    expect(await later.punch()).toMatchObject({ action: 'in' });
  });

  it('clocks out as normal once the clock in is approved, online or saved', async () => {
    const online = await waiting('13:00');
    await online.owner.approvePunchIssue(online.morning.id);
    at('17:00');
    expect(await online.punch()).toMatchObject({ action: 'out' });

    const offline = await waiting('13:00');
    await offline.owner.approvePunchIssue(offline.morning.id);
    at('17:00');
    await offline.sync(await offline.saved('out', '17:00'));
    expect(await offline.issues()).toHaveLength(2);
    expect((await offline.owner.timesheet({ staffId: BEN }))[0].totalMinutes).toBe(540);
  });

  it('stops when the owner answered "out" or rejected the unanswered punch', async () => {
    const answered = await waiting('13:00');
    const answer = answered.owner.approvePunchIssue(answered.unanswered[0].id, 'out');
    await expect(answer).rejects.toEqual(refused('PUNCH_CONFLICT'));
    at('17:00');
    expect(await answered.punch()).toMatchObject({ action: 'in' });

    const rejected = await waiting('13:00');
    at('15:00');
    await rejected.owner.rejectPunchIssue(rejected.unanswered[0].id);
    at('17:00');
    expect(await rejected.punch()).toMatchObject({ action: 'in' });
  });

  it('still holds after the clock in is rejected, but only if it was waiting at the unanswered punch', async () => {
    const after = await waiting('13:00');
    at('15:00');
    await after.owner.rejectPunchIssue(after.morning.id);
    at('17:00');
    await held(after.punch());
    at('17:01');
    expect(await after.punch()).toMatchObject({ action: 'in' });

    const before = await waiting();
    at('10:00');
    await before.owner.rejectPunchIssue(before.morning.id);
    at('13:00');
    await before.sync(await before.saved('unknown', '13:00'));
    at('17:00');
    expect(await before.punch()).toMatchObject({ action: 'in' });
  });

  it('does not take an approved correction for a punch', async () => {
    const { owner, ben, punch } = await waiting('13:00');
    const times = { clockIn: manilaToUtc(DAY, '14:00'), clockOut: manilaToUtc(DAY, '15:00') };
    at('16:00');
    await ben.requestCorrection(BEN, PIN, { date: DAY, ...times, reason: 'Forgot' });
    const [correction] = await owner.listCorrections();
    await owner.approveCorrection(correction.id, []);
    at('17:00');
    await held(punch());
  });

  it('does not count a wrong PIN, and changes nothing without a waiting clock in', async () => {
    const wrong = await waiting();
    at('13:00');
    await wrong.sync(await wrong.saved('unknown', '13:00', DAY, '0000'));
    expect((await wrong.issues())[1]).toEqual(['unknown', 'WRONG_PIN', 'open']);
    at('17:00');
    await held(wrong.punch());

    const s = server();
    at('07:00');
    await s.publish('nda');
    await s.publish('contract');
    await s.sign('nda');
    await s.sign('contract');
    at('13:00');
    await s.sync(await s.saved('unknown', '13:00'));
    at('17:00');
    expect(await s.punch()).toMatchObject({ action: 'in' });
  });
});
