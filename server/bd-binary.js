import fs from 'node:fs';
import path from 'node:path';

/**
 * What to spawn to run a program: its own arguments follow `args`.
 *
 * @typedef {{ command: string, args: string[] }} BdCommand
 */

/**
 * Find the bd executable: `BD_BIN`, or `bd` on the PATH.
 *
 * @param {Record<string, string | undefined>} [env]
 * @param {string} [platform]
 * @returns {BdCommand | null}
 */
export function findBd(env = process.env, platform = process.platform) {
  return findCommand(env.BD_BIN || 'bd', env, platform);
}

/**
 * Find a program, given as a path or by its name on the PATH. Left to itself,
 * Windows would first look in the folder the program runs in, which is the
 * project somebody else may have written.
 *
 * Windows starts only .exe files without a shell. npm installs a `bd.cmd`
 * there, so this looks up the script which that file runs.
 *
 * @param {string} name
 * @param {Record<string, string | undefined>} [env]
 * @param {string} [platform]
 * @returns {BdCommand | null}
 */
export function findCommand(
  name,
  env = process.env,
  platform = process.platform
) {
  const folders = /[\\/]/.test(name)
    ? ['']
    : (env.PATH || '').split(path.delimiter).filter(Boolean);
  const extensions =
    platform === 'win32' && !/\.(com|exe|bat|cmd|js)$/i.test(name)
      ? (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').toLowerCase().split(';')
      : [''];
  for (const folder of folders) {
    for (const extension of extensions) {
      const command = toCommand(
        path.resolve(folder, name + extension),
        platform
      );
      if (command) {
        return command;
      }
    }
  }
  return null;
}

/**
 * @param {string} file
 * @param {string} platform
 * @returns {BdCommand | null}
 */
function toCommand(file, platform) {
  if (!isExecutable(file)) {
    return null;
  }
  if (/\.(cmd|bat)$/i.test(file)) {
    // The last line of a shim: node "%dp0%\node_modules\@beads\bd\bin\bd.js" %*
    const target = fs
      .readFileSync(file, 'utf8')
      .match(/"%(?:~dp0|dp0%)\\([^"]+)"\s+%\*/i)?.[1];
    return target
      ? toCommand(
          path.join(path.dirname(file), ...target.split('\\')),
          platform
        )
      : null;
  }
  const script = fs.realpathSync(file);
  if (/\.js$/i.test(script)) {
    // The script of @beads/bd only starts the bd or bd.exe next to it.
    const extension = platform === 'win32' ? '.exe' : '';
    const binary = script.replace(/\.js$/i, extension);
    return isExecutable(binary)
      ? { command: binary, args: [] }
      : { command: process.execPath, args: [script] };
  }
  return { command: file, args: [] };
}

/**
 * @param {string} file
 */
function isExecutable(file) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}
