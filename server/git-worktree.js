import fs from 'node:fs';
import path from 'node:path';
import { findDotGit, resolveGitDir } from './git-branch.js';

/**
 * The main project of a folder in a git worktree. `bd` uses the database of
 * the main project there, unless the worktree has one of its own.
 *
 * @param {string} dir
 * @returns {string | null} Null when `bd` looks for the database in the folder itself.
 */
export function findMainProject(dir) {
  const start = path.resolve(dir);
  const dot_git = findDotGit(start);
  if (!dot_git || hasOwnDatabase(start, path.dirname(dot_git))) {
    return null;
  }
  const common_dir = readCommonDir(dot_git);
  const main_project = common_dir && path.dirname(common_dir);
  return main_project && fs.existsSync(path.join(main_project, '.beads'))
    ? main_project
    : null;
}

/**
 * @param {string} dir
 * @param {string} worktree
 * @returns {boolean}
 */
function hasOwnDatabase(dir, worktree) {
  return (
    fs.existsSync(path.join(dir, '.beads', 'embeddeddolt')) ||
    (dir !== worktree && hasOwnDatabase(path.dirname(dir), worktree))
  );
}

/**
 * The git folder that a worktree shares with its main project.
 *
 * @param {string} dot_git
 * @returns {string | null} Null outside a worktree.
 */
function readCommonDir(dot_git) {
  try {
    const git_dir = resolveGitDir(dot_git);
    const link = fs.readFileSync(path.join(git_dir, 'commondir'), 'utf8');
    return path.resolve(git_dir, link.trim());
  } catch {
    return null;
  }
}
