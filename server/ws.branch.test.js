import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { registerWorkspace } from './registry-watcher.js';
import { attachWsServer, handleMessage } from './ws.js';

/** @type {string} */
let root;
/** @type {string} */
let workspace;

/**
 * @param {string} type
 * @returns {Promise<any>} The payload of the reply.
 */
async function request(type) {
  const send = vi.fn();
  await handleMessage(
    /** @type {any} */ ({ send }),
    Buffer.from(JSON.stringify({ id: '1', type, payload: {} }))
  );
  return JSON.parse(send.mock.calls[0][0]).payload;
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'bdui-ws-branch-'));
  vi.stubEnv('BEADS_REGISTRY_DIR', root);
  workspace = path.join(root, 'project');
  fs.mkdirSync(path.join(workspace, '.git'), { recursive: true });
  fs.writeFileSync(
    path.join(workspace, '.git', 'HEAD'),
    'ref: refs/heads/redesign\n'
  );
  registerWorkspace({ path: workspace, database: 'db' });
  attachWsServer(createServer(), { root_dir: workspace }).wss.close();
});

afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

test('list-workspaces names the git branch of each workspace', async () => {
  const { workspaces, current } = await request('list-workspaces');

  expect(workspaces).toMatchObject([{ path: workspace, branch: 'redesign' }]);
  expect(current).toMatchObject({ root_dir: workspace, branch: 'redesign' });
});

test('get-workspace names the git branch', async () => {
  const current = await request('get-workspace');

  expect(current).toMatchObject({ root_dir: workspace, branch: 'redesign' });
});
