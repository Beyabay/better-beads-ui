import fs from 'node:fs';
import path from 'node:path';

/**
 * What to spawn to run bd: the arguments of bd follow `args`.
 *
 * @typedef {{ command: string, args: string[] }} BdCommand
 */

/**
 * Find the bd executable: `BD_BIN`, or `bd` on the PATH.
 *
 * Windows starts only .exe files without a shell. npm installs a `bd.cmd`
 * there, so this looks up the script which that file runs.
 *
 * @param {Record<string, string | undefined>} [env]
 * @param {string} [platform]
 * @returns {BdCommand | null}
 */
export function findBd(env = process.env, platform = process.platform) {
  const name = env.BD_BIN || 'bd';
  const folders = /[\\/]/.test(name)
    ? ['']
    : (env.PATH || '').split(path.delimiter).filter(Boolean);
  const extensions =
    platform === 'win32' && !/\.(com|exe|bat|cmd|js)$/i.test(name)
      ? (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').toLowerCase().split(';')
      : [''];
  for (const folder of folders) {
    for (const extension of extensions) {
      const command = toCommand(path.resolve(folder, name + extension));
      if (command) {
        return command;
      }
    }
  }
  return null;
}

/**
 * @param {string} file
 * @returns {BdCommand | null}
 */
function toCommand(file) {
  if (!isExecutable(file)) {
    return null;
  }
  if (/\.(cmd|bat)$/i.test(file)) {
    // The last line of a shim: node "%dp0%\node_modules\@beads\bd\bin\bd.js" %*
    const target = fs
      .readFileSync(file, 'utf8')
      .match(/"%(?:~dp0|dp0%)\\([^"]+)"\s+%\*/i)?.[1];
    return target
      ? toCommand(path.join(path.dirname(file), ...target.split('\\')))
      : null;
  }
  if (/\.js$/i.test(file)) {
    // The script of @beads/bd only starts the bd.exe next to it.
    const exe = file.replace(/\.js$/i, '.exe');
    return isExecutable(exe)
      ? { command: exe, args: [] }
      : { command: process.execPath, args: [file] };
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
