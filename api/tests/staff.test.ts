import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import { app, createUser, loginToken, resetDb } from './helpers';
import { prisma } from '../src/db';

let ownerToken: string;
let staffToken: string;

beforeEach(async () => {
  await resetDb();
  await createUser({ email: 'owner@test.com', role: 'owner' });
  await createUser({ email: 'staff@test.com', role: 'staff' });
  ownerToken = await loginToken('owner@test.com');
  staffToken = await loginToken('staff@test.com');
});
afterAll(() => prisma.$disconnect());

const newStaff = { name: 'Ana', email: 'ana@test.com', password: 'longenough' };

describe('role checks', () => {
  it('staff get 403 on owner endpoints', async () => {
    const list = await request(app).get('/api/staff').set('Authorization', `Bearer ${staffToken}`);
    const create = await request(app).post('/api/staff').set('Authorization', `Bearer ${staffToken}`).send(newStaff);
    for (const res of [list, create]) {
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
    expect(await prisma.user.count({ where: { email: newStaff.email } })).toBe(0);
  });

  it('anonymous requests get 401', async () => {
    const res = await request(app).get('/api/staff');
    expect(res.status).toBe(401);
  });
});

describe('owner staff endpoints', () => {
  it('POST /api/staff creates a staff user without leaking the hash', async () => {
    const res = await request(app).post('/api/staff').set('Authorization', `Bearer ${ownerToken}`).send(newStaff);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: 'Ana', email: 'ana@test.com', role: 'staff', active: true });
    expect(Object.keys(res.body).sort()).toEqual(['active', 'email', 'id', 'name', 'role']);

    const login = await request(app).post('/api/auth/login').send({ email: 'ana@test.com', password: 'longenough' });
    expect(login.status).toBe(200);
  });

  it('rejects short passwords and duplicate emails', async () => {
    const short = await request(app)
      .post('/api/staff')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ ...newStaff, password: 'short' });
    expect(short.status).toBe(400);
    expect(short.body.error.code).toBe('VALIDATION_ERROR');

    const dup = await request(app)
      .post('/api/staff')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ ...newStaff, email: 'staff@test.com' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('GET /api/staff lists users in the contract shape', async () => {
    const res = await request(app).get('/api/staff').set('Authorization', `Bearer ${ownerToken}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    for (const u of res.body) {
      expect(Object.keys(u).sort()).toEqual(['active', 'email', 'id', 'name', 'role']);
    }
  });
});
