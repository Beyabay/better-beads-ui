import { createServer } from 'node:http';
import { createApp } from './app.js';
import { printServerUrl } from './cli/daemon.js';
import { getConfig } from './config.js';
import { resolveWorkspaceDatabase } from './db.js';
import { debug, enableAllDebug } from './logging.js';
import { registerWorkspace, watchRegistry } from './registry-watcher.js';
import { watchDb } from './watcher.js';
import { attachWsServer } from './ws.js';

if (process.argv.includes('--debug') || process.argv.includes('-d')) {
  enableAllDebug();
}

// Parse --host and --port from argv and set env vars before getConfig()
for (let i = 0; i < process.argv.length; i++) {
  if (process.argv[i] === '--host' && process.argv[i + 1]) {
    process.env.HOST = process.argv[++i];
  }
  if (process.argv[i] === '--port' && process.argv[i + 1]) {
    process.env.PORT = process.argv[++i];
  }
}

const config = getConfig();
const app = createApp(config);
const server = createServer(app);
const log = debug('server');

if (!registerStartWorkspace()) {
  // `bd init` may run later.
  const register_timer = setInterval(() => {
    if (registerStartWorkspace()) {
      clearInterval(register_timer);
    }
  }, 2000);
  register_timer.unref();
}

// Watch the active beads DB and schedule subscription refresh for active lists
const db_watcher = watchDb(config.root_dir, () => {
  // Schedule subscription list refresh run for active subscriptions
  log('db change detected → schedule refresh');
  scheduleListRefresh();
  // v2: all updates flow via subscription push envelopes only
});

const { wss, scheduleListRefresh } = attachWsServer(server, {
  path: '/ws',
  heartbeat_ms: 30000,
  // Coalesce DB change bursts into one refresh run
  refresh_debounce_ms: 75,
  root_dir: config.root_dir,
  host: config.host,
  watcher: db_watcher
});

// Watch the global registry for workspace changes (e.g., when user starts
// bd daemon in a different project). This enables automatic workspace switching.
const registry_watcher = watchRegistry(
  (entries) => {
    log('registry changed: %d entries', entries.length);
    // Find if there's a newer workspace that matches our initial root
    // For now, we just log the change - users can switch via set-workspace
    // Future: could auto-switch if a workspace was started in a parent/child dir
  },
  { debounce_ms: 500 }
);

server.listen(config.port, config.host, () => {
  printServerUrl();
});

// The WebSocket server passes on the errors of the HTTP server.
wss.on('error', (err) => {
  console.error('The server could not start: %s', err.message);
  process.exitCode = 1;
  stop();
});

// A second signal ends the process at once.
process.once('SIGINT', stop);
process.once('SIGTERM', stop);

/**
 * Close everything that keeps the process alive.
 */
function stop() {
  db_watcher.close();
  registry_watcher.close();
  for (const client of wss.clients) {
    client.terminate();
  }
  wss.close();
  server.close();
  server.closeAllConnections();
}

/**
 * Register the workspace of the start folder so it appears in the workspace
 * picker even without the beads daemon running.
 *
 * @returns {boolean} False while the folder has no database.
 */
function registerStartWorkspace() {
  const { path, source, exists } = resolveWorkspaceDatabase({
    cwd: config.root_dir
  });
  if (source === 'home-default' || !exists) {
    return false;
  }
  registerWorkspace({ path: config.root_dir, database: path });
  return true;
}
