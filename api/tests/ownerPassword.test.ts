import { PassThrough } from 'node:stream';
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import { app, createUser, loginToken, resetDb } from './helpers';
import { prisma } from '../src/db';
import { createPrompt, resetOwnerPassword } from '../src/ownerPassword';

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

/** Types each answer after its question appears. Returns everything that was shown. */
async function run(answers: string[]) {
  const input = new PassThrough();
  const output = new PassThrough();
  let shown = '';
  let answered = 0;
  output.on('data', (chunk) => {
    shown += chunk;
    const questions = shown.match(/(email|shown\)|again): (?!\x1b\[1G\x1b\[0J)/g)?.length ?? 0;
    if (questions > answered && answered < answers.length) {
      const answer = answers[answered++];
      setImmediate(() => input.write(answer));
    }
  });
  const prompt = createPrompt(input, output);
  const error = await resetOwnerPassword(prompt.ask).then(
    () => null,
    (err: Error) => err.message,
  );
  prompt.close();
  return { shown, error };
}

const canLogin = async (email: string, password: string) => (await loginToken(email, password)) !== undefined;

describe('reset-owner-password', () => {
  it('changes the password, signs out old sessions and does not show the password', async () => {
    await createUser({ email: 'owner@test.com', role: 'owner' });
    const old = await loginToken('owner@test.com');
    const { shown, error } = await run([' Owner@Test.com\r', 'new-secret-1\r', 'new-secret-1\r']);
    expect(error).toBeNull();
    expect(shown).toContain('Owner@Test.com');
    // The question must not be erased again (cursor to the start, then clear) before the answer.
    expect(shown).not.toMatch(/email: \x1b\[1G\x1b\[0J/);
    expect(shown).not.toContain('new-secret-1');
    expect(await canLogin('owner@test.com', 'new-secret-1')).toBe(true);
    expect(await canLogin('owner@test.com', 'password123')).toBe(false);
    expect((await request(app).get('/api/me').set('Authorization', `Bearer ${old}`)).status).toBe(401);
  });

  it('refuses staff and unknown emails', async () => {
    await createUser({ email: 'staff@test.com', role: 'staff' });
    for (const email of ['staff@test.com', 'nobody@test.com']) {
      expect((await run([`${email}\r`])).error).toMatch(/no owner account/);
    }
    expect(await canLogin('staff@test.com', 'password123')).toBe(true);
  });

  it('changes nothing for a short or mistyped password, or Ctrl+C', async () => {
    await createUser({ email: 'owner@test.com', role: 'owner' });
    expect((await run(['owner@test.com\r', '1234567\r'])).error).toMatch(/at least 8/);
    expect((await run(['owner@test.com\r', 'new-secret-1\r', 'new-secret-2\r'])).error).toMatch(/not the same/);
    expect((await run(['owner@test.com\r', 'new-secret-1\r', '\x03'])).error).toMatch(/Cancelled/);
    expect(await canLogin('owner@test.com', 'password123')).toBe(true);
  });
});
