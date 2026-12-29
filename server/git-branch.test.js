import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { readGitBranch } from './git-branch.js';

/** @type {string} */
let root;
/** @type {string} */
let repo;

/**
 * @param {string[]} args
 */
function git(...args) {
  execFileSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args],
    { cwd: repo, stdio: 'pipe' }
  );
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'bdui-branch-'));
  repo = path.join(root, 'repo');
  fs.mkdirSync(path.join(repo, 'packages', 'app'), { recursive: true });
  git('init', '-q', '-b', 'main');
  git('commit', '-q', '--allow-empty', '--no-verify', '-m', 'first');
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

test('reads the branch of a repository', () => {
  git('checkout', '-q', '-b', 'feature/new-board');

  const branch = readGitBranch(repo);

  expect(branch).toBe('feature/new-board');
});

test('reads the branch from a folder inside the repository', () => {
  const branch = readGitBranch(path.join(repo, 'packages', 'app'));

  expect(branch).toBe('main');
});

test('reads the branch of a worktree', () => {
  const worktree = path.join(root, 'worktree');
  git('worktree', 'add', '-q', '-b', 'hotfix', worktree);

  const branch = readGitBranch(worktree);

  expect(branch).toBe('hotfix');
});

test('follows a relative link to the git folder', () => {
  const linked = path.join(root, 'linked');
  fs.mkdirSync(linked);
  fs.writeFileSync(path.join(linked, '.git'), 'gitdir: ../repo/.git\n');

  const branch = readGitBranch(linked);

  expect(branch).toBe('main');
});

test('reports no branch for a detached HEAD', () => {
  git('checkout', '-q', '--detach');

  const branch = readGitBranch(repo);

  expect(branch).toBeUndefined();
});

test.each(['missing', 'broken'])(
  'reports no branch for a %s folder',
  (name) => {
    fs.mkdirSync(path.join(root, 'broken'));
    fs.writeFileSync(path.join(root, 'broken', '.git'), 'gitdir: nowhere');

    const branch = readGitBranch(path.join(root, name));

    expect(branch).toBeUndefined();
  }
);
