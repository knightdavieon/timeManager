import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import { app, createUser, loginToken, resetDb } from './helpers';
import { prisma } from '../src/db';

const MAX = 1024 * 1024;
// A real 1x1 PNG, and the outline of a JPEG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');
const sized = (bytes: number) => Buffer.concat([PNG, Buffer.alloc(bytes - PNG.length)]);

let ownerToken: string, staffToken: string;
beforeEach(async () => {
  await resetDb();
  await createUser({ email: 'owner@test.com', role: 'owner' });
  await createUser({ email: 'ana@test.com', role: 'staff' });
  ownerToken = await loginToken('owner@test.com');
  staffToken = await loginToken('ana@test.com');
});
afterAll(() => prisma.$disconnect());

const putRaw = (body: object, token = ownerToken) =>
  request(app).put('/api/settings/logo').set('Authorization', `Bearer ${token}`).send(body);
const put = (contentType: string, image: Buffer, token = ownerToken) =>
  putRaw({ contentType, data: image.toString('base64') }, token);
const remove = (token = ownerToken) =>
  request(app).delete('/api/settings/logo').set('Authorization', `Bearer ${token}`);
const view = () => request(app).get('/api/branding/logo');
const outcome = (res: { status: number; body: any }) => [res.status, res.body.error?.code];

describe('logo', () => {
  it('is 404 when there is none', async () => {
    expect(outcome(await view())).toEqual([404, 'NOT_FOUND']);
    expect((await remove()).status).toBe(204);
  });

  it('can be uploaded, viewed without a login, replaced and removed', async () => {
    expect((await put('image/png', PNG)).status).toBe(204);
    const png = await view();
    expect(png.status).toBe(200);
    expect(png.headers['content-type']).toBe('image/png');
    expect(png.headers['x-content-type-options']).toBe('nosniff');
    expect(png.body).toEqual(PNG);

    expect((await put('image/jpeg', JPEG)).status).toBe(204);
    const jpeg = await view();
    expect(jpeg.headers['content-type']).toBe('image/jpeg');
    expect(jpeg.body).toEqual(JPEG);
    expect(await prisma.logo.count()).toBe(1);

    expect((await remove()).status).toBe(204);
    expect((await view()).status).toBe(404);
  });

  it('only the owner can upload or remove', async () => {
    await put('image/png', PNG);
    expect(outcome(await put('image/jpeg', JPEG, staffToken))).toEqual([403, 'FORBIDDEN']);
    expect(outcome(await remove(staffToken))).toEqual([403, 'FORBIDDEN']);
    expect((await request(app).put('/api/settings/logo').send({})).status).toBe(401);
    expect((await request(app).delete('/api/settings/logo')).status).toBe(401);
    expect((await view()).body).toEqual(PNG);
  });

  it('refuses wrong types and contents, keeping the current logo', async () => {
    await put('image/png', PNG);
    const data = PNG.toString('base64');
    const bad = [
      { contentType: 'image/gif', data },
      { contentType: 'image/jpeg', data },
      { contentType: 'image/png', data: Buffer.from('<svg onload="x"/>').toString('base64') },
      { contentType: 'image/png', data: PNG.subarray(0, 40).toString('base64') }, // cut short
      { contentType: 'image/png', data: `data:image/png;base64,${data}` },
      { contentType: 'image/png', data: '' },
      { contentType: 'image/png' },
      {},
    ];
    for (const body of bad) expect(outcome(await putRaw(body))).toEqual([400, 'LOGO_INVALID']);
    expect((await view()).body).toEqual(PNG);
  });

  it('accepts exactly 1 MB and refuses more', async () => {
    expect((await put('image/png', sized(MAX))).status).toBe(204);
    expect((await view()).body.length).toBe(MAX);
    expect(outcome(await put('image/png', sized(MAX + 1)))).toEqual([400, 'LOGO_TOO_LARGE']);
    expect(outcome(await put('image/png', sized(2 * MAX)))).toEqual([400, 'LOGO_TOO_LARGE']);
  });

  it('leaves the body limit of other routes alone', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'x'.repeat(200 * 1024), password: 'x' });
    expect(res.status).not.toBe(400); // refused by the parser, before validation
    expect(res.status).not.toBe(401);
  });
});

it('the logo migration kept the one-open-entry index', async () => {
  const rows = await prisma.$queryRaw<{ sql: string }[]>`
    SELECT sql FROM sqlite_master WHERE name = 'time_entries_one_open_per_user'`;
  expect(rows).toHaveLength(1);
  expect(rows[0].sql).toContain('WHERE "clockOut" IS NULL');
});
