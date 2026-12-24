import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import type { User } from '@prisma/client';
import { createUser, resetDb } from './helpers';
import { closeDueEntries } from '../src/autoClose';
import { sendDueAlerts } from '../src/clockOutAlerts';
import { prisma } from '../src/db';
import { parseTelegram } from '../src/env';
import { runExclusive } from '../src/queue';
import { telegramSender, type SendResult } from '../src/telegram';

/** Manila wall-clock time, e.g. at('12-10 22:00'). */
const at = (s: string) => new Date(`2026-${s.replace(' ', 'T')}:00+08:00`);

let ana: User;
let sent: { chatId: string; text: string }[];
let results: SendResult[]; // for the next sends; 'sent' once used up
const fakeSend = async (chatId: string, text: string) => {
  sent.push({ chatId, text });
  return results.shift() ?? 'sent';
};
const check = (now: string, chatIds = ['1']) => sendDueAlerts(at(now), chatIds, fakeSend);
const shift = (start: string, end: string) =>
  prisma.shift.create({ data: { staffId: ana.id, start: at(start), end: at(end) } });
const entry = (clockIn: string, clockOut?: string, autoClosed = false) =>
  prisma.timeEntry.create({
    data: { userId: ana.id, clockIn: at(clockIn), clockOut: clockOut ? at(clockOut) : null, autoClosed },
  });

beforeEach(async () => {
  await resetDb();
  sent = [];
  results = [];
  ana = await createUser({ email: 'ana@test.com', role: 'staff' });
  await prisma.device.create({ data: { name: 'Tablet', tokenHash: 'h', lastSyncAt: at('12-20 00:00') } });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(() => prisma.$disconnect());

describe('when an alert is sent', () => {
  it('2 hours after the end, with name, shift and clock-in in Manila time', async () => {
    await shift('12-10 09:00', '12-10 17:00');
    await entry('12-10 08:55');
    await check('12-10 18:59');
    expect(sent).toEqual([]);
    await check('12-10 19:00', ['1', '-2']);
    const text = [
      'Missed clock-out: ana',
      'Shift: Thu 10 Dec 09:00 to Thu 10 Dec 17:00',
      'Clocked in: Thu 10 Dec 08:55',
      'Times are Manila time.',
    ].join('\n');
    expect(sent).toEqual([{ chatId: '1', text }, { chatId: '-2', text }]);
  });

  it('also for an entry that was closed automatically', async () => {
    await shift('12-09 22:00', '12-10 06:00');
    await entry('12-09 22:00');
    await runExclusive(() => closeDueEntries(at('12-10 07:00')));
    await check('12-10 08:00');
    expect(sent).toHaveLength(1);
  });

  it('not after a real clock-out, without a clock-in, or for someone else', async () => {
    await shift('12-10 09:00', '12-10 17:00');
    await check('12-10 19:00');
    await entry('12-10 09:00', '12-10 17:00');
    await entry('12-10 17:30'); // after the shift
    await entry('12-09 09:00', '12-10 00:00', true); // the day before
    const ben = await createUser({ email: 'ben@test.com', role: 'staff' });
    await prisma.timeEntry.create({ data: { userId: ben.id, clockIn: at('12-10 09:00') } });
    await check('12-10 19:00');
    expect(sent).toEqual([]);
  });

  it('only for shifts that ended in the last 24 hours', async () => {
    await shift('12-10 09:00', '12-10 17:00');
    await entry('12-10 09:00', '12-11 00:00', true);
    await check('12-11 17:01');
    expect(sent).toEqual([]);
    await check('12-11 17:00');
    expect(sent).toHaveLength(1);
  });

  it('a clock-in for an earlier shift does not count for a later one, unless they are back to back', async () => {
    await shift('12-10 08:00', '12-10 10:00');
    await shift('12-10 10:00', '12-10 12:00');
    await shift('12-10 14:00', '12-10 16:00');
    await entry('12-10 08:00');
    await check('12-10 23:00');
    expect(sent.map((s) => s.text.split('\n')[1])).toEqual([
      'Shift: Thu 10 Dec 08:00 to Thu 10 Dec 10:00',
      'Shift: Thu 10 Dec 10:00 to Thu 10 Dec 12:00',
    ]);
  });
});

describe('warning that it may be wrong', () => {
  it.each([
    ['never synced', { lastSyncAt: null }, true],
    ['last synced before the end', { lastSyncAt: at('12-10 16:59') }, true],
    ['has unsynced punches', { pendingCount: 1 }, true],
    ['is up to date', { lastSyncAt: at('12-10 17:00') }, false],
    ['is revoked', { lastSyncAt: null, pendingCount: 3, revokedAt: at('12-01 09:00') }, false],
  ])('a tablet that %s', async (_name, data, warns) => {
    await prisma.device.updateMany({ data });
    await shift('12-10 09:00', '12-10 17:00');
    await entry('12-10 09:00');
    await check('12-10 19:00');
    expect(sent[0].text.includes('may be wrong')).toBe(warns);
  });
});

describe('sending once', () => {
  beforeEach(async () => {
    await shift('12-10 09:00', '12-10 17:00');
    await entry('12-10 09:00');
  });

  it('never repeats an alert, and retries only the chat that failed, after 5 minutes', async () => {
    results = ['sent', 'failed'];
    await check('12-10 19:00', ['1', '2']);
    await check('12-10 19:04', ['1', '2']);
    expect(sent).toHaveLength(2);
    await check('12-10 19:05', ['1', '2']);
    await check('12-10 19:30', ['1', '2']);
    expect(sent.map((s) => s.chatId)).toEqual(['1', '2', '2']);
  });

  it('does not retry once the real clock-out has arrived', async () => {
    results = ['failed'];
    await check('12-10 19:00');
    await prisma.timeEntry.updateMany({ data: { clockOut: at('12-10 17:00') } });
    await check('12-10 19:10');
    expect(sent).toHaveLength(1);
  });

  it('is not sent again when the answer was unclear or the server stopped while sending', async () => {
    results = ['unsure'];
    await check('12-10 19:00');
    await expect(sendDueAlerts(at('12-10 19:00'), ['2'], () => Promise.reject(new Error('stopped')))).rejects.toThrow();
    await check('12-10 20:00', ['1', '2']);
    expect(sent).toHaveLength(1);
  });

  it('does not make punches wait for a send', async () => {
    let finish!: (r: SendResult) => void;
    let started!: () => void;
    const sending = new Promise<void>((resolve) => (started = resolve));
    const alerts = sendDueAlerts(at('12-10 19:00'), ['1'], () => {
      started();
      return new Promise((resolve) => (finish = resolve));
    });
    await sending;
    // Same queue and tables as a punch.
    await runExclusive(() => prisma.timeEntry.updateMany({ data: { clockOut: at('12-10 19:00') } }));
    finish('sent');
    await alerts;
    expect(await prisma.shiftAlert.findMany()).toMatchObject([{ status: 'sent' }]);
  });
});

describe('Telegram sender, with a fake fetch', () => {
  const TOKEN = '123:fake-token';
  const connectError = Object.assign(new Error('refused'), { syscall: 'connect', code: 'ECONNREFUSED' });
  const resetError = Object.assign(new Error('reset'), { syscall: 'read', code: 'ECONNRESET' });
  const json = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });
  const failing = (cause: unknown) => async (url: string) => {
    throw new TypeError(`fetch failed for ${url}`, { cause });
  };

  it.each([
    ['sent', json({ ok: true })],
    ['failed', json({ ok: false, error_code: 401 }, 401)],
    ['failed', failing(connectError)],
    ['failed', failing(new AggregateError([connectError]))],
    ['unsure', failing(resetError)],
    ['unsure', async () => new Response('<html>', { status: 502 })],
  ])('gives %s and never logs the token (case %#)', async (expected, fake) => {
    const fetchMock = vi.fn(fake as (url: string, init: RequestInit) => Promise<Response>);
    vi.stubGlobal('fetch', fetchMock);
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await telegramSender(TOKEN)('42', 'Hi')).toBe(expected);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    expect(JSON.parse(init.body as string)).toEqual({ chat_id: '42', text: 'Hi' });
    expect(log).toHaveBeenCalledTimes(expected === 'sent' ? 0 : 1);
    expect(JSON.stringify(log.mock.calls)).not.toContain('fake-token');
  });
});

it('alerts are off unless both settings are filled in', () => {
  for (const [token, ids] of [[undefined, '1'], ['t', undefined], ['', '1'], ['t', ''], [' ', '1'], ['t', ' , ']]) {
    expect(parseTelegram(token, ids)).toBeNull();
  }
  expect(parseTelegram(' t ', '1, -2,,1')).toEqual({ token: 't', chatIds: ['1', '-2'] });
});
