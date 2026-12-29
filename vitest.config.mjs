import process from 'node:process';
import { defineConfig } from 'vitest/config';

// Node 25+ defines its own `localStorage`, which hides the one from jsdom.
const NODE_MAJOR = Number.parseInt(process.versions.node, 10);
const exec_argv = NODE_MAJOR >= 25 ? ['--no-experimental-webstorage'] : [];

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'node',
          include: ['**/*.test.js'],
          exclude: ['app/**/*.test.js', 'node_modules/**'],
          environment: 'node',
          restoreMocks: true
        }
      },
      {
        test: {
          name: 'jsdom',
          setupFiles: ['test/setup-vitest.js'],
          include: ['app/**/*.test.js'],
          environment: 'jsdom',
          execArgv: exec_argv,
          restoreMocks: true
        }
      }
    ]
  }
});
