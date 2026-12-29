#!/usr/bin/env node
/**
 * Create a Beads workspace filled with made-up issues, for trying the UI and
 * for the README screenshots.
 *
 *   node scripts/create-demo.js <new-folder>
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { demoIssues } from './demo-issues.js';

const target = process.argv[2];
if (!target) {
  console.error('Usage: node scripts/create-demo.js <new-folder>');
  process.exit(2);
}
const workspace = path.resolve(target);
if (existsSync(workspace) && readdirSync(workspace).length > 0) {
  console.error(`${workspace} is not empty. Pick a new folder.`);
  process.exit(2);
}
mkdirSync(workspace, { recursive: true });

/**
 * @param {string} command
 * @param {string[]} args
 * @param {string} [input]
 */
function run(command, args, input) {
  execFileSync(command, args, {
    cwd: workspace,
    env: { ...process.env, BEADS_ACTOR: 'mira' },
    input,
    stdio: ['pipe', 'ignore', 'inherit'],
    windowsHide: true
  });
}

const bd_bin = process.env.BD_BIN || 'bd';
run('git', ['init', '-q']);
run(bd_bin, ['init', '--prefix', 'kettle', '--non-interactive']);
run(bd_bin, ['config', 'set', 'status.custom', 'in_review:wip']);
const lines = demoIssues(Date.now()).map((issue) => JSON.stringify(issue));
run(bd_bin, ['import', '-'], lines.join('\n') + '\n');
console.log(`Demo workspace with ${lines.length} issues: ${workspace}`);
