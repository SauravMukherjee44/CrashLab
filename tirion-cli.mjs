import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

export function tirionCLI() {
  const configured = process.env.CRASHLAB_TIRION;
  if (configured !== undefined && !isAbsolute(configured)) {
    throw new Error('CRASHLAB_TIRION must be an absolute executable path');
  }
  const locations = configured !== undefined ? [configured] : [
    join(homedir(), '.local', 'bin', 'tirion'),
    '/opt/homebrew/bin/tirion',
    '/usr/local/bin/tirion',
  ];
  for (const location of locations) {
    try {
      const executable = realpathSync(location);
      const info = statSync(executable);
      if (!isAbsolute(executable) || !info.isFile() || (info.mode & 0o022) !== 0) continue;
      accessSync(executable, constants.X_OK);
      return executable;
    } catch {
      // Try only the remaining fixed install locations, never PATH.
    }
  }
  throw new Error('No secure Tirion executable found; configure an absolute CRASHLAB_TIRION');
}
