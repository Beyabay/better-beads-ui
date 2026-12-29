import { describe, expect, test, vi } from 'vitest';
import { createLiveLists } from './live-lists.js';
import { createSubscriptionIssueStores } from './subscription-issue-stores.js';

const READY = { type: 'ready-issues' };
const ALL = { type: 'all-issues' };

/**
 * @param {() => Promise<unknown>} [reply]
 */
function setup(reply = async () => null) {
  const stores = createSubscriptionIssueStores();
  const send = vi.fn(reply);
  const lists = createLiveLists({ send, stores });
  /** Everything sent so far, as `<message> <client id>`. */
  const sent = () =>
    /** @type {any[][]} */ (send.mock.calls).map(
      ([type, payload]) => `${type} ${payload.id}`
    );
  /**
   * @param {string} id
   * @param {string[]} issue_ids
   * @param {string} [key]
   */
  const push = (id, issue_ids, key) =>
    stores.applyPush(
      /** @type {any} */ ({
        type: 'snapshot',
        id,
        key,
        revision: 1,
        issues: issue_ids.map((issue_id) => ({ id: issue_id }))
      })
    );
  /** @param {string} id */
  const ids = (id) => stores.snapshotFor(id).map((it) => it.id);
  return { stores, lists, send, sent, push, ids };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('data/live-lists', () => {
  test('follows each wanted list once', () => {
    const { lists, sent } = setup();

    lists.sync('view', { a: READY, b: ALL });
    lists.sync('view', { a: { ...READY }, b: ALL });

    expect(sent()).toEqual(['subscribe-list a', 'subscribe-list b']);
  });

  test('drops a list nobody wants, and leaves other groups alone', () => {
    const { lists, sent, stores } = setup();
    lists.sync('view', { a: READY });
    lists.sync('detail', { d: ALL });

    lists.sync('view', {});

    expect(sent().slice(2)).toEqual(['unsubscribe-list a']);
    expect(stores.getStore('a')).toBeNull();
    expect(stores.getStore('d')).not.toBeNull();
  });

  test('takes a snapshot that arrives before the reply', () => {
    const { lists, push, ids } = setup(() => new Promise(() => {}));

    lists.sync('view', { a: READY });
    push('a', ['UI-1']);

    expect(ids('a')).toEqual(['UI-1']);
  });

  test('ignores the rows of a filter that was left before they came', () => {
    const { lists, push, ids } = setup();
    lists.sync('view', { a: READY });
    lists.sync('view', { a: ALL });
    lists.sync('view', { a: READY });

    push('a', ['WRONG'], 'all-issues');
    push('a', ['UI-1'], 'ready-issues');

    expect(ids('a')).toEqual(['UI-1']);
  });

  test('a new connection asks for every list again and keeps the rows until they come', () => {
    const { lists, sent, push, ids } = setup();
    lists.sync('view', { a: READY });
    lists.sync('detail', { d: ALL });
    push('a', ['UI-1']);

    lists.resume();

    expect(sent().slice(2)).toEqual(['subscribe-list a', 'subscribe-list d']);
    expect(ids('a')).toEqual(['UI-1']);
    push('a', ['UI-2']);
    expect(ids('a')).toEqual(['UI-2']);
  });

  test('a new workspace drops the rows at once', () => {
    const { lists, sent, push, ids, stores } = setup();
    lists.sync('view', { a: READY });
    push('a', ['UI-1']);

    lists.restart();

    expect(ids('a')).toEqual([]);
    expect(stores.getStore('a')?.hasSnapshot()).toBe(false);
    expect(sent()).toEqual(['subscribe-list a', 'subscribe-list a']);
  });

  test('reports a refused list, and asks again when it is wanted again', async () => {
    const { lists, sent } = setup(() => Promise.reject(new Error('no bd')));
    const onError = vi.fn();

    lists.sync('view', { a: READY }, onError);
    await flush();
    lists.sync('view', { a: READY }, onError);

    expect(onError).toHaveBeenCalledWith(expect.any(Error), 'a');
    expect(sent()).toEqual(['subscribe-list a', 'subscribe-list a']);
  });

  test('a lost connection is no error of the list', async () => {
    const { lists, sent } = setup(() =>
      Promise.reject({ code: 'disconnected', message: 'lost' })
    );
    const onError = vi.fn();
    lists.sync('view', { a: READY }, onError);
    await flush();

    lists.resume();
    await flush();

    expect(onError).not.toHaveBeenCalled();
    expect(sent()).toEqual(['subscribe-list a', 'subscribe-list a']);
  });
});
