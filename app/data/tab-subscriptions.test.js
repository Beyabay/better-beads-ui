import { describe, expect, test, vi } from 'vitest';
import { createTabSubscriptions } from './tab-subscriptions.js';

/**
 * A fake server. Subscribe requests stay open until the test settles them.
 */
function setup() {
  /** @type {{ client_id: string, spec: { type: string }, resolve: () => void }[]} */
  const requests = [];
  /** @type {Set<string>} */
  const subscribed = new Set();
  /** @type {Set<string>} */
  const registered = new Set();
  const onError = vi.fn();
  const tabs = createTabSubscriptions({
    subscribeList: (client_id, spec) =>
      new Promise((resolve) => {
        requests.push({
          client_id,
          spec,
          resolve() {
            subscribed.add(client_id);
            resolve(async () => {
              subscribed.delete(client_id);
            });
          }
        });
      }),
    register: (client_id) => registered.add(client_id),
    unregister: (client_id) => registered.delete(client_id),
    onError
  });
  return { tabs, requests, subscribed, registered, onError };
}

/**
 * @param {string} type
 */
function list(type) {
  return { spec: { type }, title: type };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('data/tab-subscriptions', () => {
  test('subscribes each wanted list once', async () => {
    const { tabs, requests } = setup();

    tabs.sync({ a: list('epics') });
    tabs.sync({ a: list('epics') });
    requests[0].resolve();
    await flush();
    tabs.sync({ a: list('epics') });

    expect(requests.length).toBe(1);
  });

  test('subscribes again when the spec changes', async () => {
    const { tabs, requests } = setup();
    tabs.sync({ a: list('all-issues') });
    requests[0].resolve();
    await flush();

    tabs.sync({ a: list('ready-issues') });

    expect(requests.map((r) => r.spec.type)).toEqual([
      'all-issues',
      'ready-issues'
    ]);
  });

  test('drops a list that is no longer wanted', async () => {
    const { tabs, requests, subscribed, registered } = setup();
    tabs.sync({ a: list('epics') });
    requests[0].resolve();
    await flush();

    tabs.sync({ b: list('all-issues') });

    expect([...subscribed]).toEqual([]);
    expect([...registered]).toEqual(['b']);
  });

  test('drops a list that stopped being wanted while it was in flight', async () => {
    const { tabs, requests, subscribed, registered } = setup();
    tabs.sync({ a: list('epics') });
    tabs.sync({});

    requests[0].resolve();
    await flush();

    expect([...subscribed]).toEqual([]);
    expect([...registered]).toEqual([]);
  });

  test('waits for a subscription in flight before it resets', async () => {
    const { tabs, requests, subscribed } = setup();
    tabs.sync({ a: list('epics') });
    let is_reset = false;
    const reset = tabs.reset().then(() => {
      is_reset = true;
    });
    await flush();
    expect(is_reset).toBe(false);

    requests[0].resolve();
    await reset;

    expect([...subscribed]).toEqual([]);
  });

  test('reports a failed subscription with its title', async () => {
    const onError = vi.fn();
    const tabs = createTabSubscriptions({
      subscribeList: () => Promise.reject(new Error('bd failed')),
      register: () => {},
      unregister: () => {},
      onError
    });

    tabs.sync({ a: { spec: { type: 'epics' }, title: 'epics' } });
    await flush();

    expect(onError).toHaveBeenCalledWith(expect.any(Error), 'epics');
    expect(tabs.pendingKeys()).toEqual([]);
  });
});
