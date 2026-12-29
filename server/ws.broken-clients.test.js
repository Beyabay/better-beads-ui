/**
 * One client that sends garbage does not disturb the others.
 */
import { Buffer } from 'node:buffer';
import { once } from 'node:events';
import { connect as connectTcp } from 'node:net';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { startWsServer } from '../test/ws-client.js';

/** @type {Awaited<ReturnType<typeof startWsServer>>} */
let server;

beforeEach(async () => {
  server = await startWsServer({});
});

afterEach(() => server.close());

/**
 * Open a connection by hand, send raw bytes and wait until the server ends it.
 *
 * @param {Buffer} bytes
 */
async function sendRaw(bytes) {
  const socket = connectTcp(server.port, '127.0.0.1');
  socket.write(
    [
      'GET /ws HTTP/1.1',
      `Host: 127.0.0.1:${server.port}`,
      'Connection: Upgrade',
      'Upgrade: websocket',
      'Sec-WebSocket-Version: 13',
      'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
      '\r\n'
    ].join('\r\n')
  );
  await once(socket, 'data');
  socket.on('error', () => {});
  socket.resume();
  socket.write(bytes);
  await once(socket, 'close');
}

test('a frame without a mask ends only its own connection', async () => {
  const tab = await server.connect();

  await sendRaw(Buffer.from([0x81, 0x01, 0x41]));

  const reply = await tab.request('ping');
  expect(reply.ok).toBe(true);
});

test('a message of many megabytes is refused before it is read', async () => {
  const tab = await server.connect();
  const header = Buffer.alloc(14);
  header.set([0x81, 0xff]);
  header.writeBigUInt64BE(50_000_000n, 2);

  await sendRaw(header);

  const reply = await tab.request('ping');
  expect(reply.ok).toBe(true);
});
