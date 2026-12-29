import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { resolveWorkspaceDatabase } from './db.js';

/** @type {string} */
let root;
/** @type {string} */
let project;
/** @type {string} */
let worktree;

/**
 * @param {string} dir
 */
function writeMetadata(dir) {
  fs.mkdirSync(path.join(dir, '.beads'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.beads', 'metadata.json'), '{}');
}

/**
 * @param {string[]} args
 */
function git(...args) {
  execFileSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args],
    { cwd: project, stdio: 'pipe' }
  );
}

beforeEach(() => {
  vi.stubEnv('BEADS_DB', '');
  // Git answers with the long name of a folder that Windows also has a short
  // name for.
  root = fs.realpathSync.native(
    fs.mkdtempSync(path.join(os.tmpdir(), 'bdui-worktree-'))
  );
  project = path.join(root, 'project');
  worktree = path.join(root, 'worktree');
  fs.mkdirSync(project);
  git('init', '-q', '-b', 'main');
  git('commit', '-q', '--allow-empty', '--no-verify', '-m', 'first');
  git('worktree', 'add', '-q', '-b', 'feature', worktree);
});

afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

test('finds the database of the main project from a worktree', () => {
  writeMetadata(project);

  const database = resolveWorkspaceDatabase({ cwd: worktree });

  expect(database).toMatchObject({
    path: path.join(project, '.beads'),
    exists: true
  });
});

test('ignores metadata that git checked out into the worktree', () => {
  writeMetadata(project);
  writeMetadata(worktree);

  const database = resolveWorkspaceDatabase({ cwd: worktree });

  expect(database.path).toBe(path.join(project, '.beads'));
});

test('keeps a worktree with a database of its own', () => {
  writeMetadata(project);
  writeMetadata(worktree);
  fs.mkdirSync(path.join(worktree, '.beads', 'embeddeddolt'));
  const folder = path.join(worktree, 'src');
  fs.mkdirSync(folder);

  const database = resolveWorkspaceDatabase({ cwd: folder });

  expect(database.path).toBe(path.join(worktree, '.beads'));
});

test('keeps the worktree when the main project has no beads folder', () => {
  const folder = path.join(worktree, 'package');
  writeMetadata(folder);

  const database = resolveWorkspaceDatabase({ cwd: folder });

  expect(database.path).toBe(path.join(folder, '.beads'));
});
