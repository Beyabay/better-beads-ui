import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { findBd } from './bd-binary.js';

const NPM_SHIM = `@ECHO off
GOTO start
:find_dp0
SET dp0=%~dp0
EXIT /b
:start
SETLOCAL
CALL :find_dp0

IF EXIST "%dp0%\\node.exe" (
  SET "_prog=%dp0%\\node.exe"
) ELSE (
  SET "_prog=node"
  SET PATHEXT=%PATHEXT:;.JS;=;%
)

endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@beads\\bd\\bin\\bd.js" %*
`;
const PNPM_SHIM = `@SETLOCAL
@IF EXIST "%~dp0\\node.exe" (
  "%~dp0\\node.exe"  "%~dp0\\node_modules\\@beads\\bd\\bin\\bd.js" %*
) ELSE (
  node  "%~dp0\\node_modules\\@beads\\bd\\bin\\bd.js" %*
)
`;

/** @type {string} */
let root;

/**
 * @param {string} relative_path
 * @param {string} [content]
 * @returns {string} The absolute path.
 */
function addFile(relative_path, content = '') {
  const file = path.join(root, relative_path);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, { mode: 0o755 });
  return file;
}

/**
 * @param {...string} folders
 */
function windowsEnv(...folders) {
  return {
    PATH: folders.map((f) => path.join(root, f)).join(path.delimiter),
    PATHEXT: '.COM;.EXE;.BAT;.CMD'
  };
}

beforeEach(() => {
  root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'bdui-binary-'))
  );
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('findBd on Windows', () => {
  test('finds bd.exe in a later folder of PATH', () => {
    const exe = addFile('tools/bd.exe');

    const bd = findBd(windowsEnv('empty', 'tools'), 'win32');

    expect(bd).toEqual({ command: exe, args: [] });
  });

  test.each([
    ['npm', NPM_SHIM],
    ['pnpm', PNPM_SHIM]
  ])('runs the script behind the shim of %s with node', (_name, shim) => {
    addFile('npm/bd', '#!/bin/sh');
    addFile('npm/bd.cmd', shim);
    const script = addFile('npm/node_modules/@beads/bd/bin/bd.js');

    const bd = findBd(windowsEnv('npm'), 'win32');

    expect(bd).toEqual({ command: process.execPath, args: [script] });
  });

  test('prefers the exe next to the script behind the shim', () => {
    addFile('npm/bd.cmd', NPM_SHIM);
    addFile('npm/node_modules/@beads/bd/bin/bd.js');
    const exe = addFile('npm/node_modules/@beads/bd/bin/bd.exe');

    const bd = findBd(windowsEnv('npm'), 'win32');

    expect(bd).toEqual({ command: exe, args: [] });
  });

  test('skips a batch file it cannot run without a shell', () => {
    addFile('own/bd.cmd', '@echo custom %*');
    const exe = addFile('tools/bd.exe');

    const bd = findBd(windowsEnv('own', 'tools'), 'win32');

    expect(bd).toEqual({ command: exe, args: [] });
  });

  test('follows BD_BIN to a shim', () => {
    const shim = addFile('npm/bd.cmd', NPM_SHIM);
    const script = addFile('npm/node_modules/@beads/bd/bin/bd.js');

    const bd = findBd({ BD_BIN: shim, PATH: '' }, 'win32');

    expect(bd).toEqual({ command: process.execPath, args: [script] });
  });

  test('adds the extension to a BD_BIN without one', () => {
    const exe = addFile('tools/bd.exe');

    const bd = findBd(
      { ...windowsEnv(), BD_BIN: path.join(root, 'tools', 'bd') },
      'win32'
    );

    expect(bd).toEqual({ command: exe, args: [] });
  });

  test('returns null when bd is not installed', () => {
    addFile('npm/bd', '#!/bin/sh');

    const bd = findBd(windowsEnv('npm'), 'win32');

    expect(bd).toBeNull();
  });
});

describe('findBd elsewhere', () => {
  test('finds bd on PATH', () => {
    const file = addFile('bin/bd');

    const bd = findBd(windowsEnv('empty', 'bin'), 'linux');

    expect(bd).toEqual({ command: file, args: [] });
  });

  // Making a link takes special rights on Windows.
  test.skipIf(process.platform === 'win32')(
    'runs the bd next to the script that npm links to',
    () => {
      const bin = 'lib/node_modules/@beads/bd/bin';
      const script = addFile(`${bin}/bd.js`);
      const real_bd = addFile(`${bin}/bd`);
      fs.mkdirSync(path.join(root, 'bin'));
      fs.symlinkSync(script, path.join(root, 'bin/bd'));

      const bd = findBd(windowsEnv('bin'), 'linux');

      expect(bd).toEqual({ command: real_bd, args: [] });
    }
  );

  test('uses BD_BIN', () => {
    const file = addFile('bin/other-bd');

    const bd = findBd({ BD_BIN: file, PATH: '' }, 'linux');

    expect(bd).toEqual({ command: file, args: [] });
  });

  test('returns null when BD_BIN does not exist', () => {
    const bd = findBd({ BD_BIN: path.join(root, 'gone') }, 'linux');

    expect(bd).toBeNull();
  });
});
