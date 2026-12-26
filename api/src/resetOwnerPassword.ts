import { prisma } from './db';
import { createPrompt, resetOwnerPassword, ResetError } from './ownerPassword';

async function main() {
  // Arguments end up in the shell history and the process list, so a password must not be there.
  if (process.argv.length > 2) throw new ResetError('This command takes no arguments. It asks for everything.');
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new ResetError('Run this command in a terminal.');
  const prompt = createPrompt(process.stdin, process.stdout);
  try {
    const owner = await resetOwnerPassword(prompt.ask);
    console.log('Password changed. This owner is signed out everywhere.');
    if (!owner.active) console.log('Note: this account is deactivated, so it still cannot sign in.');
  } finally {
    prompt.close();
  }
}

main()
  .catch((err) => {
    // Database errors can quote the values of a query, so only their type is shown.
    const reason = err instanceof Error ? `${err.name} ${(err as { code?: string }).code ?? ''}`.trim() : 'unknown';
    console.error(err instanceof ResetError ? err.message : `Could not reset the password: ${reason}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
