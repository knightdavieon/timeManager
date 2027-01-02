import { runCommand } from './command';
import { describeMainOwner } from './mainOwnerCommands';

runCommand('Could not read the owners', async () => console.log(await describeMainOwner()));
