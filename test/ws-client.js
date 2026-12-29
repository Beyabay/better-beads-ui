/**
 * @import { AddressInfo } from 'node:net'
 */
import { Buffer } from 'node:buffer';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { WebSocket } from 'ws';
import { attachWsServer, handleMessage } from '../server/ws.js';

/**
 * Start the WebSocket server on a free port.
 *
 * @param {Parameters<typeof attachWsServer>[1]} options
 */
export async function startWsServer(options) {
  const server = createServer();
  const { wss } = attachWsServer(server, options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = /** @type {AddressInfo} */ (server.address());
  return {
    port,
    /** Connect one browser tab. */
    connect: () => connect(`ws://127.0.0.1:${port}/ws`),
    async close() {
      for (const client of wss.clients) {
        client.terminate();
      }
      wss.close();
      server.close();
      await once(server, 'close');
    }
  };
}

/**
 * @param {string} url
 */
async function connect(url) {
  const socket = new WebSocket(url);
  /** @type {any[]} */
  const received = [];
  /** @type {Map<string, (reply: any) => void>} */
  const waiting = new Map();
  let last_id = 0;
  socket.on('message', (data) => {
    const message = JSON.parse(String(data));
    received.push(message);
    waiting.get(message.id)?.(message);
  });
  await once(socket, 'open');
  return {
    received,
    /**
     * Send a message at once and wait for its reply.
     *
     * @param {string} type
     * @param {unknown} [payload]
     * @returns {Promise<any>}
     */
    request(type, payload = {}) {
      const id = `r${++last_id}`;
      socket.send(JSON.stringify({ id, type, payload }));
      return new Promise((resolve) => waiting.set(id, resolve));
    },
    /**
     * The payloads of every push for one followed list.
     *
     * @param {string} list_id
     * @returns {any[]}
     */
    pushes(list_id) {
      return received
        .filter(
          ({ id, payload }) => !waiting.has(id) && payload?.id === list_id
        )
        .map(({ type, payload }) => ({ ...payload, type }));
    },
    async close() {
      socket.close();
      await once(socket, 'close');
    }
  };
}

/**
 * Send one message from a new connection, without a network.
 *
 * @param {string} type
 * @param {unknown} [payload]
 * @returns {Promise<any>} The reply.
 */
export async function requestOnce(type, payload) {
  /** @type {any[]} */
  const sent = [];
  const ws = /** @type {any} */ ({
    readyState: 1,
    OPEN: 1,
    send: (/** @type {string} */ text) => sent.push(JSON.parse(text))
  });
  await handleMessage(
    ws,
    Buffer.from(JSON.stringify({ id: 'r', type, payload }))
  );
  return sent.at(-1);
}
