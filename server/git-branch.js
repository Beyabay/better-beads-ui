import fs from 'node:fs';
import path from 'node:path';

/**
 * The git branch that is checked out in a folder, read from the files of git.
 *
 * @param {string} dir
 * @returns {string | undefined} Nothing outside a repository and for a detached HEAD.
 */
export function readGitBranch(dir) {
  const dot_git = findDotGit(path.resolve(dir));
  if (!dot_git) {
    return undefined;
  }
  try {
    const head = fs.readFileSync(
      path.join(resolveGitDir(dot_git), 'HEAD'),
      'utf8'
    );
    return /^ref: refs\/heads\/(.+)/.exec(head)?.[1].trim();
  } catch {
    return undefined;
  }
}

/**
 * @param {string} start
 * @returns {string | null}
 */
export function findDotGit(start) {
  const dot_git = path.join(start, '.git');
  if (fs.existsSync(dot_git)) {
    return dot_git;
  }
  const parent = path.dirname(start);
  return parent === start ? null : findDotGit(parent);
}

/**
 * In a worktree or submodule `.git` is a file that names the real folder.
 *
 * @param {string} dot_git
 * @returns {string}
 */
export function resolveGitDir(dot_git) {
  if (fs.statSync(dot_git).isDirectory()) {
    return dot_git;
  }
  const link = fs.readFileSync(dot_git, 'utf8').replace(/^gitdir:/, '');
  return path.resolve(path.dirname(dot_git), link.trim());
}
