import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import type { User } from '@prisma/client';
import { app, createUser, loginToken, png, pngChunk, resetDb } from './helpers';
import { prisma } from '../src/db';

const at = (s: string) => new Date(`${s.replace(' ', 'T')}:00+08:00`);
const setNow = (s: string) => vi.setSystemTime(at(s));
const ALL = 'I am {{name}}, {{position}}, {{employmentType}}, from {{startDate}} at PHP {{dailyRate}}.';
const JOB = { position: 'Barista', startDate: '2027-01-16', employmentType: 'regular' };

let ana: User, ben: User;
let owner: string, anaToken: string, benToken: string;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  setNow('2027-01-10 09:00');
  await resetDb();
  await createUser({ email: 'owner@test.com', role: 'owner' });
  ana = await createUser({ email: 'ana@test.com', role: 'staff' });
  ben = await createUser({ email: 'ben@test.com', role: 'staff' });
  [owner, anaToken, benToken] = [await loginToken('owner@test.com'), await loginToken('ana@test.com'), await loginToken('ben@test.com')];
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
afterAll(() => prisma.$disconnect());

const call = (method: 'get' | 'put' | 'post' | 'delete' | 'patch', path: string, token = owner) =>
  request(app)[method](`/api${path}`).set('Authorization', `Bearer ${token}`);
const publish = (type: string, text = 'Text for {{name}}', requireResign = false, title = 'Title') =>
  call('put', `/documents/${type}`).send({ title, text, requireResign });
const mine = async (type: string, token = anaToken) =>
  ((await call('get', '/me/documents', token)).body as any[]).find((d) => d.type === type);
const signature = png().toString('base64');
const sendSign = (type: string, body: object, token = anaToken) =>
  call('post', `/me/documents/${type}/sign`, token).send({ fullName: 'Ana Cruz', address: '1 Mabini St', signature, ...body });
/** Reads the document, then signs what was read. */
async function sign(type: string, token = anaToken, over: object = {}) {
  const { version, revision } = await mine(type, token);
  return sendSign(type, { version, revision, ...over }, token);
}
const setJob = (staff: User, job: object) => call('put', `/staff/${staff.id}/employment`).send(job);
const setRate = (staff: User, dailyRate: number, effectiveFrom: string) =>
  call('put', `/staff/${staff.id}/rate`).send({ dailyRate, effectiveFrom });
function expectError(res: { status: number; body: any }, status: number, code: string, message?: string) {
  expect([res.status, res.body.error?.code]).toEqual([status, code]);
  if (message) expect(res.body.error.message).toContain(message);
}

describe('publishing (SIGN-1)', () => {
  it('starts with the approved texts, not published, which cannot be published as they are', async () => {
    const docs = (await call('get', '/documents')).body;
    expect(docs.map(({ text: _text, ...d }: any) => d)).toEqual([
      { type: 'contract', title: 'Employment Agreement', version: 0, publishedAt: null },
      { type: 'nda', title: 'Non-Disclosure Agreement', version: 0, publishedAt: null },
    ]);
    expect(docs[1].text).toContain('for 2 years after it ends');
    expectError(await publish('contract', docs[0].text), 400, 'VALIDATION_ERROR', '[Café legal name], [address], [owner name]');
    expectError(await publish('nda', docs[1].text), 400, 'VALIDATION_ERROR', '[Café legal name]');
    expect(await prisma.documentVersion.count()).toBe(0);
    for (const { type, text } of docs) {
      expect((await publish(type, text.replace(/\[[^\]]*\]/g, 'filled in'))).status).toBe(200);
    }
  });

  it('numbers the versions and keeps the text exactly as typed', async () => {
    const text = '  <b>Pay</b>\r\n\r\n$& {{name}} \n';
    const res = await publish('nda', text);
    const saved = { type: 'nda', title: 'Title', text, version: 1, publishedAt: at('2027-01-10 09:00').toISOString() };
    expect([res.status, res.body]).toEqual([200, saved]);
    expect((await call('get', '/documents')).body[1]).toEqual(saved);
    expect((await mine('nda')).text).toBe('  <b>Pay</b>\r\n\r\n$& ana \n');
    const both = await Promise.all([publish('nda'), publish('nda')]);
    expect(both.map((r) => r.body.version).sort()).toEqual([2, 3]);
    expect((await publish('contract')).body.version).toBe(1);
  });

  it('refuses unknown fill-ins, brackets and wrong bodies, naming the problem', async () => {
    expectError(await publish('nda', 'Pay {{salary}} {{name}}'), 400, 'VALIDATION_ERROR', '{{salary}}');
    for (const text of ['{{ name }}', '{{Name}}', '{{}}', '{{{name}}}']) {
      expectError(await publish('nda', text), 400, 'VALIDATION_ERROR', 'text: has fill-ins');
    }
    expectError(await publish('nda', 'x [two\nlines] y'), 400, 'VALIDATION_ERROR', '[two lines]');
    expectError(await publish('nda', 'x', false, 'For [name]'), 400, 'VALIDATION_ERROR', 'title');
    expectError(await publish('nda', 'x', false, 'For {{name}}'), 400, 'VALIDATION_ERROR', 'title');
    expectError(await publish('nda', ' \n'), 400, 'VALIDATION_ERROR');
    expectError(await publish('nda', 'x'.repeat(20_001)), 400, 'VALIDATION_ERROR');
    expectError(await call('put', '/documents/nda').send({ title: 'T', text: 'x' }), 400, 'VALIDATION_ERROR', 'requireResign');
    expectError(await publish('other'), 404, 'NOT_FOUND');
    expect(await prisma.documentVersion.count()).toBe(0);
    expect((await publish('nda', 'é'.repeat(20_000))).status).toBe(200);
  });

  it('is for owners only, and staff do not see an unpublished text', async () => {
    const paths = [
      ['get', '/documents'], ['put', '/documents/nda'], ['get', '/signatures'], ['get', '/signatures/status'],
      ['get', `/staff/${ana.id}/employment`], ['put', `/staff/${ana.id}/employment`],
    ] as const;
    for (const [method, path] of paths) {
      expectError(await call(method, path, anaToken), 403, 'FORBIDDEN');
      expectError(await call(method, path, 'nope'), 401, 'UNAUTHORIZED');
    }
    expect((await call('get', '/me/documents', anaToken)).body[0]).toEqual({
      type: 'contract', title: 'Employment Agreement', text: '', version: 0, status: 'unpublished', signedAt: null,
      revision: '', missing: [],
    });
    expectError(await sendSign('contract', { version: 0, revision: '' }), 404, 'NOT_FOUND');
  });
});

describe('job details (SIGN-2)', () => {
  it('are empty at first, then kept, and can be cleared', async () => {
    const empty = { position: null, startDate: null, employmentType: null };
    const get = async () => (await call('get', `/staff/${ana.id}/employment`)).body;
    expect(await get()).toEqual(empty);
    const res = await setJob(ana, JOB);
    expect([res.status, res.body]).toEqual([200, JOB]);
    expect(await get()).toEqual(JOB);
    await setJob(ana, empty);
    expect(await get()).toEqual(empty);
  });

  it('refuses wrong values and people who are not staff', async () => {
    const bad = [{ employmentType: 'casual' }, { startDate: '2027-02-30' }, { position: ' ' }, { position: undefined }];
    for (const b of bad) expectError(await setJob(ana, { ...JOB, ...b }), 400, 'VALIDATION_ERROR');
    const ownerId = (await prisma.user.findFirstOrThrow({ where: { role: 'owner' } })).id;
    for (const id of ['nobody', ownerId]) {
      expectError(await call('get', `/staff/${id}/employment`), 404, 'NOT_FOUND');
      expectError(await call('put', `/staff/${id}/employment`).send(JOB), 404, 'NOT_FOUND');
    }
  });

  it("fills in each person's own details, with the rate in pesos", async () => {
    await publish('contract', ALL);
    await setJob(ana, JOB);
    await setRate(ana, 65000, '2026-12-01');
    await setJob(ben, { ...JOB, employmentType: 'part-time' });
    await setRate(ben, 123456, '2026-12-01');
    expect((await mine('contract')).text).toBe('I am ana, Barista, regular, from January 16, 2027 at PHP 650.00.');
    expect((await mine('contract', benToken)).text).toContain('part-time, from January 16, 2027 at PHP 1,234.56.');
  });

  it('uses the rate of the signing day in Manila, or of a later start date', async () => {
    await publish('contract', '{{dailyRate}}');
    await setJob(ana, { ...JOB, startDate: '2027-01-16' });
    await setRate(ana, 60000, '2027-01-16');
    expect((await mine('contract')).text).toBe('600.00');
    await setJob(ben, { ...JOB, startDate: '2026-01-01' });
    await setRate(ben, 65000, '2026-01-01');
    await setRate(ben, 70000, '2027-02-01');
    expect((await mine('contract', benToken)).text).toBe('650.00');
    setNow('2027-01-31 23:59');
    benToken = await loginToken('ben@test.com');
    expect((await mine('contract', benToken)).text).toBe('650.00');
    setNow('2027-02-01 00:00');
    expect((await mine('contract', benToken)).text).toBe('700.00');
  });
});

describe('signing (SIGN-3)', () => {
  it('saves exactly what was read, which later changes leave alone', async () => {
    await publish('contract', ALL);
    await setJob(ana, JOB);
    await setRate(ana, 65000, '2026-12-01');
    expect(await mine('contract')).toMatchObject({ status: 'to_sign', signedAt: null, missing: [], version: 1 });
    const res = await sign('contract');
    expect([res.status, res.body]).toEqual([204, {}]);
    const record = {
      id: expect.any(String), staffId: ana.id, staffName: 'ana', type: 'contract', version: 1, title: 'Title',
      text: 'I am ana, Barista, regular, from January 16, 2027 at PHP 650.00.', fullName: 'Ana Cruz',
      address: '1 Mabini St', signature, signedAt: at('2027-01-10 09:00').toISOString(),
    };
    expect((await call('get', '/me/signatures', anaToken)).body).toEqual([record]);

    await setRate(ana, 70000, '2026-12-02');
    await setJob(ana, { ...JOB, position: 'Senior Barista' });
    await publish('contract', 'New {{dailyRate}}');
    expect((await call('get', '/me/signatures', anaToken)).body).toEqual([record]);
    expect(await mine('contract')).toMatchObject({ status: 'signed', signedAt: record.signedAt, version: 2 });
    await call('put', `/staff/${ana.id}`).send({ active: false });
    expect((await call('get', `/signatures?staffId=${ana.id}`)).body).toEqual([record]);
  });

  it('a second try is ALREADY_SIGNED, also at the same time or after a detail changed', async () => {
    await publish('nda');
    const { version, revision } = await mine('nda');
    const both = await Promise.all([sendSign('nda', { version, revision }), sendSign('nda', { version, revision })]);
    expect(both.map((r) => r.status).sort()).toEqual([204, 409]);
    await call('put', `/staff/${ana.id}`).send({ name: 'Anna' });
    expectError(await sendSign('nda', { version, revision }), 409, 'ALREADY_SIGNED');
    expect(await prisma.documentSignature.count()).toBe(1);
  });

  it('refuses if the version or any filled-in detail changed since it was read', async () => {
    await publish('contract', ALL);
    await setJob(ana, JOB);
    await setRate(ana, 65000, '2026-12-01');
    const changes = [
      () => setRate(ana, 60000, '2026-12-01'),
      () => setJob(ana, { ...JOB, position: 'Cook' }),
      () => setJob(ana, { ...JOB, startDate: '2027-01-17' }),
      () => setJob(ana, { ...JOB, employmentType: 'part-time' }),
      () => call('put', `/staff/${ana.id}`).send({ name: 'Anna' }),
      () => publish('contract', ALL), // the same text, but a new version
    ];
    for (const change of changes) {
      const { version, revision } = await mine('contract');
      expect((await change()).status).toBe(200);
      expectError(await sendSign('contract', { version, revision }), 409, 'VERSION_CHANGED');
    }
    const { version, revision } = await mine('contract');
    expectError(await sendSign('contract', { version: version - 1, revision }), 409, 'VERSION_CHANGED');
    expect(await prisma.documentSignature.count()).toBe(0);
    expect((await sign('contract')).status).toBe(204);
  });

  it('a detail the text does not use neither blocks nor changes it', async () => {
    await publish('contract', ALL);
    await publish('nda', 'Only {{name}}');
    const contract = await mine('contract');
    expect(contract.text).toBe('I am ana, not set yet, not set yet, from not set yet at PHP not set yet.');
    expect([...contract.missing].sort()).toEqual(['dailyRate', 'employmentType', 'position', 'startDate']);
    expectError(await sign('contract'), 409, 'DETAILS_MISSING');
    const nda = await mine('nda');
    expect(nda.missing).toEqual([]);
    await setJob(ana, { ...JOB, startDate: null });
    expect((await sendSign('nda', nda)).status).toBe(204);
    await setRate(ana, 65000, '2026-12-01');
    expect((await mine('contract')).missing).toEqual(['startDate']);
    expectError(await sign('contract'), 409, 'DETAILS_MISSING');
    expect(await prisma.documentSignature.count()).toBe(1);
  });

  it('a value that looks like a fill-in is not filled in again', async () => {
    await call('put', `/staff/${ana.id}`).send({ name: '{{dailyRate}} $1 [x]' });
    await publish('nda', '{{name}}!');
    expect(await mine('nda')).toMatchObject({ text: '{{dailyRate}} $1 [x]!', missing: [] });
  });

  it('needs every field, and a real PNG of at most 200 KB', async () => {
    await publish('nda');
    for (const over of [{ fullName: ' ' }, { address: '' }, { address: undefined }, { signature: undefined }, { signature: '' }]) {
      expectError(await sign('nda', anaToken, over), 400, 'VALIDATION_ERROR');
    }
    const good = png();
    const broken = Buffer.from(good);
    broken[45] ^= 1; // inside the image data, so its checksum is wrong
    const header = good.subarray(0, 33);
    const end = pngChunk('IEND', Buffer.alloc(0));
    const bad = [
      Buffer.from('<svg onload="x"/>'), Buffer.from('ffd8ffe000104a46494600ffd9', 'hex'), broken,
      good.subarray(0, -1), Buffer.concat([good, Buffer.from('x')]), Buffer.concat([header, end]),
      Buffer.concat([header, pngChunk('IDAT', Buffer.from('not packed')), end]),
    ];
    for (const image of bad) {
      expectError(await sign('nda', anaToken, { signature: image.toString('base64') }), 400, 'VALIDATION_ERROR', 'PNG');
    }
    expectError(await sign('nda', anaToken, { signature: `data:image/png;base64,${signature}` }), 400, 'VALIDATION_ERROR');
    for (const size of [200 * 1024 + 1, 1024 * 1024]) {
      const big = png(size).toString('base64');
      expectError(await sign('nda', anaToken, { signature: big }), 400, 'VALIDATION_ERROR', '200 KB');
    }
    expect(await prisma.documentSignature.count()).toBe(0);
    const largest = png(200 * 1024);
    expect(largest).toHaveLength(200 * 1024);
    expect((await sign('nda', anaToken, { signature: largest.toString('base64') })).status).toBe(204);
    expect((await call('get', '/signatures')).body[0].signature).toBe(largest.toString('base64'));
  });

  it('only the signing route takes a larger body', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const res = await publish('nda', 'x'.repeat(150 * 1024));
    expect([res.status, res.body.error.code]).toEqual([500, 'INTERNAL']); // refused by the parser, as before
  });

  it('is for staff and their own documents only', async () => {
    await publish('nda');
    expect((await sign('nda', benToken, { staffId: ana.id })).status).toBe(204);
    expect((await call('get', `/me/signatures?staffId=${ben.id}`, anaToken)).body).toEqual([]);
    expect((await mine('nda')).status).toBe('to_sign');
    expect((await call('get', '/signatures')).body.map((s: any) => s.staffId)).toEqual([ben.id]);
    for (const path of ['/me/documents', '/me/signatures']) expectError(await call('get', path), 403, 'FORBIDDEN');
    expectError(await sendSign('nda', { version: 1, revision: '' }, owner), 403, 'FORBIDDEN');
    expect((await request(app).post('/api/me/documents/nda/sign').send({})).status).toBe(401);
    expectError(await sendSign('other', { version: 1, revision: '' }), 404, 'NOT_FOUND');
  });
});

describe('versions and who has signed (SIGN-6, SIGN-7)', () => {
  const status = async () =>
    ((await call('get', '/signatures/status')).body as any[]).map((s) => [s.staffName, s.type, s.status, s.version]);

  it('a new version asks again only with the tick, and only for that document', async () => {
    expect(await status()).toEqual([]);
    await publish('nda');
    expect(await status()).toEqual([['ana', 'nda', 'needs_to_sign', null], ['ben', 'nda', 'needs_to_sign', null]]);
    await publish('contract');
    await sign('contract');
    await sign('nda');
    const first = (await call('get', '/me/signatures', anaToken)).body;
    await publish('nda', 'Two');
    expect((await status()).filter((s) => s[0] === 'ana')).toEqual([
      ['ana', 'contract', 'signed', 1], ['ana', 'nda', 'signed', 1],
    ]);
    expect((await sign('nda', benToken)).status).toBe(204); // signs version 2
    await publish('nda', 'Three', true);
    await publish('nda', 'Four'); // without the tick, version 3 is still the one that counts
    expect(await status()).toEqual([
      ['ana', 'contract', 'signed', 1], ['ana', 'nda', 'needs_to_sign', 1],
      ['ben', 'contract', 'needs_to_sign', null], ['ben', 'nda', 'needs_to_sign', 2],
    ]);
    expect(await mine('nda')).toMatchObject({ status: 'to_sign', signedAt: null, version: 4, text: 'Four' });
    setNow('2027-01-10 10:00');
    expect((await sign('nda')).status).toBe(204);
    const all = (await call('get', '/me/signatures', anaToken)).body;
    expect(all).toHaveLength(3);
    expect(all.slice(1)).toEqual(expect.arrayContaining(first));
    expect((await call('get', '/signatures/status')).body[1]).toEqual({
      staffId: ana.id, staffName: 'ana', type: 'nda', status: 'signed', version: 4,
      signedAt: at('2027-01-10 10:00').toISOString(),
    });
  });

  it('changed details do not ask again, and inactive staff are not listed', async () => {
    await publish('contract', ALL);
    await setJob(ana, JOB);
    await setRate(ana, 65000, '2026-12-01');
    await sign('contract');
    await setRate(ana, 70000, '2026-12-01');
    await setJob(ana, { ...JOB, position: 'Cook' });
    await call('put', `/staff/${ben.id}`).send({ active: false });
    expect(await status()).toEqual([['ana', 'contract', 'signed', 1]]);
  });

  it('no route changes or deletes a signed record', async () => {
    await publish('nda');
    await sign('nda');
    const [record] = (await call('get', '/signatures')).body;
    for (const method of ['put', 'patch', 'delete', 'post'] as const) {
      expect((await call(method, `/signatures/${record.id}`).send({})).status).toBe(404);
    }
    expect((await call('get', '/signatures')).body).toEqual([record]);
  });
});

it('a failed save logs neither the address nor the signature (SIGN-8)', async () => {
  await publish('nda');
  const logs = (['error', 'log', 'warn', 'info'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
  const create = vi.spyOn(prisma.documentSignature, 'create');
  for (const Failure of [Error, (await import('@prisma/client')).Prisma.PrismaClientValidationError] as any[]) {
    create.mockImplementationOnce((args: any) => {
      throw new Failure(JSON.stringify({ ...args.data, signature }), { clientVersion: '6' });
    });
    expectError(await sign('nda'), 500, 'INTERNAL');
  }
  const logged = JSON.stringify(logs.map((l) => l.mock.calls));
  expect(logged).toContain('A signature could not be saved');
  for (const secret of ['Mabini', 'Ana Cruz', signature.slice(0, 20)]) expect(logged).not.toContain(secret);
  expect((await sign('nda')).status).toBe(204);
});
