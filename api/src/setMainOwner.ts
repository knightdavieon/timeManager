import { runCommand, withPrompt } from './command';
import { changeMainOwner } from './mainOwnerCommands';

runCommand('Could not change the main owner', () => withPrompt(async (ask) => console.log(await changeMainOwner(ask))));
