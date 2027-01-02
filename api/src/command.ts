import { prisma } from './db';
import { createPrompt, ResetError } from './ownerPassword';

export type Ask = ReturnType<typeof createPrompt>['ask'];

/** Runs a server command and shows only errors that are safe to show. */
export function runCommand(failure: string, job: () => Promise<void>) {
  job()
    .catch((err) => {
      // Database errors can quote the values of a query, so only their type is shown.
      const reason = err instanceof Error ? `${err.name} ${(err as { code?: string }).code ?? ''}`.trim() : 'unknown';
      console.error(err instanceof ResetError ? err.message : `${failure}: ${reason}`);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}

/** For commands that ask questions. */
export async function withPrompt(job: (ask: Ask) => Promise<void>) {
  // Arguments end up in the shell history and the process list, so a password must not be there.
  if (process.argv.length > 2) throw new ResetError('This command takes no arguments. It asks for everything.');
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new ResetError('Run this command in a terminal.');
  const prompt = createPrompt(process.stdin, process.stdout);
  try {
    await job(prompt.ask);
  } finally {
    prompt.close();
  }
}
