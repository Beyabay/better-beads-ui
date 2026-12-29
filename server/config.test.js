import { afterEach, expect, test, vi } from 'vitest';
import { getConfig } from './config.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

test.each([
  ['127.0.0.1', 'http://127.0.0.1:3005'],
  ['workstation', 'http://workstation:3005'],
  ['0.0.0.0', 'http://127.0.0.1:3005'],
  ['::', 'http://[::1]:3005'],
  ['fd7a::1', 'http://[fd7a::1]:3005']
])('gives a url that can be opened for the host %s', (host, url) => {
  vi.stubEnv('HOST', host);
  vi.stubEnv('PORT', '3005');

  const config = getConfig();

  expect(config).toMatchObject({ host, url });
});
