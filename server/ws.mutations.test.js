import path from 'node:path';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { runBd, runBdJson } from './bd.js';
import { handleMessage } from './ws.js';

vi.mock('./bd.js', () => ({ runBdJson: vi.fn(), runBd: vi.fn() }));

// Ensure clean mock state for each test
beforeEach(() => {
  /** @type {import('vitest').Mock} */ (runBd).mockReset();
  /** @type {import('vitest').Mock} */ (runBdJson).mockReset();
});

function makeStubSocket() {
  return {
    sent: /** @type {string[]} */ ([]),
    readyState: 1,
    OPEN: 1,
    /** @param {string} msg */
    send(msg) {
      this.sent.push(String(msg));
    }
  };
}

/**
 * @param {Record<string, unknown>} payload
 * @returns {Promise<any>} The reply.
 */
async function createIssue(payload) {
  const ws = makeStubSocket();
  await handleMessage(
    /** @type {any} */ (ws),
    Buffer.from(JSON.stringify({ id: 'c', type: 'create-issue', payload }))
  );
  return JSON.parse(ws.sent[0]);
}

describe('ws mutation handlers', () => {
  test('update-status validates and returns updated issue', async () => {
    const mRun = /** @type {import('vitest').Mock} */ (runBd);
    const mJson = /** @type {import('vitest').Mock} */ (runBdJson);
    mRun.mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' });
    mJson.mockResolvedValueOnce({
      code: 0,
      stdoutJson: { id: 'UI-7', status: 'in_progress' }
    });
    const ws = makeStubSocket();
    const req = {
      id: 'r1',
      type: 'update-status',
      payload: { id: 'UI-7', status: 'in_progress' }
    };
    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(JSON.stringify(req))
    );
    const obj = JSON.parse(ws.sent[ws.sent.length - 1]);
    expect(obj.ok).toBe(true);
    expect(obj.payload.status).toBe('in_progress');
  });

  test('update-status accepts blocked and deferred', async () => {
    for (const status of ['blocked', 'deferred']) {
      const mRun = /** @type {import('vitest').Mock} */ (runBd);
      const mJson = /** @type {import('vitest').Mock} */ (runBdJson);
      mRun.mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' });
      mJson.mockResolvedValueOnce({
        code: 0,
        stdoutJson: { id: 'UI-7', status }
      });
      const ws = makeStubSocket();
      const req = {
        id: `r-${status}`,
        type: 'update-status',
        payload: { id: 'UI-7', status }
      };
      await handleMessage(
        /** @type {any} */ (ws),
        Buffer.from(JSON.stringify(req))
      );
      const obj = JSON.parse(ws.sent[ws.sent.length - 1]);
      expect(obj.ok).toBe(true);
      expect(obj.payload.status).toBe(status);
      expect(mRun.mock.calls[mRun.mock.calls.length - 1][0]).toEqual([
        'update',
        'UI-7',
        '--status',
        status
      ]);
    }
  });

  test('update-status rejects machine-managed statuses', async () => {
    for (const status of ['pinned', 'hooked']) {
      const ws = makeStubSocket();
      const req = {
        id: `r-${status}`,
        type: 'update-status',
        payload: { id: 'UI-7', status }
      };
      await handleMessage(
        /** @type {any} */ (ws),
        Buffer.from(JSON.stringify(req))
      );
      const obj = JSON.parse(ws.sent[ws.sent.length - 1]);
      expect(obj.ok).toBe(false);
      expect(obj.error.code).toBe('bad_request');
    }
  });

  test('update-status invalid payload yields bad_request', async () => {
    const ws = makeStubSocket();
    const req = {
      id: 'r2',
      type: 'update-status',
      payload: { id: 'UI-7', status: 'bogus' }
    };
    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(JSON.stringify(req))
    );
    const obj = JSON.parse(ws.sent[ws.sent.length - 1]);
    expect(obj.ok).toBe(false);
    expect(obj.error.code).toBe('bad_request');
  });

  test('update-priority success path', async () => {
    const mRun = /** @type {import('vitest').Mock} */ (runBd);
    const mJson = /** @type {import('vitest').Mock} */ (runBdJson);
    mRun.mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' });
    mJson.mockResolvedValueOnce({
      code: 0,
      stdoutJson: { id: 'UI-7', priority: 1 }
    });
    const ws = makeStubSocket();
    const req = {
      id: 'r3',
      type: 'update-priority',
      payload: { id: 'UI-7', priority: 1 }
    };
    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(JSON.stringify(req))
    );
    const obj = JSON.parse(ws.sent[ws.sent.length - 1]);
    expect(obj.ok).toBe(true);
    expect(obj.payload.priority).toBe(1);
  });

  test('update-priority invalid payload yields bad_request', async () => {
    const ws = makeStubSocket();
    const req = {
      id: 'r3bad',
      type: 'update-priority',
      payload: { id: 'UI-7', priority: 9 }
    };
    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(JSON.stringify(req))
    );
    const obj = JSON.parse(ws.sent[ws.sent.length - 1]);
    expect(obj.ok).toBe(false);
    expect(obj.error && obj.error.code).toBe('bad_request');
  });

  test('edit-text title success', async () => {
    const mRun = /** @type {import('vitest').Mock} */ (runBd);
    const mJson = /** @type {import('vitest').Mock} */ (runBdJson);
    mRun.mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' });
    mJson.mockResolvedValueOnce({
      code: 0,
      stdoutJson: { id: 'UI-7', title: 'New' }
    });
    const ws = makeStubSocket();
    const req = {
      id: 'r4',
      type: 'edit-text',
      payload: { id: 'UI-7', field: 'title', value: 'New' }
    };
    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(JSON.stringify(req))
    );
    const obj = JSON.parse(ws.sent[ws.sent.length - 1]);
    expect(obj.ok).toBe(true);
    expect(obj.payload.title).toBe('New');
  });

  test('update-type validates and invokes bd with --type', async () => {
    const mRun = /** @type {import('vitest').Mock} */ (runBd);
    const mJson = /** @type {import('vitest').Mock} */ (runBdJson);
    mRun.mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' });
    mJson.mockResolvedValueOnce({
      code: 0,
      stdoutJson: { id: 'UI-7', issue_type: 'feature' }
    });
    const ws = makeStubSocket();
    const req = {
      id: 'rut',
      type: /** @type {any} */ ('update-type'),
      payload: { id: 'UI-7', type: 'feature' }
    };
    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(JSON.stringify(req))
    );
    const call = mRun.mock.calls[mRun.mock.calls.length - 1];
    expect(call[0]).toEqual(['update', 'UI-7', '--type', 'feature']);
    const obj = JSON.parse(ws.sent[ws.sent.length - 1]);
    expect(obj.ok).toBe(true);
    expect(obj.payload.issue_type).toBe('feature');
  });

  test.each(['decision', 'spike', 'story', 'milestone'])(
    'update-type accepts %s type',
    async (type) => {
      const mRun = /** @type {import('vitest').Mock} */ (runBd);
      const mJson = /** @type {import('vitest').Mock} */ (runBdJson);
      mRun.mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' });
      mJson.mockResolvedValueOnce({
        code: 0,
        stdoutJson: { id: 'UI-9', issue_type: type }
      });
      const ws = makeStubSocket();
      const req = {
        id: 'rut2',
        type: /** @type {any} */ ('update-type'),
        payload: { id: 'UI-9', type }
      };
      await handleMessage(
        /** @type {any} */ (ws),
        Buffer.from(JSON.stringify(req))
      );
      const call = mRun.mock.calls[mRun.mock.calls.length - 1];
      expect(call[0]).toEqual(['update', 'UI-9', '--type', type]);
      const obj = JSON.parse(ws.sent[ws.sent.length - 1]);
      expect(obj.ok).toBe(true);
      expect(obj.payload.issue_type).toBe(type);
    }
  );

  test.each([
    'bug',
    'feature',
    'task',
    'epic',
    'chore',
    'decision',
    'spike',
    'story',
    'milestone'
  ])(
    'creates the requested %s type without silently defaulting',
    async (type) => {
      const mJson = /** @type {import('vitest').Mock} */ (runBdJson);
      mJson.mockResolvedValueOnce({ code: 0, stdoutJson: { id: 'UI-99' } });
      const ws = makeStubSocket();

      await handleMessage(
        /** @type {any} */ (ws),
        Buffer.from(
          JSON.stringify({
            id: 'create-type',
            type: 'create-issue',
            payload: { title: 'Typed issue', type }
          })
        )
      );

      expect(mJson.mock.calls[0][0]).toEqual([
        'create',
        '--json',
        '--title=Typed issue',
        `--type=${type}`
      ]);
      expect(JSON.parse(ws.sent[ws.sent.length - 1]).ok).toBe(true);
    }
  );

  test('rejects an explicit unsupported create type instead of creating a task', async () => {
    const mJson = /** @type {import('vitest').Mock} */ (runBdJson);
    const ws = makeStubSocket();

    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(
        JSON.stringify({
          id: 'bad-create-type',
          type: 'create-issue',
          payload: { title: 'Invalid type', type: 'typo' }
        })
      )
    );

    expect(JSON.parse(ws.sent[ws.sent.length - 1]).error?.code).toBe(
      'bad_request'
    );
    expect(mJson).not.toHaveBeenCalled();
  });

  test('update-type invalid payload yields bad_request', async () => {
    const ws = makeStubSocket();
    const req = {
      id: 'rut3',
      type: /** @type {any} */ ('update-type'),
      payload: { id: 'UI-7', type: 'bogus' }
    };
    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(JSON.stringify(req))
    );
    const obj = JSON.parse(ws.sent[ws.sent.length - 1]);
    expect(obj.ok).toBe(false);
    expect(obj.error.code).toBe('bad_request');
  });

  test('update-assignee validates and returns updated issue', async () => {
    const mRun = /** @type {import('vitest').Mock} */ (runBd);
    const mJson = /** @type {import('vitest').Mock} */ (runBdJson);
    mRun.mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' });
    mJson.mockResolvedValueOnce({ code: 0, stdoutJson: { id: 'UI-2' } });
    const ws = makeStubSocket();
    const req = {
      id: 'rua',
      type: /** @type {any} */ ('update-assignee'),
      payload: { id: 'UI-2', assignee: 'max' }
    };
    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(JSON.stringify(req))
    );
    const call = mRun.mock.calls[mRun.mock.calls.length - 1];
    expect(call[0][0]).toBe('update');
    expect(call[0].includes('--assignee')).toBe(true);
    const obj = JSON.parse(ws.sent[ws.sent.length - 1]);
    expect(obj.ok).toBe(true);
    expect(obj.payload.id).toBe('UI-2');
  });

  test('update-assignee allows clearing with empty string', async () => {
    const mRun = /** @type {import('vitest').Mock} */ (runBd);
    const mJson = /** @type {import('vitest').Mock} */ (runBdJson);
    mRun.mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' });
    mJson.mockResolvedValueOnce({ code: 0, stdoutJson: { id: 'UI-31' } });
    const ws = makeStubSocket();
    const req = {
      id: 'rua2',
      type: /** @type {any} */ ('update-assignee'),
      payload: { id: 'UI-31', assignee: '' }
    };
    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(JSON.stringify(req))
    );
    const call = mRun.mock.calls[mRun.mock.calls.length - 1];
    expect(call[0]).toEqual(['update', 'UI-31', '--assignee', '']);
    const obj = JSON.parse(ws.sent[ws.sent.length - 1]);
    expect(obj.ok).toBe(true);
    expect(obj.payload.id).toBe('UI-31');
  });

  test('edit-text acceptance success', async () => {
    const mRun = /** @type {import('vitest').Mock} */ (runBd);
    const mJson = /** @type {import('vitest').Mock} */ (runBdJson);
    mRun.mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' });
    mJson.mockResolvedValueOnce({
      code: 0,
      stdoutJson: { id: 'UI-7', acceptance: 'Done when...' }
    });
    const ws = makeStubSocket();
    const req = {
      id: 'r4a',
      type: 'edit-text',
      payload: { id: 'UI-7', field: 'acceptance', value: 'Done when...' }
    };
    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(JSON.stringify(req))
    );
    const obj = JSON.parse(ws.sent[ws.sent.length - 1]);
    expect(obj.ok).toBe(true);
    expect(obj.payload.acceptance).toBe('Done when...');
    // Verify correct flag mapping for acceptance
    expect(mRun.mock.calls[0][0]).toEqual([
      'update',
      'UI-7',
      '--acceptance-criteria',
      'Done when...'
    ]);
  });

  test('edit-text notes success', async () => {
    const mRun = /** @type {import('vitest').Mock} */ (runBd);
    const mJson = /** @type {import('vitest').Mock} */ (runBdJson);
    mRun.mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' });
    mJson.mockResolvedValueOnce({
      code: 0,
      stdoutJson: { id: 'UI-12', notes: 'Some note' }
    });
    const ws = makeStubSocket();
    const req = {
      id: 'r4n',
      type: 'edit-text',
      payload: { id: 'UI-12', field: 'notes', value: 'Some note' }
    };
    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(JSON.stringify(req))
    );
    const obj = JSON.parse(ws.sent[ws.sent.length - 1]);
    expect(obj.ok).toBe(true);
    expect(obj.payload.notes).toBe('Some note');
    // Verify correct flag mapping for notes
    expect(mRun.mock.calls[0][0]).toEqual([
      'update',
      'UI-12',
      '--notes',
      'Some note'
    ]);
  });

  test('edit-text description success and flag mapping', async () => {
    const mRun = /** @type {import('vitest').Mock} */ (runBd);
    const mJson = /** @type {import('vitest').Mock} */ (runBdJson);
    mRun.mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' });
    mJson.mockResolvedValueOnce({
      code: 0,
      stdoutJson: { id: 'UI-7', description: 'New desc' }
    });
    const ws = makeStubSocket();
    const req = {
      id: 'r4b',
      type: 'edit-text',
      payload: { id: 'UI-7', field: 'description', value: 'New desc' }
    };
    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(JSON.stringify(req))
    );
    // Verify bd call flag mapping
    const call = mRun.mock.calls[mRun.mock.calls.length - 1][0];
    expect(call).toEqual(['update', 'UI-7', '--description', 'New desc']);
    const obj = JSON.parse(ws.sent[ws.sent.length - 1]);
    expect(obj.ok).toBe(true);
    expect(obj.payload.description).toBe('New desc');
  });

  test('edit-text design success and flag mapping', async () => {
    const mRun = /** @type {import('vitest').Mock} */ (runBd);
    const mJson = /** @type {import('vitest').Mock} */ (runBdJson);
    mRun.mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' });
    mJson.mockResolvedValueOnce({
      code: 0,
      stdoutJson: { id: 'UI-8', design: 'New design' }
    });
    const ws = makeStubSocket();
    const req = {
      id: 'r4d',
      type: 'edit-text',
      payload: { id: 'UI-8', field: 'design', value: 'New design' }
    };
    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(JSON.stringify(req))
    );
    const call = mRun.mock.calls[mRun.mock.calls.length - 1][0];
    expect(call).toEqual(['update', 'UI-8', '--design', 'New design']);
    const obj = JSON.parse(ws.sent[ws.sent.length - 1]);
    expect(obj.ok).toBe(true);
    expect(obj.payload.design).toBe('New design');
  });

  test('dep-add returns updated issue (view_id)', async () => {
    const mRun = /** @type {import('vitest').Mock} */ (runBd);
    const mJson = /** @type {import('vitest').Mock} */ (runBdJson);
    mRun.mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' });
    mJson.mockResolvedValueOnce({
      code: 0,
      stdoutJson: { id: 'UI-7', dependencies: [] }
    });
    const ws = makeStubSocket();
    const req = {
      id: 'r5',
      type: 'dep-add',
      payload: { a: 'UI-7', b: 'UI-1', view_id: 'UI-7' }
    };
    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(JSON.stringify(req))
    );
    const obj = JSON.parse(ws.sent[ws.sent.length - 1]);
    expect(obj.ok).toBe(true);
    expect(obj.payload.id).toBe('UI-7');
  });

  test('dep-remove bad payload yields bad_request', async () => {
    const ws = makeStubSocket();
    const req = { id: 'r6', type: 'dep-remove', payload: { a: '' } };
    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(JSON.stringify(req))
    );
    const obj = JSON.parse(ws.sent[ws.sent.length - 1]);
    expect(obj.ok).toBe(false);
    expect(obj.error.code).toBe('bad_request');
  });

  test('create-issue passes every field to one bd call', async () => {
    const mJson = /** @type {import('vitest').Mock} */ (runBdJson);
    mJson.mockResolvedValueOnce({ code: 0, stdoutJson: { id: 'UI-1.2' } });

    await createIssue({
      title: '-New',
      type: 'task',
      priority: 0,
      description: '- first',
      labels: ['ui', 'a,b', 'say "hi"', '-x'],
      assignee: 'mira',
      parent: 'UI-1',
      due: '2027-02-03'
    });

    expect(mJson).toHaveBeenCalledTimes(1);
    expect(mJson.mock.calls[0][0]).toEqual([
      'create',
      '--json',
      '--title=-New',
      '--type=task',
      '--priority=0',
      '--labels="ui","a,b","say ""hi""","-x"',
      '--description=- first',
      '--assignee=mira',
      '--parent=UI-1',
      '--due=2027-02-03T10:00:00Z'
    ]);
  });

  test('create-issue replies with the id bd gave the issue', async () => {
    const mJson = /** @type {import('vitest').Mock} */ (runBdJson);
    mJson.mockResolvedValueOnce({ code: 0, stdoutJson: { id: 'UI-99' } });

    const reply = await createIssue({ title: 'New item' });

    expect(reply.payload).toEqual({ created: true, id: 'UI-99' });
  });

  test('create-issue leaves out empty fields', async () => {
    const mJson = /** @type {import('vitest').Mock} */ (runBdJson);
    mJson.mockResolvedValueOnce({ code: 0, stdoutJson: { id: 'UI-99' } });

    await createIssue({
      title: 'New item',
      description: '',
      labels: [],
      assignee: '',
      parent: '',
      due: ''
    });

    expect(mJson.mock.calls[0][0]).toEqual([
      'create',
      '--json',
      '--title=New item'
    ]);
  });

  test.each([
    { labels: 'ui' },
    { labels: ['ui', 3] },
    { labels: [' '] },
    { assignee: 7 },
    { parent: {} },
    { due: 'tomorrow' },
    { due: '2027-02-31' }
  ])('create-issue rejects %o', async (fields) => {
    const reply = await createIssue({ title: 'New item', ...fields });

    expect(reply.error.code).toBe('bad_request');
    expect(runBdJson).not.toHaveBeenCalled();
  });

  test('create-issue passes the error of bd on', async () => {
    const mJson = /** @type {import('vitest').Mock} */ (runBdJson);
    mJson.mockResolvedValueOnce({ code: 1, stderr: 'parent not found' });

    const reply = await createIssue({ title: 'New item', parent: 'UI-0' });

    expect(reply.error).toMatchObject({
      code: 'bd_error',
      message: 'parent not found'
    });
  });

  test.each([
    ['update-status', { id: '--db=/other', status: 'open' }],
    ['add-comment', { id: '--db=/other', text: 'hi' }],
    ['delete-issue', { id: ' --db=/other' }],
    ['delete-issue', { id: ['--db=/other'] }],
    ['get-comments', { id: '--db=/other' }],
    ['update-due', { id: '--db=/other', due: '' }],
    ['create-issue', { title: 'New', parent: '--db=/other' }],
    [
      'subscribe-list',
      { id: 's', type: 'issue-detail', params: { id: ['--db=/other'] } }
    ],
    ['dep-add', { a: 'UI-1', b: '--db=/other' }],
    ['dep-add', { a: 'UI-1', b: 'UI-2', view_id: '--db=/other' }],
    ['subscribe-list', { id: 's', type: 'issue-detail', params: { id: '-x' } }],
    [
      'subscribe-list',
      { id: 's', type: 'all-issues', params: { parent: '-x' } }
    ]
  ])(
    '%s refuses an issue id that bd reads as a flag',
    async (type, payload) => {
      const ws = makeStubSocket();

      await handleMessage(
        /** @type {any} */ (ws),
        Buffer.from(JSON.stringify({ id: 'flag-id', type, payload }))
      );

      expect(JSON.parse(ws.sent[0]).error.code).toBe('bad_request');
      expect(runBd).not.toHaveBeenCalled();
      expect(runBdJson).not.toHaveBeenCalled();
    }
  );

  test('write handlers run bd in the active workspace cwd', async () => {
    const mRun = /** @type {import('vitest').Mock} */ (runBd);
    const mJson = /** @type {import('vitest').Mock} */ (runBdJson);

    // Set the active workspace first.
    const ws = makeStubSocket();
    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(
        JSON.stringify({
          id: 'sw',
          type: 'set-workspace',
          payload: { path: '/tmp/bdui-ws-test-fixture' }
        })
      )
    );

    mRun.mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' });
    mJson.mockResolvedValueOnce({
      code: 0,
      stdoutJson: { id: 'UI-7', status: 'in_progress' }
    });
    const req = {
      id: 'r-cwd',
      type: 'update-status',
      payload: { id: 'UI-7', status: 'in_progress' }
    };
    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(JSON.stringify(req))
    );

    expect(mRun).toHaveBeenCalledWith(
      ['update', 'UI-7', '--status', 'in_progress'],
      expect.objectContaining({
        cwd: path.resolve('/tmp/bdui-ws-test-fixture')
      })
    );
  });

  test('update-type runs bd in the active workspace cwd', async () => {
    const mRun = /** @type {import('vitest').Mock} */ (runBd);
    const mJson = /** @type {import('vitest').Mock} */ (runBdJson);

    // Set the active workspace first.
    const ws = makeStubSocket();
    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(
        JSON.stringify({
          id: 'sw',
          type: 'set-workspace',
          payload: { path: '/tmp/bdui-ws-test-fixture' }
        })
      )
    );

    mRun.mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' });
    mJson.mockResolvedValueOnce({
      code: 0,
      stdoutJson: { id: 'UI-7', issue_type: 'feature' }
    });
    const req = {
      id: 'r-cwd-type',
      type: 'update-type',
      payload: { id: 'UI-7', type: 'feature' }
    };
    await handleMessage(
      /** @type {any} */ (ws),
      Buffer.from(JSON.stringify(req))
    );

    expect(mRun).toHaveBeenCalledWith(
      ['update', 'UI-7', '--type', 'feature'],
      expect.objectContaining({
        cwd: path.resolve('/tmp/bdui-ws-test-fixture')
      })
    );
    expect(mJson).toHaveBeenCalledWith(
      ['show', 'UI-7', '--json'],
      expect.objectContaining({
        cwd: path.resolve('/tmp/bdui-ws-test-fixture')
      })
    );
  });
});
