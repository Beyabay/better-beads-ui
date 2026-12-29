/**
 * The Jira messages against the real `bd` and a fake Jira on localhost. Skipped
 * where `bd` with `jira push` is not installed.
 */
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { requestOnce } from '../test/ws-client.js';
import { attachWsServer } from './ws.js';

const bd_bin = process.env.BD_BIN || 'bd';

const REMOTE_ISSUE = {
  id: '10001',
  key: 'PROJ-1',
  fields: {
    summary: 'Written in Jira',
    status: { name: 'To Do', statusCategory: { key: 'new' } },
    priority: { name: 'Medium' },
    issuetype: { name: 'Task' },
    labels: [],
    created: '2026-12-01T10:00:00.000+0000',
    updated: '2026-12-01T10:00:00.000+0000'
  }
};

/** @type {string[]} */
const created_in_jira = [];
let reject_with = 0;

const jira = createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    res.setHeader('content-type', 'application/json');
    if (reject_with) {
      res.statusCode = reject_with;
      res.end(JSON.stringify({ errorMessages: ['Fake Jira says no'] }));
    } else if (req.url?.startsWith('/rest/api/3/search')) {
      res.end(JSON.stringify({ issues: [REMOTE_ISSUE], isLast: true }));
    } else if (req.method === 'POST' && req.url === '/rest/api/3/issue') {
      created_in_jira.push(JSON.parse(body).fields.summary);
      res.statusCode = 201;
      res.end(JSON.stringify({ id: '10002', key: 'PROJ-2' }));
    } else {
      res.end(JSON.stringify({ ...REMOTE_ISSUE, id: '10002', key: 'PROJ-2' }));
    }
  });
});

function hasBd() {
  try {
    execFileSync(bd_bin, ['jira', 'push', '--help'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

describe.skipIf(!hasBd())('jira with bd', { timeout: 60_000 }, () => {
  let cwd = '';

  /** @param {string[]} args */
  function bd(args) {
    return execFileSync(bd_bin, args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    });
  }

  /** @param {string} title */
  function createIssue(title) {
    return String(JSON.parse(bd(['create', title, '--json'])).id);
  }

  beforeAll(async () => {
    jira.listen(0, '127.0.0.1');
    await once(jira, 'listening');
    const address = /** @type {import('node:net').AddressInfo} */ (
      jira.address()
    );
    const url = `http://127.0.0.1:${address.port}`;
    cwd = mkdtempSync(path.join(os.tmpdir(), 'bdui-jira-'));
    // Nothing of the developer's own bd or Jira setup may reach these calls.
    for (const name of ['HOME', 'USERPROFILE', 'XDG_CONFIG_HOME']) {
      vi.stubEnv(name, cwd);
    }
    vi.stubEnv('BD_DISABLE_METRICS', '1');
    for (const role of ['AUTHOR', 'COMMITTER']) {
      vi.stubEnv(`GIT_${role}_NAME`, 'Tester');
      vi.stubEnv(`GIT_${role}_EMAIL`, 'tester@example.invalid');
    }
    vi.stubEnv('JIRA_URL', url);
    vi.stubEnv('JIRA_API_TOKEN', 'fake-token');
    vi.stubEnv('BD_JIRA_API_TOKEN', 'fake-token');
    vi.stubEnv('JIRA_USERNAME', 'tester@example.invalid');
    vi.stubEnv('JIRA_PROJECTS', 'PROJ');
    execFileSync('git', ['init', '-q'], { cwd });
    bd(['init', '--prefix', 'jr', '--non-interactive']);
    bd(['config', 'set', 'jira.url', url]);
    bd(['config', 'set', 'jira.project', 'PROJ']);
    attachWsServer(createServer(), { root_dir: cwd });
  }, 60_000);

  afterAll(() => {
    vi.unstubAllEnvs();
    jira.closeAllConnections();
    jira.close();
    rmSync(cwd, { recursive: true, force: true, maxRetries: 5 });
  });

  test('reports a configured workspace and what waits for a push', async () => {
    createIssue('Waiting');

    const reply = await requestOnce('jira-status');

    expect(reply).toMatchObject({
      ok: true,
      payload: { configured: true, last_sync: '', pending_push: 1 }
    });
  });

  test('pulls the issues of the Jira project', async () => {
    const reply = await requestOnce('jira-pull');

    expect(reply).toMatchObject({
      ok: true,
      payload: { summary: expect.stringContaining('Pulled 1 issues') }
    });
    expect(bd(['list', '--json'])).toContain('Written in Jira');
  });

  test('pushes only the named issue', async () => {
    const id = createIssue('Push me');
    createIssue('Leave me');
    created_in_jira.length = 0;

    const reply = await requestOnce('jira-push', { id });

    expect(reply).toMatchObject({
      ok: true,
      payload: { summary: expect.stringContaining('Pushed 1') }
    });
    expect(created_in_jira).toEqual(['Push me']);
  });

  test('fails for an issue that does not exist', async () => {
    const reply = await requestOnce('jira-push', { id: 'jr-nothing' });

    expect(reply.error.code).toBe('bd_error');
  });

  test('passes on why Jira rejected a push', async () => {
    const id = createIssue('Rejected');
    reject_with = 400;

    const reply = await requestOnce('jira-push', { id });
    reject_with = 0;

    expect(reply.error).toMatchObject({
      message: expect.stringContaining('Fake Jira says no')
    });
  });

  test('passes on why Jira rejected a pull', async () => {
    reject_with = 401;

    const reply = await requestOnce('jira-pull');
    reject_with = 0;

    expect(reply.error).toMatchObject({
      message: expect.stringContaining('401')
    });
  });
});
