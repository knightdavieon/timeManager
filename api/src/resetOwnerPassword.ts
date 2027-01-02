import { runCommand, withPrompt } from './command';
import { resetOwnerPassword } from './ownerPassword';

runCommand('Could not reset the password', () =>
  withPrompt(async (ask) => {
    const owner = await resetOwnerPassword(ask);
    console.log('Password changed. This owner is signed out everywhere.');
    console.log('If the login was locked after too many wrong passwords, restart the server now: that lifts the lock.');
    if (!owner.active) console.log('Note: this account is deactivated, so it still cannot sign in.');
  }),
);
