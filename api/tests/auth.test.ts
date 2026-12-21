import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app, createUser, loginToken, resetDb } from './helpers';
import { prisma } from '../src/db';

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

describe('POST /api/auth/login', () => {
  it('returns a token and minimal user on valid credentials', async () => {
    const u = await createUser({ email: 'owner@test.com', role: 'owner' });
    const res = await request(app).post('/api/auth/login').send({ email: 'Owner@Test.com', password: 'password123' });
    expect(res.status).toBe(200);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.user).toEqual({ id: u.id, name: u.name, role: 'owner' });
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
  });

  it('rejects a wrong password and unknown email the same way', async () => {
    await createUser({ email: 'a@test.com', role: 'staff' });
    const wrong = await request(app).post('/api/auth/login').send({ email: 'a@test.com', password: 'nope-nope' });
    const unknown = await request(app).post('/api/auth/login').send({ email: 'x@test.com', password: 'nope-nope' });
    for (const res of [wrong, unknown]) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    }
  });

  it('rejects inactive users with ACCOUNT_DISABLED', async () => {
    await createUser({ email: 'off@test.com', role: 'staff', active: false });
    const res = await request(app).post('/api/auth/login').send({ email: 'off@test.com', password: 'password123' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('ACCOUNT_DISABLED');
  });

  it('validates the body', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'not-an-email' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('GET /api/me', () => {
  it('returns the user for a valid token', async () => {
    const u = await createUser({ email: 's@test.com', role: 'staff' });
    const token = await loginToken('s@test.com');
    const res = await request(app).get('/api/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: u.id, name: u.name, email: 's@test.com', role: 'staff', active: true });
  });

  it('401 without a token or with a bad one', async () => {
    const none = await request(app).get('/api/me');
    const bad = await request(app).get('/api/me').set('Authorization', 'Bearer garbage');
    const forged = jwt.sign({}, 'wrong-secret', { subject: 'x' });
    const wrongSig = await request(app).get('/api/me').set('Authorization', `Bearer ${forged}`);
    for (const res of [none, bad, wrongSig]) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }
  });

  it('ACCOUNT_DISABLED when a user is deactivated after login', async () => {
    const u = await createUser({ email: 's@test.com', role: 'staff' });
    const token = await loginToken('s@test.com');
    await prisma.user.update({ where: { id: u.id }, data: { active: false } });
    const res = await request(app).get('/api/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('ACCOUNT_DISABLED');
  });
});
