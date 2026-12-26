import { Writable, type Readable } from 'node:stream';
import { createInterface } from 'node:readline';
import { prisma } from './db';
import { hashPassword, passwordSchema } from './auth';

/** A problem whose message is safe to show. */
export class ResetError extends Error {}

export async function findOwner(email: string) {
  const owner = await prisma.user.findFirst({ where: { email: email.trim().toLowerCase(), role: 'owner' } });
  if (!owner) throw new ResetError('There is no owner account with this email.');
  return owner;
}

/** Sets the password and makes every token issued before invalid. */
export async function setOwnerPassword(ownerId: string, password: string) {
  if (!passwordSchema.safeParse(password).success) {
    throw new ResetError('The password must be at least 8 characters.');
  }
  const { count } = await prisma.user.updateMany({
    where: { id: ownerId, role: 'owner' },
    data: { passwordHash: await hashPassword(password), tokenVersion: { increment: 1 } },
  });
  if (count === 0) throw new ResetError('There is no owner account with this email.');
}

/** Asks questions on a terminal. Answers to hidden ones are not shown. */
export function createPrompt(input: Readable, output: Writable) {
  let hidden = false;
  const echo = new Writable({
    write(chunk, _encoding, done) {
      if (!hidden) output.write(chunk);
      done();
    },
  });
  // terminal: readline then does the echoing itself, instead of the terminal.
  const rl = createInterface({ input, output: echo, terminal: true, historySize: 0 });

  const ask = (question: string, hide = false) =>
    new Promise<string>((resolve, reject) => {
      const cancelled = () => reject(new ResetError('Cancelled. Nothing was changed.'));
      rl.once('close', cancelled);
      // readline redraws the line, so it must know the question, unless its output is hidden.
      if (hide) output.write(question);
      hidden = hide;
      rl.question(hide ? '' : question, (answer) => {
        rl.off('close', cancelled);
        hidden = false;
        if (hide) output.write('\n');
        resolve(answer);
      });
    });
  return { ask, close: () => rl.close() };
}

export async function resetOwnerPassword(ask: (question: string, hide?: boolean) => Promise<string>) {
  const owner = await findOwner(await ask('Owner email: '));
  const password = await ask('New password (not shown): ', true);
  if (!passwordSchema.safeParse(password).success) {
    throw new ResetError('The password must be at least 8 characters.');
  }
  if ((await ask('Same password again: ', true)) !== password) {
    throw new ResetError('The passwords are not the same. Nothing was changed.');
  }
  await setOwnerPassword(owner.id, password);
  return owner;
}
